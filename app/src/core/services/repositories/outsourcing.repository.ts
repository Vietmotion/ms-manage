import { archiveRecord } from "./deleted-records.repository";
import { collection, doc, onSnapshot, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "../../../firebase/config";

export const paymentSlots = ["payment1", "payment2", "payment3"] as const;
type PaymentSlot = typeof paymentSlots[number];
export interface OutsourcePayment { amount: number; date: string }

export interface OutsourceFields extends Record<PaymentSlot, OutsourcePayment | null> {
  jobId: string;
  supplier: string;
  supplierTag?: string;
  signedDate: string;
  notes?: string;
  amount: number;
}

export interface OutsourceContract extends OutsourceFields {
  id: string;
  revision: number;
}

export function outsourcePaid(fields: OutsourceFields) {
  return paymentSlots.reduce((sum, slot) => sum + (fields[slot]?.amount ?? 0), 0);
}

function validDate(value: string) {
  const date = new Date(value + "T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function subscribeOutsourcing(onData: (contracts: OutsourceContract[]) => void, onError: () => void) {
  return onSnapshot(collection(db, "outsourceContracts"), (snapshot) => {
    onData(snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as OutsourceContract)
      .sort((a, b) => b.signedDate.localeCompare(a.signedDate) || a.id.localeCompare(b.id)));
  }, onError);
}

export async function saveOutsource(fields: OutsourceFields, current?: OutsourceContract) {
  if (!fields.jobId || !fields.supplier.trim() || fields.supplier.length > 120 || !validDate(fields.signedDate) ||
      !Number.isSafeInteger(fields.amount) || fields.amount <= 0 || fields.amount > 1_000_000_000_000) {
    throw new Error("Chọn job, nhập đơn vị outsource, ngày ký và số tiền hợp lệ.");
  }
  if (paymentSlots.some((slot) => {
    const payment = fields[slot];
    return payment && (!validDate(payment.date) || !Number.isSafeInteger(payment.amount) || payment.amount <= 0);
  })) throw new Error("Mỗi đợt thanh toán cần ngày và số tiền lớn hơn 0.");
  if (outsourcePaid(fields) > fields.amount) throw new Error("Tổng đã thanh toán vượt số tiền outsource.");
  const ref = current ? doc(db, "outsourceContracts", current.id) : doc(collection(db, "outsourceContracts"));
  await runTransaction(db, async (transaction) => {
    if (current && (await transaction.get(ref)).data()?.revision !== current.revision) {
      throw new Error("Hợp đồng đã thay đổi. Mở lại để chỉnh sửa.");
    }
    transaction.set(ref, { ...fields, revision: (current?.revision ?? 0) + 1, updatedAt: serverTimestamp() });
  });
}

export async function deleteOutsource(contract: OutsourceContract) {
  const ref = doc(db, "outsourceContracts", contract.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.data()?.revision !== contract.revision) {
      throw new Error("Hợp đồng đã thay đổi. Mở lại trước khi xóa.");
    }
    archiveRecord(transaction, snapshot);
    transaction.delete(ref);
  });
}
