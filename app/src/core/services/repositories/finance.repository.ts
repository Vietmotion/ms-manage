import { archiveRecord } from "./deleted-records.repository";
import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, where } from "firebase/firestore";
import { db } from "../../../firebase/config";

export const financeKinds = { charge: "Khoản phải thu", receipt: "Thực thu", expense: "Thực chi" } as const;

export interface FinanceFields {
  jobId: string;
  kind: keyof typeof financeKinds;
  date: string;
  amount: number;
  note: string;
}

export interface FinanceEntry extends FinanceFields {
  id: string;
  revision: number;
}

export interface FinanceProject {
  jobId: string;
  rewardDate: string | null;
  invoiceCode?: string;
  invoiceDate?: string;
  contractVnd: number;
  vatBasisPoints: number;
  outsourceVnd: number;
  notes?: string;
  revision: number;
}

export type FinanceProjectInput = Omit<FinanceProject, "jobId">;

export function subscribeFinanceProjects(onData: (projects: FinanceProject[]) => void, onError: () => void) {
  return onSnapshot(collection(db, "financeProjects"), (snapshot) => {
    onData(snapshot.docs.map((record) => ({ ...record.data(), jobId: record.id }) as FinanceProject));
  }, onError);
}

export function subscribeFinance(onData: (entries: FinanceEntry[]) => void, onError: () => void, receiptsOnly = false) {
  const entries = collection(db, "financeEntries");
  return onSnapshot(receiptsOnly ? query(entries, where("kind", "==", "receipt")) : entries, (snapshot) => {
    onData(snapshot.docs.map((record) => ({ ...record.data(), id: record.id }) as FinanceEntry)
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)));
  }, onError);
}

export async function saveFinance(fields: FinanceFields, current?: FinanceEntry) {
  const date = new Date(fields.date + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.date) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== fields.date) {
    throw new Error("Chọn ngày hợp lệ.");
  }
  if (!fields.jobId || !Object.hasOwnProperty.call(financeKinds, fields.kind) ||
      !Number.isSafeInteger(fields.amount) || fields.amount <= 0 || fields.note.length > 500) {
    throw new Error("Chọn job, loại khoản và nhập số tiền VND nguyên dương.");
  }
  const ref = current ? doc(db, "financeEntries", current.id) : doc(collection(db, "financeEntries"));
  await runTransaction(db, async (transaction) => {
    if (current && (await transaction.get(ref)).data()?.revision !== current.revision) {
      throw new Error("Dòng này đã thay đổi. Đóng form và mở lại để chỉnh.");
    }
    transaction.set(ref, { ...fields, revision: (current?.revision ?? 0) + 1, updatedAt: serverTimestamp() });
  });
}

export async function deleteFinance(entry: FinanceEntry) {
  const ref = doc(db, "financeEntries", entry.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.data()?.revision !== entry.revision) {
      throw new Error("Dòng này đã thay đổi. Kiểm tra lại trước khi xóa.");
    }
    archiveRecord(transaction, snapshot);
    transaction.delete(ref);
  });
}
