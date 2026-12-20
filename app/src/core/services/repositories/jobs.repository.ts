import { archiveRecord } from "./deleted-records.repository";
import { collection, doc, getDocFromServer, onSnapshot, runTransaction, serverTimestamp, type Transaction } from "firebase/firestore";
import { db } from "../../../firebase/config";

import { nameCodeInitials } from "../../utils/employee-code";
import type { FinanceProjectInput } from "./finance.repository";
import { employmentDate } from "../../utils/employee-pay";

export const jobCeoEmail = "vietle@mightystone.vn";

export function jobDisplayId(job: Pick<JobRecord, "id" | "code"> | string): string {
  if (typeof job !== "string" && job.code) return job.code;
  const id = typeof job === "string" ? job : job.id;
  return id.length > 11 ? id.slice(0, 11) + "…" : id;
}

export const jobPhases = {
  contact: "Liên hệ",
  awaiting_reward: "Đợi reward",
  rewarded: "Reward",
  in_progress: "Đang thực hiện",
  acceptance: "Đang nghiệm thu",
  completed: "Xong",
  canceled: "Cancel"
} as const;

export type JobPhase = keyof typeof jobPhases;

export interface JobRecord {
  id: string;
  code?: string;
  name: string;
  nameKey: string;
  receivedDate?: string | null;
  customer?: string;
  customerTag?: string | null;
  createdDate?: string;
  deleted?: boolean;
  phase?: JobPhase;
  status: "active" | "archived";
}

function jobName(raw: string) {
  const name = raw.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!name || name.length > 120) throw new Error("Nhập tên job từ 1 đến 120 ký tự.");
  const nameKey = "n-" + name.toLowerCase().replace(/%/g, "%25").replace(/\//g, "%2f");
  return { name, nameKey };
}

export function subscribeJobs(onData: (jobs: JobRecord[]) => void, onError: (error: unknown) => void) {
  return onSnapshot(collection(db, "jobs"), (snapshot) => onData(snapshot.docs.map((record) => {
    const { name, nameKey, status, code, receivedDate, customer, customerTag, phase, createdAt, deleted } = record.data();
    const createdDate = typeof createdAt?.toDate === "function" ? employmentDate(createdAt.toDate()) : undefined;
    return { id: record.id, name, nameKey, status, code, receivedDate, customer, customerTag, phase, createdDate, deleted } as JobRecord;
  }).sort((a, b) => a.name.localeCompare(b.name, "vi"))), onError);
}

export async function deleteFinanceProject(id: string) {
  const ref = doc(db, "jobs", id);
  await runTransaction(db, async (transaction) => {
    const job = await transaction.get(ref);
    if (!job.exists()) throw new Error("Không tìm thấy dự án.");
    if (job.data().deleted === true) return;
    archiveRecord(transaction, job);
    transaction.update(ref, { deleted: true, status: "archived", phase: "canceled", updatedAt: serverTimestamp() });
  });
}

async function updateJobWithCode<T>(operation: (transaction: Transaction, observeCounter: (number: number) => void) => Promise<T>): Promise<T> {
  const counter = doc(db, "jobSettings", "codes");
  let observed: number | undefined;
  for (let attempt = 1; ; attempt += 1) {
    try {
      observed = undefined;
      return await runTransaction(db, (transaction) => operation(transaction, (number) => { observed = number; }));
    } catch (error) {
      const permissionDenied = typeof error === "object" && error !== null && "code" in error && error.code === "permission-denied";
      if (attempt >= 4 || observed === undefined || !permissionDenied) throw error;
      const latest = await getDocFromServer(counter).catch(() => null);
      if (!latest || (latest.data()?.lastNumber ?? 0) === observed) throw error;
    }
  }
}

async function reserveJobCode(transaction: Transaction, id: string, name: string, observeCounter: (number: number) => void) {
  const counter = doc(db, "jobSettings", "codes");
  const state = await transaction.get(counter);
  const lastNumber = state.data()?.lastNumber ?? 0;
  observeCounter(lastNumber);
  const sequence = lastNumber + 1;
  const initials = nameCodeInitials(name).slice(0, 3) || "JOB";
  const code = `${String(sequence).padStart(2, "0")}-${initials}`;
  return { counter, code, sequence, lastJobId: id };
}

