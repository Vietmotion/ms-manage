import { useEffect, useState } from "react";
import { subscribeEmployeeCompensation, type EmployeeCompensation } from "../../core/services/repositories/employee-profiles.repository";
import { subscribeDailyWorkTotals, subscribeOvertime, type OvertimeRequest } from "../../core/services/repositories/employee-work.repository";
import { subscribeEmployees } from "../../core/services/repositories/hr.repository";
import type { EmployeeRecord } from "../../core/types/domain";
import { durationLabel, type DailyWorkTotal } from "../../core/utils/employee-work";
import { approvedOvertimeDetails } from "../../core/utils/payroll";
import { financeSearchText } from "./finance-search";

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

export function ApprovedOvertimeExpenses({ uid, month, search }: { uid: string; month: string; search: string }) {
  const [requests, setRequests] = useState<OvertimeRequest[] | null>(null);
  const [totals, setTotals] = useState<DailyWorkTotal[] | null>(null);
  const [compensation, setCompensation] = useState<Record<string, EmployeeCompensation> | null>(null);
  const [employees, setEmployees] = useState<EmployeeRecord[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const fail = () => setFailed(true);
    const stops = [
      subscribeOvertime(null, setRequests, fail, "approved"),
      subscribeDailyWorkTotals(null, setTotals, fail),
      subscribeEmployeeCompensation(setCompensation, fail),
      subscribeEmployees(uid, "admin", setEmployees, fail)
    ];
    return () => stops.forEach((stop) => stop());
  }, [uid]);

  const ready = requests && totals && compensation && employees;
  const names = new Map(employees?.map((employee) => [employee.id, employee.fullName]));
  const periods = month ? [month] : [...new Set(requests?.map((request) => request.date.slice(0, 7)))];
  const keyword = financeSearchText(search);
  const rows = ready ? periods.flatMap((period) => approvedOvertimeDetails(period, requests, totals, compensation))
    .map((row) => ({ ...row, name: names.get(row.request.employeeId) ?? "Hồ sơ không còn khả dụng" }))
    .filter(({ name, request }) => [name, request.jobName ?? "", request.reason].some((value) => financeSearchText(value).includes(keyword)))
    .sort((left, right) => right.request.date.localeCompare(left.request.date)) : [];

  return <section className="stack-gap" aria-labelledby="approved-ot-expenses">
    <div>
      <h3 id="approved-ot-expenses">OT đã duyệt</h3>
      <p className="muted">Chi phí OT tạm tính theo phiếu đã duyệt. Giao dịch thanh toán được ghi ở bảng khoản chi.</p>
    </div>
    {failed ? <p className="error-text" role="alert">Không tải được dữ liệu OT.</p>
      : !ready ? <p className="muted">Đang tải phiếu OT…</p>
      : !rows.length ? <p className="muted">Không có phiếu OT phù hợp.</p>
      : <div className="hr-scroll"><table className="hr-table">
        <thead><tr>
          <th scope="col">Ngày OT</th><th scope="col">Nhân sự</th><th scope="col">Nội dung</th>
          <th scope="col">OT tính tiền</th><th scope="col">Hệ số</th><th scope="col">Tiền OT tạm tính</th>
        </tr></thead>
        <tbody>{rows.map(({ request, name, adjustment, percent, amount }) => <tr key={request.id}>
          <td>{request.date.split("-").reverse().join("/")}</td>
          <th scope="row">{name}</th>
          <td>{request.jobName ? `${request.jobName} · ${request.reason}` : request.reason}</td>
          <td>{adjustment ? durationLabel(adjustment.eligible) : "Chờ đối chiếu giờ làm"}</td>
          <td>{percent}%</td>
          <td>{amount !== null ? vnd.format(amount) : adjustment ? "Thiếu dữ liệu lương" : "—"}</td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}
