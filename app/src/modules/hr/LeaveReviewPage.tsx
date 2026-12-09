import { UiText } from "../../core/components/UiText";
import { useEffect, useState } from "react";
import { hrQueryRole } from "../../core/types/auth";
import { useAuth } from "../../core/hooks/useAuth";
import { subscribeEmployees, subscribeLeaveRequests, updateLeaveRequestStatus } from "../../core/services/repositories/hr.repository";
import type { EmployeeRecord, LeaveRequestRecord } from "../../core/types/domain";
import { leaveStatuses, leaveTypes } from "../../core/utils/employee-work";

type LeaveStatus = LeaveRequestRecord["status"];

export function LeaveReviewPage() {
  const { user } = useAuth();
  const [employees, setEmployees] = useState<EmployeeRecord[] | null>(null);
  const [requests, setRequests] = useState<LeaveRequestRecord[] | null>(null);
  const [filter, setFilter] = useState<LeaveStatus | "all">("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!user) return;
    return subscribeEmployees(user.uid, hrQueryRole(user), setEmployees, () => setError("Không tải được danh sách nhân sự."));
  }, [user]);

  useEffect(() => {
    if (!user || !employees) return;
    return subscribeLeaveRequests(user.uid, hrQueryRole(user), employees, setRequests, () => setError("Không tải được đơn xin nghỉ."));
  }, [user, employees]);

  async function review(id: string, status: "approved" | "rejected") {
    if (!user || user.accessTeam === "admin" || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await updateLeaveRequestStatus(id, status, user.uid);
      setNotice(status === "approved" ? "Đã duyệt đơn xin nghỉ." : "Đã từ chối đơn xin nghỉ.");
    } catch {
      setError("Không thể cập nhật đơn xin nghỉ.");
    } finally {
      setBusy(false);
    }
  }

  const names = new Map(employees?.map((employee) => [employee.id, employee.fullName]));
  const visible = requests?.filter((request) => filter === "all" || request.status === filter) ?? [];
  return <section className="panel stack-gap">
    <header className="ms-work-heading">
      <div><h2><UiText id="Leave reviews" /></h2>
        {requests && <p className="muted">{requests.filter((request) => request.status === "pending").length} đơn chờ duyệt</p>}
      </div>
      <label><UiText id="Status" /> <select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
        <option value="all"><UiText id="All" /></option>
        {Object.entries(leaveStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </header>
    {error && <p className="error-text" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!error && !visible.length && <p className="muted">{requests ? "Không có đơn ở trạng thái này." : "Đang tải đơn xin nghỉ…"}</p>}
    <ul className="ms-work-records">{visible.map((request) => <li key={request.id}>
      <div className="ms-work-heading">
        <strong>{names.get(request.employeeId) ?? "Hồ sơ nhân sự"} · {leaveTypes[request.leaveType]}</strong>
        <span className="hr-status">{leaveStatuses[request.status]}</span>
      </div>
      <p>{request.startDate.slice(0, 10)} → {request.endDate.slice(0, 10)}</p>
      <p>{request.reason}</p>
      {request.status === "pending" && user?.accessTeam !== "admin" && <div className="inline-actions">
        <button type="button" className="primary-btn" disabled={busy} onClick={() => void review(request.id, "approved")}>Duyệt</button>
        <button type="button" className="danger-btn" disabled={busy} onClick={() => void review(request.id, "rejected")}>Từ chối</button>
      </div>}
    </li>)}</ul>
  </section>;
}
