import type { EmployeeCompensation } from "../../core/services/repositories/employee-profiles.repository";
import type { OvertimeRequest } from "../../core/services/repositories/employee-work.repository";
import type { EmployeeRecord } from "../../core/types/domain";
import { durationLabel, overtimeAdjustments, overtimePercentage, requiredWorkMinutes, standardWorkdays, type DailyWorkTotal } from "../../core/utils/employee-work";

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

interface ReportProps {
  month: string;
  requests: OvertimeRequest[];
  totals: DailyWorkTotal[];
  profiles: Map<string, EmployeeRecord>;
  compensation: Record<string, EmployeeCompensation>;
  onViewRequests: (employeeId: string) => void;
}

export function OvertimeMonthlyReport({ month, requests, totals, profiles, compensation, onViewRequests }: ReportProps) {
  const approved = requests.filter((request) => request.status === "approved" && request.date.startsWith(month + "-"));
  if (!approved.length) return <p className="muted">Tháng này chưa có phiếu OT đã duyệt.</p>;

  const adjustments = overtimeAdjustments(approved, totals);
  const workdays = standardWorkdays(month);
  const byEmployee = new Map<string, { count: number; submitted: number; minutes: number; weightedMinutes: number; missingDays: number }>();
  for (const request of approved) {
    const row = byEmployee.get(request.employeeId) ?? { count: 0, submitted: 0, minutes: 0, weightedMinutes: 0, missingDays: 0 };
    const adjustment = adjustments.get(request.id);
    row.count += 1;
    row.submitted += request.minutes;
    row.minutes += adjustment?.eligible ?? 0;
    row.weightedMinutes += (adjustment?.eligible ?? 0) * overtimePercentage(request.date);
    row.missingDays += adjustment ? 0 : 1;
    byEmployee.set(request.employeeId, row);
  }

  const rows = Array.from(byEmployee, ([id, row]) => {
    const profile = profiles.get(id);
    const pay = compensation[id];
    const monthly = pay?.monthlySalaryVnd;
    const hourly = pay?.officialProfile?.hourlyPayVnd;
    const rate = workdays > 0 && typeof monthly === "number" && Number.isFinite(monthly) && monthly > 0
      ? monthly / (workdays * requiredWorkMinutes / 60)
      : typeof hourly === "number" && Number.isFinite(hourly) && hourly > 0 ? hourly : null;
    const amount = row.minutes === 0
      ? row.missingDays ? null : 0
      : rate === null ? null : Math.round(row.weightedMinutes * rate / 6000);
    return { ...row, id, name: profile?.fullName || "Hồ sơ không còn khả dụng", rate, amount };
  }).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "vi"));
  const incomplete = rows.some((row) => row.missingDays > 0 || row.amount === null);
  const knownAmounts = rows.filter((row) => row.amount !== null);
  const totalAmount = knownAmounts.reduce((sum, row) => sum + (row.amount ?? 0), 0);

  return <>
    <p className="muted">Lương giờ = lương tháng net ÷ {workdays} ngày làm việc ÷ 8 giờ. Ngày làm việc tính từ thứ Hai đến thứ Sáu, trừ ngày lễ trong lịch OT. Nếu thiếu lương tháng, dùng lương giờ đã lưu trong hồ sơ.</p>
    <p className="muted">Tiền tạm tính = giờ OT còn lại sau khi bù đủ 8 giờ làm × lương giờ × hệ số ngày. Ngày thường 100%, thứ Bảy và Chủ nhật 150%, ngày lễ trong lịch OT 300%.</p>
    <div className="hr-scroll">
      <table className="hr-table" aria-labelledby="ot-final-title">
        <thead><tr>
          <th scope="col">Nhân sự</th><th scope="col">Phiếu đã duyệt</th><th scope="col">OT đã ghi</th><th scope="col">OT tính tiền</th>
          <th scope="col">Lương giờ</th><th scope="col">Tiền OT tạm tính</th><th scope="col">Đối chiếu</th>
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <th scope="row">{row.name}</th>
          <td><a href="#ot-requests" onClick={() => onViewRequests(row.id)}
            aria-label={`Xem ${row.count} phiếu OT đã duyệt của ${row.name}`}>{row.count} phiếu</a></td>
          <td>{durationLabel(row.submitted)}</td>
          <td>{durationLabel(row.minutes)}</td>
          <td>{row.rate === null ? "Thiếu dữ liệu lương" : vnd.format(row.rate)}</td>
          <td>{row.amount !== null ? vnd.format(row.amount) : row.missingDays ? "Chờ đối chiếu giờ làm" : "Chờ dữ liệu lương"}</td>
          <td>{[
            row.missingDays > 0 ? `${row.missingDays} phiếu chưa có giờ làm để đối chiếu` : "",
            row.rate === null ? "Thiếu lương tháng và lương giờ" : ""
          ].filter(Boolean).join(" · ") || "Đã đối chiếu"}</td>
        </tr>)}</tbody>
        <tfoot><tr>
          <th scope="row">{incomplete ? "Tổng đã đối chiếu" : "Tổng tháng"} · {rows.length} nhân sự</th>
          <td>{approved.length}</td>
          <td>{durationLabel(rows.reduce((sum, row) => sum + row.submitted, 0))}</td>
          <td>{durationLabel(rows.reduce((sum, row) => sum + row.minutes, 0))}</td>
          <td>—</td>
          <td>{knownAmounts.length ? vnd.format(totalAmount) : "—"}</td>
          <td>{incomplete ? "Còn dữ liệu cần bổ sung" : "Đã đối chiếu"}</td>
        </tr></tfoot>
      </table>
    </div>
  </>;
}
