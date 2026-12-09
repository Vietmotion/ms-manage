import { UiText } from "../../core/components/UiText";
import { monthlyOvertime } from "../../core/utils/payroll";
import type { EmployeeCompensation } from "../../core/services/repositories/employee-profiles.repository";
import type { OvertimeRequest } from "../../core/services/repositories/employee-work.repository";
import type { EmployeeRecord } from "../../core/types/domain";
import { durationLabel, standardWorkdays, type DailyWorkTotal } from "../../core/utils/employee-work";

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
  const overtime = monthlyOvertime(month, requests, totals, compensation);
  if (!overtime.size) return <p className="muted">Tháng này chưa có phiếu OT đã duyệt.</p>;

  const workdays = standardWorkdays(month);
  const rows = [...overtime].map(([id, row]) => ({
    ...row, id, name: profiles.get(id)?.fullName || "Hồ sơ không còn khả dụng"
  })).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "vi"));
  const incomplete = rows.some((row) => row.missingDays > 0 || row.missingRates > 0);
  const totalAmount = rows.reduce((sum, row) => sum + row.amount, 0);

  return <>
    <p className="muted">Lương giờ = lương tháng net ÷ {workdays} ngày làm việc ÷ 8 giờ. Ngày làm việc tính từ thứ Hai đến thứ Sáu, trừ ngày lễ trong lịch OT. Nếu thiếu lương tháng, dùng lương giờ đã lưu trong hồ sơ.</p>
    <p className="muted">Tiền tạm tính = giờ OT còn lại sau khi bù đủ 8 giờ làm × lương giờ × hệ số ngày. Ngày thường 100%, thứ Bảy và Chủ nhật 150%, ngày lễ trong lịch OT 300%.</p>
    <div className="hr-scroll">
      <table className="hr-table" aria-labelledby="ot-final-title">
        <thead><tr>
          <th scope="col"><UiText id="HR" /></th><th scope="col">Phiếu đã duyệt</th><th scope="col">OT đã ghi</th><th scope="col">OT tính tiền</th>
          <th scope="col">Lương giờ</th><th scope="col">Tiền OT tạm tính</th><th scope="col">Đối chiếu</th>
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <th scope="row">{row.name}</th>
          <td><a href="#ot-requests" onClick={() => onViewRequests(row.id)}
            aria-label={`Xem ${row.count} phiếu OT đã duyệt của ${row.name}`}>{row.count} phiếu</a></td>
          <td>{durationLabel(row.submitted)}</td>
          <td>{durationLabel(row.minutes)}</td>
          <td>{row.mixedRates ? "Theo ngày hiệu lực" : row.rate === null ? "Thiếu dữ liệu lương" : vnd.format(row.rate)}</td>
          <td>{vnd.format(row.amount)}</td>
          <td>{[
            row.missingDays > 0 ? `${row.missingDays} phiếu chưa có giờ làm để đối chiếu` : "",
            row.missingRates > 0 ? `${row.missingRates} phiếu thiếu dữ liệu lương` : ""
          ].filter(Boolean).join(" · ") || "Đã đối chiếu"}</td>
        </tr>)}</tbody>
        <tfoot><tr>
          <th scope="row">{incomplete ? "Tổng đã đối chiếu" : "Tổng tháng"} · {rows.length} nhân sự</th>
          <td>{rows.reduce((sum, row) => sum + row.count, 0)}</td>
          <td>{durationLabel(rows.reduce((sum, row) => sum + row.submitted, 0))}</td>
          <td>{durationLabel(rows.reduce((sum, row) => sum + row.minutes, 0))}</td>
          <td>—</td>
          <td>{vnd.format(totalAmount)}</td>
          <td>{incomplete ? "Còn dữ liệu cần bổ sung" : "Đã đối chiếu"}</td>
        </tr></tfoot>
      </table>
    </div>
  </>;
}
