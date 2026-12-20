import { archiveRecord } from "./deleted-records.repository";
import {
  addDoc,
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  runTransaction,
  updateDoc,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe
} from "firebase/firestore";
import { db } from "../../../firebase/config";
import type { EmployeeRecord, LeaveRequestRecord, LeaveType } from "../../types/domain";
import { mapDoc, serverIsoFallback } from "../../utils/firestore-map";

import { buildEmployeeCode, isShortEmployeeCode, nextEmployeeCodeNumber } from "../../utils/employee-code";
import { importedEmployeeId } from "./employee-profiles.repository";

interface CreateEmployeeInput {
  fullName: string;
  startDate?: string | null;
  email: string;
  jobTitle: string;
  managerUid: string | null;
  createdByUid: string;
}

interface CreateLeaveRequestInput {
  employeeId: string;
  userUid: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
}

export function subscribeEmployees(
  uid: string,
  role: "admin" | "manager" | "hr" | "staff",
  onData: (records: EmployeeRecord[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const employeesRef = collection(db, "employees");
  const employeesQuery =
    role === "manager"
      ? query(employeesRef, where("managerUid", "==", uid), orderBy("fullName", "asc"))
      : query(employeesRef, orderBy("fullName", "asc"));

  return onSnapshot(
    employeesQuery,
    (snapshot) => {
      const records = snapshot.docs.map(mapEmployee);
      onData(records);
    },
    onError
  );
}

function mapEmployee(docSnap: QueryDocumentSnapshot<DocumentData>): EmployeeRecord {
  return mapDoc<EmployeeRecord>(docSnap, (id, data, toIsoDate) => ({
    id,
    userUid: data.userUid ?? null,
    employeeCode: data.employeeCode ?? "",
    employeeCodeAliases: Array.isArray(data.employeeCodeAliases) ? data.employeeCodeAliases : [],
    fullName: data.fullName ?? "",
    email: data.email ?? "",
    companyEmail: data.companyEmail ?? "",
    phone: data.phone ?? null,
    jobTitle: data.jobTitle ?? "",
    department: data.department ?? "",
    startDate: toIsoDate(data.startDate) || null,
    probationStartDate: toIsoDate(data.probationStartDate) || null,
    managerUid: data.managerUid ?? null,
    status: data.status ?? "active",
    avatarPath: data.avatarPath ?? null,
    createdAt: serverIsoFallback(toIsoDate(data.createdAt)),
    updatedAt: serverIsoFallback(toIsoDate(data.updatedAt))
  }));
}

export function subscribeMyEmployee(
  uid: string,
  onData: (records: EmployeeRecord[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  return onSnapshot(query(collection(db, "employees"), where("userUid", "==", uid)),
    (snapshot) => onData(snapshot.docs.map(mapEmployee)), onError);
}

export async function linkEmployeeAccount(employeeId: string, email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const users = await getDocs(query(collection(db, "users"), where("email", "==", normalizedEmail)));
  if (users.size !== 1) throw new Error("Cần đúng một tài khoản đã đăng nhập Mighty Stone bằng email này.");
  const accountRef = users.docs[0].ref;
  const existingLinks = await getDocs(query(collection(db, "employees"), where("userUid", "==", accountRef.id)));
  if (existingLinks.docs.some((record) => record.id !== employeeId)) {
    throw new Error("Tài khoản đã được liên kết với một hồ sơ khác.");
  }
  const employeeRef = doc(db, "employees", employeeId);
  await runTransaction(db, async (transaction) => {
    const [account, employee] = await Promise.all([transaction.get(accountRef), transaction.get(employeeRef)]);
    if (!employee.exists() || !account.exists() || account.data().email !== normalizedEmail) {
      throw new Error("Không tìm thấy hồ sơ hoặc tài khoản.");
    }
    const existingEmployee = account.data().employeeId;
    if ((existingEmployee && existingEmployee !== employeeId) ||
        (employee.data().userUid && employee.data().userUid !== account.id)) {
      throw new Error("Tài khoản hoặc hồ sơ đã được liên kết với một người khác.");
    }
    transaction.update(employeeRef, { userUid: account.id, updatedAt: serverTimestamp() });
    transaction.update(accountRef, { employeeId });
  });
}

function mapLeave(docSnap: QueryDocumentSnapshot<DocumentData>): LeaveRequestRecord {
  return mapDoc<LeaveRequestRecord>(docSnap, (id, data, toIsoDate) => ({
    id, employeeId: data.employeeId ?? "", userUid: data.userUid ?? "",
    leaveType: data.leaveType ?? "annual", startDate: toIsoDate(data.startDate),
    endDate: toIsoDate(data.endDate), reason: data.reason ?? "", status: data.status ?? "pending",
    approverUid: data.approverUid ?? null, approvedAt: toIsoDate(data.approvedAt) || null,
    rejectionReason: data.rejectionReason ?? null, attachmentPath: data.attachmentPath ?? null,
    createdAt: serverIsoFallback(toIsoDate(data.createdAt)), updatedAt: serverIsoFallback(toIsoDate(data.updatedAt))
  }));
}

export function subscribeMyLeaveRequests(uid: string, onData: (records: LeaveRequestRecord[]) => void, onError: (error: unknown) => void) {
  return onSnapshot(query(collection(db, "leaveRequests"), where("userUid", "==", uid)),
    (snapshot) => onData(snapshot.docs.map(mapLeave).sort((a, b) => b.createdAt.localeCompare(a.createdAt))), onError);
}

export async function createEmployee(input: CreateEmployeeInput): Promise<string> {
  const employeesRef = collection(db, "employees");
  const existing = await getDocs(query(employeesRef));
  const codes = existing.docs.map((record) => String(record.data().employeeCode ?? ""));
  if (codes.some((code) => !isShortEmployeeCode(code))) {
    throw new Error("Cập nhật mã nhân viên hiện có trước khi thêm hồ sơ mới.");
  }
  const sequence = nextEmployeeCodeNumber(codes);
  const employeeCode = buildEmployeeCode(sequence, input.fullName);

  const created = doc(employeesRef, importedEmployeeId(employeeCode));
  await runTransaction(db, async (transaction) => {
    if ((await transaction.get(created)).exists()) {
      throw new Error("This employee code was just assigned. Try again.");
    }
    transaction.set(created, {
      userUid: null,
      employeeCode,
      fullName: input.fullName,
      email: input.email,
      phone: null,
      jobTitle: input.jobTitle,
      startDate: input.startDate ?? null,
      managerUid: input.managerUid,
      status: "probation",
      avatarPath: null,
      createdByUid: input.createdByUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });

  return created.id;
}

export function subscribeLeaveRequests(
  uid: string,
  role: "admin" | "manager" | "hr" | "staff",
  employees: EmployeeRecord[],
  onData: (records: LeaveRequestRecord[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const leaveRef = collection(db, "leaveRequests");

  if (role === "manager") {
    const managedIds = employees.map((employee) => employee.id).slice(0, 10);
    if (managedIds.length === 0) {
      onData([]);
      return () => {};
    }

    const managerQuery = query(
      leaveRef,
      where("employeeId", "in", managedIds),
      orderBy("createdAt", "desc")
    );

    return onSnapshot(
      managerQuery,
      (snapshot) => onData(snapshot.docs.map(mapLeave)),
      onError
    );
  }

  const leaveQuery =
    role === "staff"
      ? query(leaveRef, where("userUid", "==", uid), orderBy("createdAt", "desc"))
      : query(leaveRef, orderBy("createdAt", "desc"));

  return onSnapshot(
    leaveQuery,
    (snapshot) => onData(snapshot.docs.map(mapLeave)),
    onError
  );
}

export async function createLeaveRequest(input: CreateLeaveRequestInput): Promise<string> {
  const leaveRef = collection(db, "leaveRequests");
  const created = await addDoc(leaveRef, {
    employeeId: input.employeeId,
    userUid: input.userUid,
    leaveType: input.leaveType,
    startDate: input.startDate,
    endDate: input.endDate,
    reason: input.reason,
    status: "pending",
    approverUid: null,
    approvedAt: null,
    rejectionReason: null,
    attachmentPath: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return created.id;
}

export async function updateEmployeeStatus(
  id: string,
  status: EmployeeRecord["status"]
): Promise<void> {
  await updateDoc(doc(db, "employees", id), {
    status,
    updatedAt: serverTimestamp()
  });
}

export async function deleteEmployee(id: string): Promise<void> {
  await runTransaction(db, async (transaction) => {
    const employee = await transaction.get(doc(db, "employees", id));
    const compensation = await transaction.get(doc(db, "employeeCompensation", id));
    for (const snapshot of [employee, compensation]) {
      if (!snapshot.exists()) continue;
      archiveRecord(transaction, snapshot);
      transaction.delete(snapshot.ref);
    }
  });
}

export async function updateLeaveRequestStatus(
  id: string,
  status: LeaveRequestRecord["status"],
  approverUid: string
): Promise<void> {
  await updateDoc(doc(db, "leaveRequests", id), {
    status,
    approverUid,
    approvedAt: status === "approved" ? serverTimestamp() : null,
    rejectionReason: status === "rejected" ? "Rejected by approver" : null,
    updatedAt: serverTimestamp()
  });
}











