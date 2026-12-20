import { archiveRecord } from "./deleted-records.repository";
import { collection, doc, onSnapshot, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "../../../firebase/config";

export const expenseCategories = {
  payroll: "Lương",
  payroll_bonus: "Thưởng",
  office: "Văn phòng",
  utilities: "Điện nước",
  software: "Phần mềm",
  equipment: "Máy móc thiết bị",
  petty_cash: "Chi tiêu vặt",
  onset: "Onset",
  gifts: "Quà cáp, tri ân",
  social_insurance: "Bảo hiểm xã hội",
  taxes: "Thuế nhà nước"
} as const;

export const expenseMethods = {
  company: "Tài khoản công ty", personal: "Tài khoản cá nhân", cash: "Tiền mặt"
} as const;

export interface ExpenseFields {
  date: string;
  name: string;
  category: keyof typeof expenseCategories;
  method: keyof typeof expenseMethods;
  amount: number;
  notes: string;
}

export interface Expense extends ExpenseFields {
  id: string;
  revision: number;
}

export function subscribeExpenses(onData: (expenses: Expense[]) => void, onError: () => void) {
  return onSnapshot(collection(db, "financeExpenses"), (snapshot) => {
    onData(snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as Expense)
      .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, "vi")));
  }, onError);
}

export async function saveExpense(fields: ExpenseFields, current?: Expense) {
  const date = new Date(fields.date + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.date) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== fields.date ||
      !fields.name.trim() || fields.name.length > 120 || !Number.isSafeInteger(fields.amount) || fields.amount <= 0 ||
      fields.amount > 1_000_000_000_000 || !Object.prototype.hasOwnProperty.call(expenseCategories, fields.category) ||
      !Object.prototype.hasOwnProperty.call(expenseMethods, fields.method) || fields.notes.length > 2000) {
    throw new Error("Kiểm tra ngày, tên, loại chi, hình thức chi và số tiền.");
  }

  const ref = current ? doc(db, "financeExpenses", current.id) : doc(collection(db, "financeExpenses"));
  await runTransaction(db, async (transaction) => {
    if (current && (await transaction.get(ref)).data()?.revision !== current.revision) {
      throw new Error("Khoản chi đã thay đổi. Mở lại để chỉnh sửa.");
    }
    transaction.set(ref, { ...fields, revision: (current?.revision ?? 0) + 1, updatedAt: serverTimestamp() });
  });
}

export async function deleteExpense(expense: Expense) {
  const ref = doc(db, "financeExpenses", expense.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.data()?.revision !== expense.revision) {
      throw new Error("Khoản chi đã thay đổi. Kiểm tra lại trước khi xoá.");
    }
    archiveRecord(transaction, snapshot);
    transaction.delete(ref);
  });
}
