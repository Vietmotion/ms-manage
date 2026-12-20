import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, where } from "firebase/firestore";
import { db } from "../../../firebase/config";
import { ceoEmail, type AccessStatus, type AccessTeam, type UserRole } from "../../types/auth";

export interface AccessProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  accessStatus?: AccessStatus;
  accessTeam?: AccessTeam | null;
}

export function subscribeAccess(onData: (rows: AccessProfile[]) => void, onError: () => void) {
  return onSnapshot(collection(db, "users"), (snapshot) => {
    onData(snapshot.docs.map((item) => ({ ...item.data(), uid: item.id }) as AccessProfile)
      .filter((item) => item.email?.toLowerCase() !== ceoEmail && item.accessStatus !== "archived")
      .sort((a, b) => (a.email ?? "").localeCompare(b.email ?? "")));
  }, onError);
}

export function subscribePendingAccess(onCount: (count: number) => void, onError: () => void) {
  return onSnapshot(query(collection(db, "users"), where("accessStatus", "==", "pending")),
    (snapshot) => onCount(snapshot.size), onError);
}

export async function decideAccess(profile: AccessProfile, decision: AccessTeam | "archive" | null, employeeId?: string) {
  const ref = doc(db, "users", profile.uid);
  await runTransaction(db, async (transaction) => {
    const data = (await transaction.get(ref)).data();
    if (!data || data.email?.toLowerCase() === ceoEmail || data.accessStatus === "archived" || data.accessStatus !== profile.accessStatus || data.accessTeam !== profile.accessTeam || data.role !== profile.role) {
      throw new Error("Tài khoản đã thay đổi. Kiểm tra lại trước khi lưu.");
    }
    const team = decision === "archive" ? null : decision;
    if (team && employeeId) {
      const employeeRef = doc(db, "employees", employeeId);
      const employee = (await transaction.get(employeeRef)).data();
      if (!employee || (employee.userUid && employee.userUid !== profile.uid) ||
          (data.employeeId && data.employeeId !== employeeId)) {
        throw new Error("Hồ sơ hoặc tài khoản đã được liên kết với người khác. Kiểm tra lại trước khi duyệt.");
      }
      if (employee.userUid !== profile.uid) {
        transaction.update(employeeRef, { userUid: profile.uid, updatedAt: serverTimestamp() });
      }
    }
    transaction.update(ref, {
      role: "staff", accessStatus: decision === "archive" ? "archived" : team ? "approved" : "rejected", accessTeam: team,
      isActive: team !== null, updatedAt: serverTimestamp(),
      ...(decision === "archive" ? { archivedAt: serverTimestamp() } : {}), ...(team && employeeId ? { employeeId } : {})
    });
    if (!team) transaction.delete(doc(db, "taskAssigneeProfiles", profile.uid));
  });
}
