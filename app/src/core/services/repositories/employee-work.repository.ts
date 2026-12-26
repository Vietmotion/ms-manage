import { collection, deleteField, doc, onSnapshot, query, runTransaction, serverTimestamp, where, type Timestamp } from "firebase/firestore";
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
  updatedAt?: Timestamp;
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

export function subscribeOvertime(uid: string | null, onData: (records: OvertimeRequest[]) => void, onError: (error: unknown) => void, status?: OvertimeStatus) {
  const requests = collection(db, "overtimeRequests");
  const filters = [...(uid ? [where("userUid", "==", uid)] : []), ...(status ? [where("status", "==", status)] : [])];
  return onSnapshot(query(requests, ...filters),
    (snapshot) => onData(snapshot.docs.map((record) => ({ ...record.data(), id: record.id, ...displayTimes(record.data() as { startMinute: number; endMinute: number }) } as OvertimeRequest))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))), onError);
}

type OvertimeJob = { jobId: string } | { jobName: string };

function overtimeFields(job: OvertimeJob, startTime: string, endTime: string, reason: string) {
  const jobFields = "jobId" in job ? { jobId: job.jobId } : { jobName: job.jobName.trim() };
  const name = "jobName" in jobFields ? jobFields.jobName : jobFields.jobId;
  if (!name || name.length > 120) throw new Error("Nhập tên job tối đa 120 ký tự hoặc chọn job có sẵn.");
  if (!reason.trim()) throw new Error("Nhập lý do làm thêm.");
  return { ...jobFields, startMinute: timeMinutes(startTime), endMinute: timeMinutes(endTime),
    minutes: workMinutes(startTime, endTime, 0), reason: reason.trim() };
}

export async function submitOvertime(owner: Owner, job: OvertimeJob, date: string, startTime: string, endTime: string, reason: string) {
  const fields = overtimeFields(job, startTime, endTime, reason);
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
      ...owner, ...fields, date, status: "pending", reviewNote: "", response: "", reviewedBy: null,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    return worked as number;
  });
}

export async function editOvertime(original: OvertimeRequest, job: OvertimeJob, startTime: string, endTime: string, reason: string) {
  const fields = overtimeFields(job, startTime, endTime, reason);
  if (original.jobId === fields.jobId && original.jobName === fields.jobName &&
      original.startTime === startTime && original.endTime === endTime && original.reason === fields.reason) return false;
  const ref = doc(db, "overtimeRequests", original.id);
  await runTransaction(db, async (transaction) => {
    const current = (await transaction.get(ref)).data();
    if (!current || current.status !== original.status ||
        !(original.updatedAt ? original.updatedAt.isEqual(current.updatedAt) : !current.updatedAt)) {
      throw new Error("Phiếu đã thay đổi. Hãy mở lại trước khi sửa.");
    }
    transaction.update(ref, {
      ...fields, ...("jobId" in job ? { jobName: deleteField() } : { jobId: deleteField() }),
      status: "pending", reviewNote: "", response: "", reviewedBy: null, updatedAt: serverTimestamp()
    });
  });
  return true;
}

export async function reviewOvertime(original: OvertimeRequest, reviewer: string, status: Exclude<OvertimeStatus, "pending">, note: string) {
  if (status !== "approved" && !note.trim()) throw new Error("Nhập nội dung cần giải trình hoặc lý do từ chối.");
  const ref = doc(db, "overtimeRequests", original.id);
  await runTransaction(db, async (transaction) => {
    const request = await transaction.get(ref);
    const current = request.data();
    if (current?.status !== "pending" ||
        !(original.updatedAt ? original.updatedAt.isEqual(current.updatedAt) : !current.updatedAt)) {
      throw new Error("Đơn đã thay đổi. Kiểm tra lại nội dung trước khi duyệt.");
    }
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




