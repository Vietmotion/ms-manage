import { collection, deleteField, doc, onSnapshot, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "../../../firebase/config";
import type { EmployeeRecord } from "../../types/domain";

export type EmployeeFields = Pick<EmployeeRecord,
  "employeeCode" | "employeeCodeAliases" | "fullName" | "email" | "companyEmail" | "phone" | "jobTitle" | "startDate" | "probationStartDate" | "status">;

export interface OfficialEmployeeProfile {
  sourcePeriod?: string;
  birthDate?: string;
  identityNumber?: string;
  socialInsuranceNumber?: string;
  taxCode?: string;
  probationDate?: string;
  contractDate?: string;
  insuranceBook?: string;
  unlabeledPayVnd?: number;
  dailyPayVnd?: number;
  hourlyPayVnd?: number;
  endDate?: string;
  remarks?: string;
  notes?: string;
  overtimeNote?: string;
}

export interface EmployeeCompensation {
  monthlySalaryVnd?: number;
  officialProfile?: OfficialEmployeeProfile;
  revision?: string;
}

export interface EmployeeChange {
  current?: EmployeeRecord;
  fields: Partial<EmployeeFields> & Pick<EmployeeFields, "employeeCode" | "fullName">;
  salary?: number | null;
  currentSalary?: number | null;
  officialProfile?: OfficialEmployeeProfile;
  compensationRevision?: string;
}

export function importedEmployeeId(code: string) {
  return "employee-" + code.split("-")[0];
}

export function subscribeEmployeeCompensation(
  onData: (records: Record<string, EmployeeCompensation>) => void,
  onError: (error: unknown) => void
) {
  return onSnapshot(collection(db, "employeeCompensation"), (snapshot) => {
    onData(Object.fromEntries(snapshot.docs.map((record) => {
      const data = record.data();
      return [record.id, {
        monthlySalaryVnd: data.monthlySalaryVnd,
        officialProfile: data.officialProfile,
        revision: data.updatedAt?.toDate().toISOString()
      }];
    })));
  }, onError);
}

export async function saveEmployeeChanges(changes: EmployeeChange[], uid: string) {
  await runTransaction(db, async (transaction) => {
    const pending = await Promise.all(changes.map(async (change) => {
      const id = change.current?.id ?? importedEmployeeId(change.fields.employeeCode);
      const profileRef = doc(db, "employees", id);
      const salaryRef = doc(db, "employeeCompensation", id);
      const [profile, salary] = await Promise.all([
        transaction.get(profileRef),
        change.salary === undefined && !change.officialProfile ? undefined : transaction.get(salaryRef)
      ]);
      const updated = profile.data()?.updatedAt;
      const revision = typeof updated === "string" ? updated : updated?.toDate().toISOString();
      if (profile.exists() !== Boolean(change.current) ||
          (change.current && revision && revision !== change.current.updatedAt) ||
          (salary && ((salary.data()?.monthlySalaryVnd ?? null) !== (change.currentSalary ?? null) ||
            (change.officialProfile && salary.data()?.updatedAt?.toDate().toISOString() !== change.compensationRevision)))) {
        throw new Error("An employee record changed. Refresh the import preview or reopen the editor and try again.");
      }
      return { change, profileRef, salaryRef };
    }));

    for (const { change, profileRef, salaryRef } of pending) {
      if (!change.current) {
        transaction.set(profileRef, {
          userUid: null, email: "", phone: null, jobTitle: "",
          startDate: null, status: "official", managerUid: null, avatarPath: null,
          createdAt: serverTimestamp(), createdByUid: uid,
          ...change.fields, updatedAt: serverTimestamp()
        });
      } else {
        transaction.update(profileRef, { ...change.fields, updatedAt: serverTimestamp() });
      }
      if (change.salary !== undefined || change.officialProfile) {
        transaction.set(salaryRef, {
          ...(change.salary === undefined ? {} : { monthlySalaryVnd: change.salary ?? deleteField() }),
          ...(change.officialProfile ? { officialProfile: change.officialProfile } : {}),
          updatedAt: serverTimestamp()
        }, { merge: true });
      }
    }
  });
}





