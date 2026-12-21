import type { LeaveRequestRecord, LeaveType } from "../types/domain";

export const leaveTypes: Record<LeaveType, string> = { annual: "Phép năm", sick: "Nghỉ ốm", unpaid: "Nghỉ không lương" };
export const leaveStatuses: Record<LeaveRequestRecord["status"], string> = {
  pending: "Chờ duyệt", approved: "Đã duyệt", rejected: "Từ chối"
};

export const overtimeStatuses = {
  pending: "Chờ duyệt",
  clarification: "Cần giải trình",
  approved: "Đã duyệt",
  rejected: "Từ chối"
} as const;

export type OvertimeStatus = keyof typeof overtimeStatuses;

export function timeMinutes(time: string) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Nhập giờ hợp lệ.");
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function workMinutes(start: string, end: string, breakMinutes: number) {
  const duration = timeMinutes(end) - timeMinutes(start);
  if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || duration <= breakMinutes) {
    throw new Error("Giờ kết thúc phải sau giờ bắt đầu và đủ thời gian nghỉ giữa ca.");
  }
  return duration - breakMinutes;
}

export function timeLabel(minutes: number): string {
  return [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

export function durationLabel(minutes: number) {
  return `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
}

export const annualLeaveAllowance = 12;

export function annualLeaveSummary(requests: LeaveRequestRecord[], year: string) {
  const yearStart = Date.parse(`${year}-01-01`);
  const yearEnd = Date.parse(`${year}-12-31`);
  const approved = new Set<number>();
  const pending = new Set<number>();
  for (const request of requests) {
    if (request.leaveType !== "annual" || request.status === "rejected") continue;
    const days = request.status === "approved" ? approved : pending;
    const start = Math.max(yearStart, Date.parse(request.startDate.slice(0, 10)));
    const end = Math.min(yearEnd, Date.parse(request.endDate.slice(0, 10)));
    for (let day = start; day <= end; day += 86_400_000) days.add(day);
  }
  for (const day of approved) pending.delete(day);
  return {
    allowance: annualLeaveAllowance,
    used: approved.size,
    pending: pending.size,
    remaining: Math.max(0, annualLeaveAllowance - approved.size),
    excess: Math.max(0, approved.size - annualLeaveAllowance)
  };
}

export const requiredWorkMinutes = 8 * 60;

const fixedHolidays = new Set(["01-01", "04-30", "05-01", "09-02"]);
const lunarHolidays = new Set([
  "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19", "2026-02-20", "2026-04-26",
  "2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-04-16"
]);

export function overtimePercentage(date: string) {
  if (fixedHolidays.has(date.slice(5)) || lunarHolidays.has(date)) return 300;
  return isOvertimeWeekend(date) ? 150 : 100;
}

export function isOvertimeWeekend(date: string) {
  const weekday = new Date(date + "T00:00:00Z").getUTCDay();
  return weekday === 0 || weekday === 6;
}

export function standardWorkdays(month: string) {
  const date = new Date(month + "-01T00:00:00Z");
  let count = 0;
  while (Number.isFinite(date.getTime())) {
    const day = date.toISOString().slice(0, 10);
    if (!day.startsWith(month + "-")) break;
    if (overtimePercentage(day) === 100) count += 1;
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return count;
}

export interface DailyWorkTotal {
  userUid: string;
  employeeId: string;
  date: string;
  minutes: number;
}

interface OvertimeEntry extends DailyWorkTotal {
  id: string;
  startTime: string;
  status: OvertimeStatus;
}

export function overtimeAdjustments(requests: OvertimeEntry[], totals: DailyWorkTotal[]) {
  const key = (item: DailyWorkTotal) => JSON.stringify([item.userUid, item.employeeId, item.date]);
  const reported = new Map(totals.map((total) => [key(total), total.minutes]));
  const remaining = new Map(totals.map((total) => [key(total), Math.max(0, requiredWorkMinutes - total.minutes)]));
  const adjustments = new Map<string, { deducted: number; eligible: number; worked: number }>();
  const ordered = [...requests].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));
  for (const request of ordered) {
    const day = key(request);
    const deficit = remaining.get(day);
    const worked = reported.get(day);
    if (request.status === "rejected") continue;
    if (isOvertimeWeekend(request.date)) {
      adjustments.set(request.id, { deducted: 0, eligible: request.minutes, worked: worked ?? 0 });
      continue;
    }
    if (worked === undefined || deficit === undefined) continue;
    const deducted = Math.min(request.minutes, deficit);
    adjustments.set(request.id, { deducted, eligible: request.minutes - deducted, worked });
    remaining.set(day, deficit - deducted);
  }
  return adjustments;
}

