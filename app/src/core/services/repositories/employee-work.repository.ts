import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, where } from "firebase/firestore";
import { db } from "../../../firebase/config";
import { timeLabel, timeMinutes, workMinutes, type DailyWorkTotal, type OvertimeStatus } from "../../utils/employee-work";

interface Owner { userUid: string; employeeId: string }
function displayTimes(data: { startMinute: number; endMinute: number }) {
  return { startTime: timeLabel(data.startMinute), endTime: timeLabel(data.endMinute) };
}
export interface WorkLog extends Owner {
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  minutes: number;
}

export interface OvertimeRequest extends Owner {
  id: string;
  jobId?: string;
  jobName?: string;
  date: string;
  startTime: string;
  endTime: string;
  minutes: number;
  reason: string;
  status: OvertimeStatus;
  reviewNote: string;
  response: string;
}

export function subscribeWorkLogs(uid: string, onData: (records: WorkLog[]) => void, onError: (error: unknown) => void) {
  return onSnapshot(query(collection(db, "workLogs"), where("userUid", "==", uid)),
    (snapshot) => onData(snapshot.docs.map((record) => ({ ...record.data(), ...displayTimes(record.data() as { startMinute: number; endMinute: number }) } as WorkLog))
      .sort((a, b) => b.date.localeCompare(a.date))), onError);
}

export function subscribeDailyWorkTotals(uid: string | null, onData: (records: DailyWorkTotal[]) => void, onError: (error: unknown) => void) {
  const totals = collection(db, "workDayTotals");
  return onSnapshot(uid ? query(totals, where("userUid", "==", uid)) : query(totals, where("hasOvertime", "==", true)),
    (snapshot) => onData(snapshot.docs.map((record) => record.data() as DailyWorkTotal)), onError);
}

export async function saveWorkLog(owner: Owner, date: string, startTime: string, endTime: string, breakMinutes: number) {
  const minutes = workMinutes(startTime, endTime, breakMinutes);
  const day = `${owner.userUid}_${date}`;
  const totalRef = doc(db, "workDayTotals", day);
  await runTransaction(db, async (transaction) => {
    const previous = await transaction.get(totalRef);
    const overtimeId = previous.data()?.employeeId === owner.employeeId ? previous.data()?.overtimeId ?? null : null;
    transaction.set(doc(db, "workLogs", day), {
      ...owner, date, startMinute: timeMinutes(startTime), endMinute: timeMinutes(endTime),
      breakMinutes, minutes, updatedAt: serverTimestamp()
    });
    transaction.set(totalRef, { ...owner, date, minutes, overtimeId, hasOvertime: overtimeId !== null, updatedAt: serverTimestamp() });
  });
}

export function subscribeOvertime(uid: string | null, onData: (records: OvertimeRequest[]) => void, onError: (error: unknown) => void) {
  const requests = collection(db, "overtimeRequests");
  return onSnapshot(uid ? query(requests, where("userUid", "==", uid)) : requests,
    (snapshot) => onData(snapshot.docs.map((record) => ({ ...record.data(), id: record.id, ...displayTimes(record.data() as { startMinute: number; endMinute: number }) } as OvertimeRequest))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))), onError);
}

export async function submitOvertime(owner: Owner, job: { jobId: string } | { jobName: string }, date: string, startTime: string, endTime: string, reason: string) {
  const jobFields = "jobId" in job ? { jobId: job.jobId } : { jobName: job.jobName.trim() };
  const name = "jobName" in jobFields ? jobFields.jobName : jobFields.jobId;
  if (!name || name.length > 120) throw new Error("Nhập tên job tối đa 120 ký tự hoặc chọn job có sẵn.");
  if (!reason.trim()) throw new Error("Nhập lý do làm thêm.");
  const minutes = workMinutes(startTime, endTime, 0);
  const day = `${owner.userUid}_${date}`;
  const logRef = doc(db, "workLogs", day);
  const totalRef = doc(db, "workDayTotals", day);
  const requestRef = doc(collection(db, "overtimeRequests"));
  return runTransaction(db, async (transaction) => {
    const log = await transaction.get(logRef);
    const worked = log.data()?.employeeId === owner.employeeId ? log.data()?.minutes ?? 0 : 0;
    transaction.set(totalRef, {
      ...owner, date, minutes: worked, overtimeId: requestRef.id, hasOvertime: true, updatedAt: serverTimestamp()
    });
    transaction.set(requestRef, {
      ...owner, ...jobFields, date, startMinute: timeMinutes(startTime), endMinute: timeMinutes(endTime), minutes,
      reason: reason.trim(), status: "pending", reviewNote: "", response: "", reviewedBy: null,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    return worked as number;
  });
}

export async function reviewOvertime(id: string, reviewer: string, status: Exclude<OvertimeStatus, "pending">, note: string) {
  if (status !== "approved" && !note.trim()) throw new Error("Nhập nội dung cần giải trình hoặc lý do từ chối.");
  const ref = doc(db, "overtimeRequests", id);
  await runTransaction(db, async (transaction) => {
    const request = await transaction.get(ref);
    if (request.data()?.status !== "pending") throw new Error("Đơn đã thay đổi. Kiểm tra lại trạng thái.");
    transaction.update(ref, { status, reviewNote: note.trim(), reviewedBy: reviewer, updatedAt: serverTimestamp() });
  });
}

export async function respondToOvertime(id: string, response: string) {
  if (!response.trim()) throw new Error("Nhập nội dung giải trình.");
  const ref = doc(db, "overtimeRequests", id);
  await runTransaction(db, async (transaction) => {
    const request = await transaction.get(ref);
    if (request.data()?.status !== "clarification") throw new Error("Đơn này không còn chờ giải trình.");
    transaction.update(ref, { status: "pending", response: response.trim(), updatedAt: serverTimestamp() });
  });
}




