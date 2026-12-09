import type { EmployeeRecord, EmploymentStatus } from "../types/domain";

const vietnamDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit"
});

export const employmentStatusLabels: Record<EmploymentStatus, string> = {
  probation: "Thử việc",
  official: "Chính thức",
  resigned: "Nghỉ việc"
};

export function employmentDate(now = new Date()): string {
  const parts = Object.fromEntries(vietnamDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join("-");
}

export function probationEndDate(start: string | null | undefined): string | null {
  const date = start?.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const startDate = new Date(date + "T00:00:00Z");
  if (Number.isNaN(+startDate) || startDate.toISOString().slice(0, 10) !== date) return null;

  const [year, month, day] = date.split("-").map(Number);
  const firstOfEndMonth = new Date(Date.UTC(year, month + 1, 1));
  const lastDay = new Date(Date.UTC(firstOfEndMonth.getUTCFullYear(), firstOfEndMonth.getUTCMonth() + 1, 0)).getUTCDate();
  firstOfEndMonth.setUTCDate(Math.min(day, lastDay));
  return firstOfEndMonth.toISOString().slice(0, 10);
}

export function employeeStartDate(
  employee: Pick<EmployeeRecord, "startDate" | "probationStartDate">,
  legacyProbationDate?: string | null
): string | null {
  return (employee.startDate || employee.probationStartDate || legacyProbationDate)?.slice(0, 10) || null;
}

export function employeePay(
  employee: Pick<EmployeeRecord, "status" | "startDate" | "probationStartDate">,
  officialNetSalaryVnd: number | null | undefined,
  probationDate: string | null | undefined,
  asOf = employmentDate()
): { status: EmploymentStatus; netSalaryVnd: number | null; probationEnds: string | null } {
  if (employee.status === "resigned" || employee.status === "inactive") {
    return { status: "resigned", netSalaryVnd: 0, probationEnds: null };
  }
  const trialStart = employeeStartDate(employee, probationDate);
  const trial = employee.status === "probation" || (employee.status === "active" && !!trialStart);
  if (!trial) return { status: "official", netSalaryVnd: officialNetSalaryVnd ?? null, probationEnds: null };

  const start = trialStart?.slice(0, 10);
  const probationEnds = probationEndDate(start);
  if (probationEnds && asOf >= probationEnds) {
    return { status: "official", netSalaryVnd: officialNetSalaryVnd ?? null, probationEnds };
  }
  const netSalaryVnd = !probationEnds || officialNetSalaryVnd == null
    ? null
    : start && asOf < start ? 0 : Math.round(officialNetSalaryVnd * 0.85);
  return { status: "probation", netSalaryVnd, probationEnds };
}

