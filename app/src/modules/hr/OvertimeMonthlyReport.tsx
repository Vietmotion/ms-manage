import { UiText } from "../../core/components/UiText";
import { TableSortIcon } from "../../core/components/TableSortIcon";
import { useState } from "react";
import { monthlyOvertime } from "../../core/utils/payroll";
import type { EmployeeCompensation } from "../../core/services/repositories/employee-profiles.repository";
import type { OvertimeRequest } from "../../core/services/repositories/employee-work.repository";
import type { EmployeeRecord } from "../../core/types/domain";
import { durationLabel, standardWorkdays, type DailyWorkTotal } from "../../core/utils/employee-work";

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const columns = [
  ["name", <UiText id="HR" />], ["count", "Phiếu đã duyệt"], ["submitted", "OT đã ghi"],
  ["minutes", "OT tính tiền"], ["rate", "Lương giờ"], ["amount", "Tiền OT tạm tính"], ["unmatched", "Đối chiếu"]
] as const;
type SortColumn = typeof columns[number][0];

interface ReportProps {
  month: string;
  requests: OvertimeRequest[];
  totals: DailyWorkTotal[];
  profiles: Map<string, EmployeeRecord>;
  compensation: Record<string, EmployeeCompensation>;
  onViewRequests: (employeeId: string) => void;
}

export function OvertimeMonthlyReport({ month, requests, totals, profiles, compensation, onViewRequests }: ReportProps) {
  const [sort, setSort] = useState<{ column: SortColumn; direction: 1 | -1 }>({ column: "minutes", direction: -1 });
  const overtime = monthlyOvertime(month, requests, totals, compensation);
  if (!overtime.size) return <p className="muted">Tháng này chưa có phiếu OT đã duyệt.</p>;

  const workdays = standardWorkdays(month);
  const rows = [...overtime].map(([id, row]) => ({
    ...row, id, name: profiles.get(id)?.fullName || "Hồ sơ không còn khả dụng",
    unmatched: row.missingDays + row.missingRates
  })).sort((a, b) => {
    const left = sort.column === "rate" && a.mixedRates ? null : a[sort.column];
    const right = sort.column === "rate" && b.mixedRates ? null : b[sort.column];
    if (left === null || right === null) return Number(left === null) - Number(right === null) || a.name.localeCompare(b.name, "vi");
    const order = typeof left === "number" && typeof right === "number"
      ? left - right : String(left).localeCompare(String(right), "vi");
    return order * sort.direction || a.name.localeCompare(b.name, "vi");
  });
  const incomplete = rows.some((row) => row.missingDays > 0 || row.missingRates > 0);
  const totalAmount = rows.reduce((sum, row) => sum + row.amount, 0);

  return <>
    <p className="muted">Lương giờ = lương tháng net ÷ {workdays} ngày làm việc ÷ 8 giờ. Ngày làm việc tính từ thứ Hai đến thứ Sáu, trừ ngày lễ trong lịch OT. Nếu thiếu lương tháng, dùng lương giờ đã lưu trong hồ sơ.</p>
    <p className="muted">Tiền tạm tính = giờ OT tính tiền × lương giờ × hệ số ngày. Ngày thường 100% và trừ phần thiếu so với 8 giờ làm. Thứ Bảy và Chủ nhật 150% và tính toàn bộ giờ OT. Ngày lễ trong lịch OT áp dụng hệ số 300%.</p>
    <div className="hr-scroll">
      <table className="hr-table" aria-labelledby="ot-final-title">
        <thead><tr>
          {columns.map(([column, label]) => {
            const active = sort.column === column;
            return <th key={column} scope="col" aria-sort={active ? (sort.direction === 1 ? "ascending" : "descending") : undefined}>
              <button type="button" className="tasks-sort-button" aria-pressed={active}
                onClick={() => setSort((previous) => ({
                  column, direction: previous.column === column && previous.direction === 1 ? -1 : 1
                }))}>
                <TableSortIcon direction={active ? sort.direction : undefined} />
                {label}
              </button>
            </th>;
          })}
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