export async function assignJobCode(id: string) {
  const ref = doc(db, "jobs", id);
  return updateJobWithCode(async (transaction, observeCounter) => {
    const job = await transaction.get(ref);
    if (!job.exists()) throw new Error("Không tìm thấy job.");
    if (job.data().code) return false;
    const { counter, code, sequence, lastJobId } = await reserveJobCode(transaction, id, job.data().name, observeCounter);
    transaction.set(counter, { lastNumber: sequence, lastJobId });
    transaction.update(ref, { code, codeNumber: sequence, updatedAt: serverTimestamp() });
    return true;
  });
}

interface JobInput {
  name: string;
  receivedDate: string;
  customer: string;
  customerTag?: string | null;
  phase: JobPhase;
}

export async function saveJob(input: JobInput, uid: string, current?: JobRecord, finance?: FinanceProjectInput) {
  const fields = jobName(input.name);
  const customer = input.customer.trim();
  const receivedDate = input.receivedDate || null;
  if (customer.length > 120) throw new Error("Tên khách hàng tối đa 120 ký tự.");
  if (receivedDate) {
    const parsed = new Date(receivedDate + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(receivedDate) || !Number.isFinite(+parsed) ||
        parsed.toISOString().slice(0, 10) !== receivedDate) throw new Error("Ngày nhận job không hợp lệ.");
  }
  const phase = input.phase;
  if (!Object.prototype.hasOwnProperty.call(jobPhases, phase)) throw new Error("Chọn trạng thái job.");
  const status = phase === "canceled" ? "archived" : "active";
  const id = current?.id ?? "JB-" + doc(collection(db, "jobs")).id.slice(0, 8);
  const jobRef = doc(db, "jobs", id);
  const nameRef = doc(db, "jobNames", fields.nameKey);
  const financeRef = doc(db, "financeProjects", id);

  const jobChanged = !current || fields.name !== current.name || (current.customer ?? "") !== customer ||
    (current.receivedDate ?? null) !== receivedDate ||
    (current.phase ?? (current.status === "archived" ? "canceled" : "in_progress")) !== phase ||
    (input.customerTag !== undefined && (current.customerTag ?? null) !== input.customerTag);

  await updateJobWithCode(async (transaction, observeCounter) => {
    const [job, name] = await Promise.all([
      transaction.get(jobRef),
      jobChanged ? transaction.get(nameRef) : null
    ]);
    if (finance && ((await transaction.get(financeRef)).data()?.revision ?? 0) !== finance.revision) {
      throw new Error("Thông tin hợp đồng đã thay đổi. Mở lại để chỉnh sửa.");
    }
    if (job.data()?.deleted === true) throw new Error("Dự án đã bị xóa.");
    if (job.exists() !== Boolean(current) || (current && (job.data()?.name !== current.name ||
        job.data()?.status !== current.status || job.data()?.nameKey !== current.nameKey ||
        job.data()?.phase !== current.phase || job.data()?.receivedDate !== current.receivedDate ||
        job.data()?.customer !== current.customer || job.data()?.customerTag !== current.customerTag))) {
      throw new Error("Job đã thay đổi. Mở lại để chỉnh sửa.");
    }
    if (name?.exists() && name.data().jobId !== id) {
      throw new Error("Tên job đã tồn tại. Hãy dùng job hiện có.");
    }
    const reserved = current ? null : await reserveJobCode(transaction, id, fields.name, observeCounter);
    if (name && !name.exists()) transaction.set(nameRef, { jobId: id });
    if (jobChanged && current?.nameKey && current.nameKey !== fields.nameKey) transaction.delete(doc(db, "jobNames", current.nameKey));
    const common = { ...fields, status, phase, customer, ...(input.customerTag !== undefined ? { customerTag: input.customerTag } : {}), receivedDate, updatedAt: serverTimestamp() };
    if (current && jobChanged) transaction.update(jobRef, common);
    else if (reserved) {
      transaction.set(reserved.counter, { lastNumber: reserved.sequence, lastJobId: reserved.lastJobId });
      transaction.set(jobRef, {
        ...common, code: reserved.code, codeNumber: reserved.sequence, createdBy: uid, createdAt: serverTimestamp()
      });
    }
    if (finance) transaction.set(financeRef, { ...finance, revision: finance.revision + 1, updatedAt: serverTimestamp() });
  });
  return id;
}





