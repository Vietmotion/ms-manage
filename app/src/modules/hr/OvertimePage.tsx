import { UiText } from "../../core/components/UiText";
import { useEffect, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { hrQueryRole } from "../../core/types/auth";
import { useAuth } from "../../core/hooks/useAuth";
import type { EmployeeRecord } from "../../core/types/domain";
import { durationLabel, overtimeAdjustments, overtimePercentage, overtimeStatuses, type DailyWorkTotal, type OvertimeStatus } from "../../core/utils/employee-work";
import { reviewOvertime, subscribeDailyWorkTotals, subscribeOvertime, type OvertimeRequest } from "../../core/services/repositories/employee-work.repository";
import { subscribeEmployees } from "../../core/services/repositories/hr.repository";
import { subscribeEmployeeCompensation, type EmployeeCompensation } from "../../core/services/repositories/employee-profiles.repository";
import { employmentDate } from "../../core/utils/employee-pay";
import { OvertimeMonthlyReport } from "./OvertimeMonthlyReport";

import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";

export function OvertimePage() {
  const { user } = useAuth();
  const canRead = user?.role === "admin" || user?.accessTeam === "admin";
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [totals, setTotals] = useState<DailyWorkTotal[]>([]);
  const [totalsReady, setTotalsReady] = useState(false);
  const [compensation, setCompensation] = useState<Record<string, EmployeeCompensation> | null>(null);
  const [reportError, setReportError] = useState("");
  const [month, setMonth] = useState(() => employmentDate().slice(0, 7));
  const [requests, setRequests] = useState<OvertimeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<OvertimeStatus | "all">("all");
  const [employeeFilter, setEmployeeFilter] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!user || !canRead) return;
    const stopEmployees = subscribeEmployees(user.uid, hrQueryRole(user), setEmployees, () => setError("Không tải được danh sách nhân sự."));
    const stopRequests = subscribeOvertime(null, (records) => { setRequests(records); setLoading(false); }, () => {
      setError("Không tải được yêu cầu OT.");
      setReportError("Không tải được yêu cầu OT để lập báo cáo.");
      setLoading(false);
    });
    const stopJobs = subscribeJobs(setJobs, () => setError("Không tải được danh mục job."));
    const stopTotals = subscribeDailyWorkTotals(null, (records) => { setTotals(records); setTotalsReady(true); }, () => {
      setReportError("Không tải được tổng giờ làm theo ngày.");
    });
    const stopCompensation = subscribeEmployeeCompensation(setCompensation, () => setReportError("Không tải được lương giờ của nhân sự."));
    return () => { stopEmployees(); stopRequests(); stopJobs(); stopTotals(); stopCompensation(); };
  }, [user, canRead]);

  async function review(event: FormEvent<HTMLFormElement>, request: OvertimeRequest) {
    event.preventDefault();
    if (user?.role !== "admin" || submitting) return;
    const form = event.currentTarget;
    const data = new FormData(form, (event.nativeEvent as SubmitEvent).submitter);
    const decision = data.get("decision");
    if (decision !== "approved" && decision !== "clarification" && decision !== "rejected") return;
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      await reviewOvertime(request, user.uid, decision, String(data.get("note") ?? ""));
      setNotice(`Đã cập nhật yêu cầu OT · ${overtimeStatuses[decision]}.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể cập nhật yêu cầu.");
    } finally {
      setSubmitting(false);
    }
  }

  const adjustments = overtimeAdjustments(requests.filter((request) => request.status !== "approved"), totals);
  const approvedAdjustments = overtimeAdjustments(requests.filter((request) => request.status === "approved"), totals);
  const visible = requests.filter((request) => (status === "all" || request.status === status) &&
    (!employeeFilter || (request.employeeId === employeeFilter && request.date.startsWith(month + "-"))));
  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const profiles = new Map(employees.map((employee) => [employee.id, employee]));
  if (!canRead) return <Navigate to="/forbidden" replace />;
  const approved = visible.filter((request) => request.status === "approved");
  const needsReview = visible.filter((request) => request.status === "pending" || request.status === "clarification");
  const rejected = visible.filter((request) => request.status === "rejected");

  function renderRequest(request: OvertimeRequest) {
    const pay = (request.status === "approved" ? approvedAdjustments : adjustments).get(request.id);
    const employee = profiles.get(request.employeeId);
    const job = request.jobId ? jobById.get(request.jobId) : undefined;
    return <li key={request.id}>
      <details className="ot-request">
        <summary>
          <span>
            <strong>{employee?.fullName || "Hồ sơ nhân sự không còn khả dụng"}</strong>
            <span>{job?.name ?? request.jobName ?? (request.jobId ? "Không có tên job" : "Phiếu chưa gắn job")}</span>
            <span>{request.date} · {request.startTime} → {request.endTime} · {durationLabel(request.minutes)}</span>
          </span>
          <span className="ghost-btn ot-request-expand">Chi tiết</span>
          <span className="ghost-btn ot-request-collapse">Thu gọn</span>
        </summary>
        <div className="ot-request-details">
          <p><strong><UiText id="Status" /></strong> · {overtimeStatuses[request.status]}</p>
          {request.jobId && <p><strong>Mã job</strong> · {jobDisplayId(job ?? request.jobId)}</p>}
          {pay && <p>Giờ làm đã báo cáo {durationLabel(pay.worked)} · <strong>OT tính tiền {durationLabel(pay.eligible)}</strong>
            {pay.deducted > 0 && ` · Trừ ${durationLabel(pay.deducted)} bù giờ làm thiếu`}</p>}
          <p>Hệ số OT {overtimePercentage(request.date)}%</p>
          {!pay && request.status !== "rejected" && <p className="muted">Chưa có tổng giờ làm để đối chiếu.</p>}
          <p><strong>Nội dung OT</strong> · {request.reason || "—"}</p>
          {request.reviewNote && <p><strong>Phản hồi gần nhất</strong> · {request.reviewNote}</p>}
          {request.response && <p><strong>Giải trình của nhân sự</strong> · {request.response}</p>}
          {request.status === "pending" && user?.role === "admin" && <form className="form-grid" onSubmit={(event) => void review(event, request)}>
            <label>Phản hồi <textarea name="note" rows={2} maxLength={1000} /></label>
            <div className="inline-actions">
              <button name="decision" value="approved" className="primary-btn" disabled={submitting}>Duyệt!</button>
              <button name="decision" value="clarification" className="ghost-btn" disabled={submitting}>Yêu cầu giải trình</button>
              <button name="decision" value="rejected" className="ghost-btn" disabled={submitting}>Từ chối</button>
            </div>
          </form>}
        </div>
      </details>
    </li>;
  }

  return <section className="panel stack-gap hr-page">
    <section className="stack-gap" aria-labelledby="ot-final-title">
      <header className="ms-work-heading">
        <h2 id="ot-final-title"><UiText id="Monthly approved overtime" /></h2>
        <label>Tháng OT <input type="month" value={month} onChange={(event) => {
          if (event.target.value) setMonth(event.target.value);
        }} /></label>
      </header>
      {reportError ? <p className="error-text" role="alert">{reportError}</p>
        : loading || !totalsReady || !compensation ? <p className="muted">Đang tải báo cáo OT…</p>
        : <OvertimeMonthlyReport month={month} requests={requests} totals={totals} profiles={profiles} compensation={compensation}
            onViewRequests={(id) => { setEmployeeFilter(id); setStatus("approved"); }} />}
    </section>
    <header className="ms-work-heading"><div><h2 id="ot-requests"><UiText id="Overtime requests" /></h2>
      <p className="muted">Hiển thị {visible.length}/{requests.length} phiếu · {requests.filter((request) => request.status === "pending").length} chờ duyệt</p></div>
      <label><UiText id="Status" /> <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
        <option value="all"><UiText id="All" /></option>{Object.entries(overtimeStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </header>
    {employeeFilter && <div className="inline-actions">
      <span>{profiles.get(employeeFilter)?.fullName ?? employeeFilter} · {month.split("-").reverse().join("/")}</span>
      <button className="ghost-btn" type="button" onClick={() => { setEmployeeFilter(null); setStatus("all"); }}>Xem tất cả phiếu</button>
    </div>}
    {error && <p className="error-text" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="ms-work-grid ot-request-columns">
      <section className="stack-gap" aria-labelledby="ot-approved-title">
        <h3 id="ot-approved-title">Đã duyệt · {approved.length}</h3>
        {approved.length > 0 ? <ul className="ms-work-records">{approved.map(renderRequest)}</ul>
          : <p className="muted">{loading ? "Đang tải…" : "Chưa có phiếu đã duyệt trong phạm vi đang xem."}</p>}
      </section>
      <section className="stack-gap" aria-labelledby="ot-action-title">
        <h3 id="ot-action-title">Chờ duyệt và cần giải trình · {needsReview.length}</h3>
        {needsReview.length > 0 ? <ul className="ms-work-records">{needsReview.map(renderRequest)}</ul>
          : <p className="muted">{loading ? "Đang tải…" : "Chưa có phiếu cần xử lý trong phạm vi đang xem."}</p>}
      </section>
    </div>
    {rejected.length > 0 && <details className="dashboard-history" key={status} open={status === "rejected" || undefined}>
      <summary>Từ chối · {rejected.length}</summary>
      <ul className="ms-work-records">{rejected.map(renderRequest)}</ul>
    </details>}
  </section>;
}




