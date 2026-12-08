import { collection, deleteField, doc, onSnapshot, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "../../../firebase/config";
import { employmentDate } from "../../utils/employee-pay";
import { toIso } from "../../utils/firestore-map";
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

export interface SalaryChange {
  effectiveDate: string;
  monthlySalaryVnd: number | null;
}

export interface EmployeeCompensation {
  salaryHistory?: SalaryChange[];
  monthlySalaryVnd?: number;
  officialProfile?: OfficialEmployeeProfile;
  revision?: string;
}

export interface EmployeeChange {
  current?: EmployeeRecord;
  fields: Partial<EmployeeFields> & Pick<EmployeeFields, "employeeCode" | "fullName">;
  salary?: number | null;
  salaryEffectiveDate?: string;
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
        salaryHistory: data.salaryHistory,
        officialProfile: data.officialProfile,
        revision: toIso(data.updatedAt) || undefined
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
      const revision = toIso(updated);
      if (profile.exists() !== Boolean(change.current) ||
          (change.current && revision && revision !== change.current.updatedAt) ||
          (salary && ((salary.data()?.monthlySalaryVnd ?? null) !== (change.currentSalary ?? null) ||
            ((change.officialProfile || change.salary !== undefined) && (toIso(salary.data()?.updatedAt) || undefined) !== change.compensationRevision)))) {
        throw new Error("Hồ sơ đã thay đổi. Hãy mở lại hồ sơ rồi lưu lại.");
      }
      let salaryHistory: SalaryChange[] | undefined;
      if (change.salary !== undefined) {
        const previous = salary?.data();
        const history: SalaryChange[] = previous?.salaryHistory ??
          (typeof previous?.monthlySalaryVnd === "number"
            ? [{ effectiveDate: "0001-01-01", monthlySalaryVnd: previous.monthlySalaryVnd }]
            : []);
        const today = employmentDate();
        const effectiveDate = change.salaryEffectiveDate || today;
        if (effectiveDate > today || effectiveDate < (history[history.length - 1]?.effectiveDate ?? "")) {
          throw new Error("Ngày áp dụng lương phải từ lần cập nhật gần nhất đến hôm nay.");
        }
        salaryHistory = [...history, { effectiveDate, monthlySalaryVnd: change.salary }];
      }
      return { change, profileRef, salaryRef, salaryHistory };
    }));

    for (const { change, profileRef, salaryRef, salaryHistory } of pending) {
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
          ...(salaryHistory ? { salaryHistory } : {}),
          ...(change.officialProfile ? { officialProfile: change.officialProfile } : {}),
          updatedAt: serverTimestamp()
        }, { merge: true });
      }
    }
  });
}





