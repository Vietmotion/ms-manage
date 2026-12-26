import type { EmployeeCompensation } from "../services/repositories/employee-profiles.repository";
import type { OvertimeRequest } from "../services/repositories/employee-work.repository";
import type { EmployeeRecord } from "../types/domain";
import { employeeStartDate, probationEndDate } from "./employee-pay";
import { overtimeAdjustments, overtimePercentage, requiredWorkMinutes, standardWorkdays, type DailyWorkTotal } from "./employee-work";

function salaryOn(pay: EmployeeCompensation | undefined, date: string) {
  const history = pay?.salaryHistory;
  if (!history?.length) return pay?.monthlySalaryVnd ?? null;
  for (let index = history.length - 1; index >= 0; index--) {
    if (history[index].effectiveDate <= date) return history[index].monthlySalaryVnd;
  }
  return null;
}

export function approvedOvertimeDetails(
  month: string, requests: OvertimeRequest[], totals: DailyWorkTotal[], compensation: Record<string, EmployeeCompensation>
) {
  const approved = requests.filter((request) => request.status === "approved" && request.date.startsWith(month + "-"));
  const adjustments = overtimeAdjustments(approved, totals);
  const workdays = standardWorkdays(month);
  return approved.map((request) => {
    const pay = compensation[request.employeeId];
    const salary = salaryOn(pay, request.date);
    const hourly = pay?.salaryHistory?.length ? null : pay?.officialProfile?.hourlyPayVnd ?? null;
    const rate = workdays && salary !== null ? salary / (workdays * requiredWorkMinutes / 60) : hourly;
    const adjustment = adjustments.get(request.id);
    const percent = overtimePercentage(request.date);
    const amount = !adjustment || (adjustment.eligible > 0 && rate === null)
      ? null : adjustment.eligible * percent * (rate ?? 0) / 6000;
    return { request, rate, adjustment, percent, amount };
  });
}

export function monthlyOvertime(
  month: string, requests: OvertimeRequest[], totals: DailyWorkTotal[], compensation: Record<string, EmployeeCompensation>
) {
  const rows = new Map<string, { count: number; submitted: number; minutes: number; missingDays: number; missingRates: number; rate: number | null; mixedRates: boolean; amount: number }>();
  for (const { request, rate, adjustment, amount } of approvedOvertimeDetails(month, requests, totals, compensation)) {
    const row = rows.get(request.employeeId) ??
      { count: 0, submitted: 0, minutes: 0, missingDays: 0, missingRates: 0, rate: null, mixedRates: false, amount: 0 };
    row.count++;
    row.submitted += request.minutes;
    row.minutes += adjustment?.eligible ?? 0;
    if (!adjustment) row.missingDays++;
    if (rate !== null) {
      row.mixedRates ||= row.rate !== null && row.rate !== rate;
      row.rate = rate;
      row.amount += amount ?? 0;
    } else if (adjustment?.eligible) row.missingRates++;
    rows.set(request.employeeId, row);
  }
  return new Map([...rows].map(([id, row]) => [id, { ...row, amount: Math.round(row.amount) }]));
}

export function monthlyPayroll(
  month: string, today: string, employees: EmployeeRecord[], compensation: Record<string, EmployeeCompensation>,
  overtime: OvertimeRequest[], totals: DailyWorkTotal[]
) {
  const workdays = standardWorkdays(month);
  const payrollDays: string[] = [];
  const date = new Date(month + "-01T00:00:00Z");
  while (month <= today.slice(0, 7) && date.toISOString().startsWith(month + "-")) {
    const day = date.toISOString().slice(0, 10);
    if (overtimePercentage(day) === 100) payrollDays.push(day);
    date.setUTCDate(date.getUTCDate() + 1);
  }

  let base = 0;
  let incompleteEmployees = 0;
  for (const employee of employees) {
    const pay = compensation[employee.id];
    const hireDate = employeeStartDate(employee, pay?.officialProfile?.probationDate);
    const start = hireDate ?? employee.createdAt?.slice(0, 10);
    const probation = employee.status === "probation" || employee.status === "active" ||
      employee.probationStartDate || pay?.officialProfile?.probationDate ? hireDate : null;
    const end = pay?.officialProfile?.endDate?.slice(0, 10);
    if (!start || month < start.slice(0, 7) || (end && month > end.slice(0, 7)) || !payrollDays.length) continue;

    const resigned = employee.status === "resigned" || employee.status === "inactive";
    const probationEnds = probationEndDate(probation);
    if ((resigned && !end) || (employee.status === "probation" && !probationEnds)) {
      incompleteEmployees++;
      continue;
    }
    let employeeBase = 0;
    let missingSalary = false;
    for (const day of payrollDays) {
      if (day < start || (end && day > end)) continue;
      const salary = salaryOn(pay, day);
      if (salary === null) {
        missingSalary = true;
        continue;
      }
      employeeBase += (probationEnds && day < probationEnds ? Math.round(salary * 0.85) : salary) / workdays;
    }
    if (missingSalary) incompleteEmployees++;
    base += Math.round(employeeBase);
  }

  const overtimeRows = [...monthlyOvertime(month, overtime, totals, compensation).values()];
  return {
    base,
    overtime: overtimeRows.reduce((sum, row) => sum + row.amount, 0),
    incompleteOvertime: overtimeRows.reduce((sum, row) => sum + row.missingDays + row.missingRates, 0),
    incompleteEmployees
  };
}
