import { TaskScoreboard } from "../../core/components/TaskScoreboard";
import { UiText } from "../../core/components/UiText";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import type { EmployeeRecord, LeaveRequestRecord, LeaveType } from "../../core/types/domain";
import { employmentDate, employeePay, employmentStatusLabels } from "../../core/utils/employee-pay";
import { annualLeaveAllowance, annualLeaveSummary, durationLabel, leaveStatuses, leaveTypes, overtimeAdjustments, overtimeStatuses, requiredWorkMinutes, type DailyWorkTotal } from "../../core/utils/employee-work";
import { createLeaveRequest, subscribeMyEmployee, subscribeMyLeaveRequests } from "../../core/services/repositories/hr.repository";
import {
  respondToOvertime, saveWorkLog, submitOvertime, subscribeDailyWorkTotals, subscribeOvertime, subscribeWorkLogs,
  type OvertimeRequest, type WorkLog
} from "../../core/services/repositories/employee-work.repository";

import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";

export function MyWorkPage() {
  const { user } = useAuth();
  if (!user) return null;
  return <MyWork key={user.uid} uid={user.uid} name={user.displayName} email={user.email} />;
}

function MyWork({ uid, name, email }: { uid: string; name: string; email: string }) {
  const [profiles, setProfiles] = useState<EmployeeRecord[] | null>(null);
  const [leaves, setLeaves] = useState<LeaveRequestRecord[] | null>(null);
  const [logs, setLogs] = useState<WorkLog[]>([]);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [totals, setTotals] = useState<DailyWorkTotal[]>([]);
  const [requests, setRequests] = useState<OvertimeRequest[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [activeForm, setActiveForm] = useState("");
  const [notice, setNotice] = useState("");
  const today = employmentDate();
  const [date, setDate] = useState(today);
  const [year, setYear] = useState(today.slice(0, 4));
  const [section, setSection] = useState<"leave" | "work">("leave");

  useEffect(() => {
    const fail = (key: string, message: string) => () => setErrors((current) => ({ ...current, [key]: message }));
    const unsubscribers = [
      subscribeMyEmployee(uid, setProfiles, fail("profile", "Không tải được hồ sơ nhân sự.")),
      subscribeMyLeaveRequests(uid, setLeaves, fail("leaveRead", "Không tải được đơn nghỉ.")),
      subscribeWorkLogs(uid, setLogs, fail("workRead", "Không tải được giờ làm.")),
      subscribeDailyWorkTotals(uid, setTotals, fail("totals", "Không tải được tổng giờ làm theo ngày.")),
      subscribeOvertime(uid, setRequests, fail("otRead", "Không tải được yêu cầu OT.")),
      subscribeJobs(setJobs, fail("jobs", "Không tải được danh mục job."))
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [uid]);

  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const availableJobs = jobs.filter((job) => job.status === "active");
  const employee = profiles?.length === 1 ? profiles[0] : null;
  const owner = employee ? { userUid: uid, employeeId: employee.id } : null;
  const currentLog = logs.find((log) => log.date === date && log.employeeId === employee?.id);
  const ownOvertime = requests.filter((request) => request.employeeId === employee?.id);
  const adjustments = overtimeAdjustments(ownOvertime, totals);
  const missing = Math.max(0, requiredWorkMinutes - (currentLog?.minutes ?? 0));
  const employeeLeaves = leaves?.filter((leave) => leave.employeeId === employee?.id) ?? [];
  const balance = leaves ? annualLeaveSummary(employeeLeaves, year) : null;
  const years = new Set([String(Number(today.slice(0, 4)) + 1), today.slice(0, 4), String(Number(today.slice(0, 4)) - 1)]);
  for (const leave of employeeLeaves) {
    [leave.startDate, leave.endDate].map((date) => date.slice(0, 4))
      .filter((value) => /^\d{4}$/.test(value)).forEach((value) => years.add(value));
  }
  const visibleLeaves = employeeLeaves.filter((leave) =>
    leave.startDate.slice(0, 10) <= `${year}-12-31` && leave.endDate.slice(0, 10) >= `${year}-01-01`);

  async function submit(
    event: FormEvent<HTMLFormElement>, key: string, message: string | ((result: unknown) => string), action: (data: FormData) => Promise<unknown>, reset = true
  ) {
    event.preventDefault();
    if (activeForm) return;
    const form = event.currentTarget;
    setActiveForm(key);
    setNotice("");
    setErrors((current) => ({ ...current, [key]: "" }));
    try {
      const result = await action(new FormData(form));
      if (reset) form.reset();
      setNotice(typeof message === "function" ? message(result) : message);
    } catch (error) {
      setErrors((current) => ({ ...current, [key]: error instanceof Error ? error.message : "Không thể lưu dữ liệu." }));
    } finally {
      setActiveForm("");
    }
  }

  const formError = (key: string) => errors[key] ? <p className="error-text" role="alert">{errors[key]}</p> : null;
  const sections = { leave: "Nghỉ phép", work: "Giờ làm" } as const;

  return (
    <div className="stack-gap hr-page">
      <section className="panel ms-work-overview">
        <div>
          <h2><UiText id="My Dashboard" /></h2>
          <strong>{employee?.fullName || name}</strong>
          <p className="muted">{email}</p>
        </div>
        {employee && <dl>
          <div><dt><UiText id="Employee ID" /></dt><dd>{employee.employeeCode}</dd></div>
          <div><dt><UiText id="Job title" /></dt><dd>{employee.jobTitle || "—"}</dd></div>
          <div><dt><UiText id="Status" /></dt><dd>{employmentStatusLabels[employeePay(employee, null, null).status]}</dd></div>
        </dl>}
      </section>
      <TaskScoreboard uid={uid} />
      {formError("profile")}
      {!employee && !errors.profile && <p className="panel">{profiles === null ? "Đang tải hồ sơ…" :
        profiles.length > 1 ? "Tài khoản đang gắn với nhiều hồ sơ. Liên hệ Admin để kiểm tra." :
        "Tài khoản chưa liên kết với hồ sơ nhân sự. Admin có thể liên kết bằng email Google bạn dùng để đăng nhập."}</p>}
      {employee && owner && <>
        <nav className="ms-work-tabs" aria-label="Thông tin công việc">
          {(Object.keys(sections) as (keyof typeof sections)[]).map((key) => <button type="button" key={key}
            aria-pressed={section === key} className={section === key ? "primary-btn" : "ghost-btn"}
            onClick={() => { setSection(key); setNotice(""); }}>{sections[key]}</button>)}
        </nav>
        {notice && <p role="status">{notice}</p>}
        {section === "leave" && <div className="ms-work-grid">
          <section className="panel stack-gap">
            <h3><UiText id="Request leave" /></h3>
            <form className="form-grid" onSubmit={(event) => void submit(event, "leave", "Đã gửi đơn xin nghỉ.", (data) => {
              const startDate = String(data.get("startDate"));
              const endDate = String(data.get("endDate"));
              const reason = String(data.get("reason") ?? "").trim();
              if (startDate > endDate || !reason) throw new Error("Kiểm tra khoảng ngày và lý do xin nghỉ.");
              return createLeaveRequest({ ...owner, startDate, endDate, reason, leaveType: data.get("type") as LeaveType });
            })}>
              <label>Loại phép <select name="type">{Object.entries(leaveTypes).map(([value, label]) =>
                <option key={value} value={value}>{label}</option>)}</select></label>
              <div className="ms-work-two"><label>Từ ngày <input type="date" name="startDate" required /></label>
                <label>Đến ngày <input type="date" name="endDate" required /></label></div>
              <label>Lý do <textarea name="reason" rows={3} maxLength={1000} required /></label>
              {formError("leave")}
              <button className="primary-btn" disabled={!!activeForm}><UiText id="Request leave" /></button>
            </form>
          </section>
          <section className="panel stack-gap">
            <div className="ms-work-heading"><h3><UiText id="Remaining annual leave" /></h3>
              <label><UiText id="Year" /> <select value={year} onChange={(event) => setYear(event.target.value)}>
                {[...years].sort().reverse().map((value) => <option key={value}>{value}</option>)}
              </select></label>
            </div>
            <dl className="ms-leave-summary">
              <div><dt>Hạn mức</dt><dd>{annualLeaveAllowance} ngày</dd></div>
              <div><dt>Đã dùng</dt><dd>{balance ? `${balance.used} ngày` : "—"}</dd></div>
              <div><dt>Còn lại</dt><dd>{balance ? `${balance.remaining} ngày` : "—"}</dd></div>
              <div><dt>Chờ duyệt</dt><dd>{balance ? `${balance.pending} ngày` : "—"}</dd></div>
            </dl>
            {balance && balance.excess > 0 && <p className="ms-work-warning">Đã vượt hạn mức {balance.excess} ngày.</p>}
            <p className="muted">Chỉ phép năm đã duyệt trừ vào hạn mức. Ngày trùng chỉ tính một lần. Tính theo ngày lịch, kể cả cuối tuần.</p>
            <h3><UiText id="Leave history" /></h3>
            {formError("leaveRead")}
            {leaves && !visibleLeaves.length && <p className="muted">Chưa có đơn nghỉ trong năm này.</p>}
            <ul className="ms-work-records">{visibleLeaves.map((leave) => <li key={leave.id}>
              <div className="ms-work-heading"><strong>{leaveTypes[leave.leaveType]}</strong><span className="hr-status">{leaveStatuses[leave.status]}</span></div>
              <div>{leave.startDate.slice(0, 10)} → {leave.endDate.slice(0, 10)}</div><p>{leave.reason}</p>
              {leave.rejectionReason && <p className="muted">{leave.rejectionReason}</p>}
            </li>)}</ul>
          </section>
        </div>}
        {section === "work" && <div className="stack-gap">
        <div className="ms-work-grid">
          <section className="panel stack-gap">
            <h3><UiText id="Log daily hours" /></h3>
            <p className="muted">Nhập giờ làm chính và thời gian nghỉ giữa ca. Giờ tăng ca được ghi ở mục bên dưới.</p>
            <label>Ngày làm việc <input type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} required /></label>
            <form key={date} className="form-grid" onSubmit={(event) => void submit(event, "work", "Đã lưu giờ làm.", (data) => {
              if (!date || date > today) throw new Error("Chọn ngày làm hợp lệ.");
              return saveWorkLog(owner, date, String(data.get("start")), String(data.get("end")), Number(data.get("break")));
            }, false)}>
              <div className="ms-work-two"><label>Giờ bắt đầu <input type="time" name="start" defaultValue={currentLog?.startTime} required /></label>
                <label>Giờ kết thúc <input type="time" name="end" defaultValue={currentLog?.endTime} required /></label></div>
              <label>Nghỉ giữa ca (phút) <input type="number" min="0" max="1439" name="break" defaultValue={currentLog?.breakMinutes ?? 0} required /></label>
              {formError("work")}
              <button className="primary-btn" disabled={!!activeForm}>Lưu giờ làm</button>
            </form>
          </section>
          <section className="panel stack-gap">
            <h3><UiText id="Work log" /></h3>
            {formError("workRead")}
            {!logs.length && <p className="muted">Chưa ghi giờ làm.</p>}
            <ul className="ms-work-records">{logs.filter((log) => log.employeeId === employee.id).map((log) =>
              <li key={log.date} className="ms-work-heading"><div><strong>{log.date}</strong><p>{log.startTime} → {log.endTime} · {durationLabel(log.minutes)}</p></div>
                <button type="button" className="ghost-btn" onClick={() => setDate(log.date)}>Mở ngày</button></li>)}</ul>
          </section>
        </div>
        <div className="ms-work-grid">
          <section className="panel stack-gap">
            <h3><UiText id="Submit overtime" /></h3>
            <p>Ngày tăng ca: <strong>{date || "Chưa chọn ngày làm việc"}</strong></p>
            {date && missing > 0 && <p className="ms-work-warning" role="status">
              Giờ làm việc của bạn chưa đủ 8 tiếng, còn thiếu {durationLabel(missing)}. App vẫn ghi nhận OT và trừ phần thiếu một lần theo ngày.
            </p>}
            <form className="form-grid" onSubmit={(event) => void submit(event, "ot",
              (worked) => Number(worked) < requiredWorkMinutes
                ? `Đã ghi nhận OT. Giờ làm việc chưa đủ 8 tiếng. Thiếu ${durationLabel(requiredWorkMinutes - Number(worked))}.`
                : "Đã gửi OT đến Admin và CEO.",
              (data) => {
                if (!date || date > today) throw new Error("Chọn ngày làm hợp lệ.");
                return submitOvertime(owner, String(data.get("jobId") ?? ""), date,
                  String(data.get("start")), String(data.get("end")), String(data.get("reason") ?? ""));
              })}>
              <label>Tên job <select name="jobId" defaultValue="" required>
                <option value="">Chọn job</option>
                {availableJobs.map((job) => <option value={job.id} key={job.id}>{job.name} · {jobDisplayId(job)}</option>)}
              </select></label>
              {formError("jobs")}
              {!availableJobs.length && !errors.jobs && <p className="muted">Chưa có job đang dùng. Liên hệ Admin hoặc Account để tạo job.</p>}
              <div className="ms-work-two"><label>Giờ bắt đầu <input type="time" name="start" required /></label>
                <label>Giờ kết thúc <input type="time" name="end" required /></label></div>
              <label>Lý do và công việc đã làm <textarea name="reason" rows={3} maxLength={1000} required /></label>
              {formError("ot")}
              <button className="primary-btn" disabled={!!activeForm || !availableJobs.length || !date}>Gửi yêu cầu OT</button>
            </form>
          </section>
          <section className="panel stack-gap">
            <h3><UiText id="My overtime requests" /></h3>
            {formError("otRead")}
            {formError("totals")}
            {!ownOvertime.length && <p className="muted">Chưa có yêu cầu OT.</p>}
            <ul className="ms-work-records">{ownOvertime.map((request) => {
              const adjustment = adjustments.get(request.id);
              return <li key={request.id}>
              <div className="ms-work-heading"><strong>{request.date} · {durationLabel(request.minutes)}</strong><span className="hr-status">{overtimeStatuses[request.status]}</span></div>
              <p><strong>Job</strong> · {request.jobId ? `${jobById.get(request.jobId)?.name ?? "Đang tải tên job"} · ${jobDisplayId(jobById.get(request.jobId) ?? request.jobId)}` : "Đơn cũ chưa gắn job"}</p>
              {adjustment && <p className="muted">
                OT được tính {durationLabel(adjustment.eligible)}
                {adjustment.deducted > 0 && ` · Trừ ${durationLabel(adjustment.deducted)} bù giờ làm thiếu`}
              </p>}
              <p>{request.startTime} → {request.endTime} · {request.reason}</p>
              {request.reviewNote && <p><strong>Phản hồi của Admin</strong> · {request.reviewNote}</p>}
              {request.response && <p className="muted">Giải trình gần nhất · {request.response}</p>}
              {request.status === "clarification" && <form className="form-grid" onSubmit={(event) =>
                void submit(event, request.id, "Đã gửi lại để duyệt.", (data) => respondToOvertime(request.id, String(data.get("response") ?? "")))}>
                <label>Nội dung giải trình <textarea name="response" maxLength={1000} required /></label>
                {formError(request.id)}
                <button className="primary-btn" disabled={!!activeForm}>Gửi giải trình</button>
              </form>}
            </li>;
            })}</ul>
          </section>
        </div>
        </div>}
      </>}
    </div>
  );
}





