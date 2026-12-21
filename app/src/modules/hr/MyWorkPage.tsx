import { TaskScoreboard } from "../../core/components/TaskScoreboard";
import { MyCalendarPage } from "./MyCalendarPage";
import { DashboardNotifications } from "./DashboardNotifications";
import { UiText } from "../../core/components/UiText";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import type { EmployeeRecord, LeaveRequestRecord, LeaveType } from "../../core/types/domain";
import { employmentDate, employeePay, employmentStatusLabels } from "../../core/utils/employee-pay";
import { annualLeaveAllowance, annualLeaveSummary, durationLabel, isOvertimeWeekend, leaveStatuses, leaveTypes, overtimeAdjustments, overtimePercentage, overtimeStatuses, requiredWorkMinutes, type DailyWorkTotal } from "../../core/utils/employee-work";
import { createLeaveRequest, subscribeMyEmployee, subscribeMyLeaveRequests } from "../../core/services/repositories/hr.repository";
import {
  editOvertime, respondToOvertime, saveWorkLog, submitOvertime, subscribeDailyWorkTotals, subscribeOvertime, subscribeWorkLogs,
  type OvertimeRequest, type WorkLog
} from "../../core/services/repositories/employee-work.repository";

import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { exactName } from "../jobs/NameSuggestions";

function overtimeJobLabel(job: JobRecord) {
  return `${job.name} · ${jobDisplayId(job)}`;
}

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
  const leaveDialog = useRef<HTMLDialogElement>(null);
  const overtimeDialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState("");
  const today = employmentDate();
  const [date, setDate] = useState(today);
  const [year, setYear] = useState(today.slice(0, 4));
  const [loadOvertime, setLoadOvertime] = useState(false);
  const [editingOvertime, setEditingOvertime] = useState<OvertimeRequest | null>(null);
  const [loadLeave, setLoadLeave] = useState(false);

  useEffect(() => {
    const fail = (key: string, message: string) => () => setErrors((current) => ({ ...current, [key]: message }));
    const unsubscribers = [
      subscribeMyEmployee(uid, setProfiles, fail("profile", "Không tải được hồ sơ nhân sự.")),
      subscribeWorkLogs(uid, setLogs, fail("workRead", "Không tải được giờ làm."))
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [uid]);

  useEffect(() => {
    if (!loadLeave) return;
    return subscribeMyLeaveRequests(uid, setLeaves, () =>
      setErrors((current) => ({ ...current, leaveRead: "Không tải được đơn nghỉ." })));
  }, [uid, loadLeave]);

  useEffect(() => {
    if (!loadOvertime) return;
    const fail = (key: string, message: string) => () => setErrors((current) => ({ ...current, [key]: message }));
    const unsubscribers = [
      subscribeDailyWorkTotals(uid, setTotals, fail("totals", "Không tải được tổng giờ làm theo ngày.")),
      subscribeOvertime(uid, setRequests, fail("otRead", "Không tải được yêu cầu OT.")),
      subscribeJobs(setJobs, fail("jobs", "Không tải được danh mục job."))
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [uid, loadOvertime]);

  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const availableJobs = jobs.filter((job) => job.status === "active");
  const overtimeJobListId = useId();
  const employee = profiles?.length === 1 ? profiles[0] : null;
  const owner = employee ? { userUid: uid, employeeId: employee.id } : null;
  const currentLog = logs.find((log) => log.date === date && log.employeeId === employee?.id);
  const ownOvertime = requests.filter((request) => request.employeeId === employee?.id);
  const adjustments = overtimeAdjustments(ownOvertime, totals);
  const missing = Math.max(0, requiredWorkMinutes - (currentLog?.minutes ?? 0));
  const overtimeDate = editingOvertime?.date ?? date;
  const weekendOvertime = isOvertimeWeekend(overtimeDate);
  const originalJob = editingOvertime?.jobId ? jobById.get(editingOvertime.jobId) : undefined;
  const originalJobLabel = originalJob ? overtimeJobLabel(originalJob) : editingOvertime?.jobId ?? editingOvertime?.jobName ?? "";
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

  return (
    <div className="stack-gap hr-page personal-dashboard">
      <div className="personal-dashboard-summary">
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
      </div>
      <div className="personal-dashboard-body">
      <div className="personal-dashboard-work stack-gap">
      <DashboardNotifications uid={uid} />
      {formError("profile")}
      {!employee && !errors.profile && <p className="panel">{profiles === null ? "Đang tải hồ sơ…" :
        profiles.length > 1 ? "Tài khoản đang gắn với nhiều hồ sơ. Liên hệ Admin để kiểm tra." :
        "Tài khoản chưa liên kết với hồ sơ nhân sự. Admin có thể liên kết bằng email Google bạn dùng để đăng nhập."}</p>}
      {employee && owner && <>
        {notice && <p className="dashboard-feedback" role="status">{notice}</p>}
          <dialog {...{ closedby: "any" }} ref={leaveDialog} className="modal-content hr-create-dialog dashboard-request-dialog"
            aria-labelledby="dashboard-leave-title" onCancel={(event) => { if (activeForm === "leave") event.preventDefault(); }}>
            <h3 id="dashboard-leave-title"><UiText id="Request leave" /></h3>
            <form className="form-grid" onSubmit={(event) => void submit(event, "leave", "Đã gửi đơn xin nghỉ.", async (data) => {
              const startDate = String(data.get("startDate"));
              const endDate = String(data.get("endDate"));
              const reason = String(data.get("reason") ?? "").trim();
              if (startDate > endDate || !reason) throw new Error("Kiểm tra khoảng ngày và lý do xin nghỉ.");
              await createLeaveRequest({ ...owner, startDate, endDate, reason, leaveType: data.get("type") as LeaveType });
              leaveDialog.current?.close();
            })}>
              <label>Loại phép <select name="type">{Object.entries(leaveTypes).map(([value, label]) =>
                <option key={value} value={value}>{label}</option>)}</select></label>
              <div className="ms-work-two"><label>Từ ngày <input type="date" name="startDate" required /></label>
                <label>Đến ngày <input type="date" name="endDate" required /></label></div>
              <label>Lý do <textarea name="reason" rows={3} maxLength={1000} required /></label>
              {formError("leave")}
              <div className="hr-create-actions">
                <button type="button" className="ghost-btn" disabled={activeForm === "leave"} onClick={() => leaveDialog.current?.close()}><UiText id="Cancel" /></button>
                <button className="primary-btn" disabled={!!activeForm}><UiText id="Request leave" /></button>
              </div>
            </form>
            <div className="dashboard-request-details stack-gap">
            <div className="ms-work-heading"><strong><UiText id="Remaining annual leave" /></strong>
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
            <details className="dashboard-history">
            <summary><UiText id="Leave history" /> ({visibleLeaves.length})</summary>
            {formError("leaveRead")}
            {leaves && !visibleLeaves.length && <p className="muted">Chưa có đơn nghỉ trong năm này.</p>}
            <ul className="ms-work-records">{visibleLeaves.map((leave) => <li key={leave.id}>
              <div className="ms-work-heading"><strong>{leaveTypes[leave.leaveType]}</strong><span className="hr-status">{leaveStatuses[leave.status]}</span></div>
              <div>{leave.startDate.slice(0, 10)} → {leave.endDate.slice(0, 10)}</div><p>{leave.reason}</p>
              {leave.rejectionReason && <p className="muted">{leave.rejectionReason}</p>}
            </li>)}</ul>
            </details>
            </div>
          </dialog>
          <section className="panel stack-gap">
            <h3><UiText id="Log daily hours" /></h3>
            <label className="dashboard-work-date">Ngày làm việc <input type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} required /></label>
            <form key={date} className="form-grid" onSubmit={(event) => void submit(event, "work", "Đã lưu giờ làm.", (data) => {
              if (!date || date > today) throw new Error("Chọn ngày làm hợp lệ.");
              return saveWorkLog(owner, date, String(data.get("start")), String(data.get("end")), Number(data.get("break")));
            }, false)}>
              <div className="ms-work-two"><label>Giờ bắt đầu <input type="time" name="start" defaultValue={currentLog?.startTime} required /></label>
                <label>Giờ kết thúc <input type="time" name="end" defaultValue={currentLog?.endTime} required /></label></div>
              <label>Nghỉ giữa ca (phút) <input type="number" min="0" max="1439" name="break" defaultValue={currentLog?.breakMinutes ?? 0} required /></label>
              {formError("work")}
              <div className="ms-work-heading">
                <div className="inline-actions">
                  <button className="primary-btn" disabled={!!activeForm}>Lưu giờ làm</button>
                  <button type="button" className="ghost-btn" aria-haspopup="dialog" onClick={() => {
                    setNotice("");
                    setLoadOvertime(true);
                    overtimeDialog.current?.showModal();
                  }}><UiText id="Submit overtime" /></button>
                </div>
                <button type="button" className="primary-btn" aria-haspopup="dialog" onClick={() => {
                  setLoadLeave(true);
                  leaveDialog.current?.showModal();
                }}>
                  <UiText id="Request leave" />
                </button>
              </div>
            </form>
          </section>
        <dialog {...{ closedby: "any" }} ref={overtimeDialog} className="modal-content hr-create-dialog dashboard-request-dialog"
          aria-labelledby="dashboard-overtime-title" onClose={() => setEditingOvertime(null)}
          onCancel={(event) => { if (activeForm) event.preventDefault(); }}>
          <header className="modal-topbar">
            <h3 id="dashboard-overtime-title">{editingOvertime ? "Sửa yêu cầu OT" : <UiText id="Submit overtime" />}</h3>
            <button type="button" className="modal-close-btn" aria-label="Đóng bảng gửi OT"
              disabled={!!activeForm} onClick={() => overtimeDialog.current?.close()}>×</button>
          </header>
          <section className="stack-gap">
            {notice && <p className="dashboard-feedback" role="status">{notice}</p>}
            <p>Ngày tăng ca: <strong>{overtimeDate || "Chưa chọn ngày làm việc"}</strong></p>
            {weekendOvertime && <p className="muted">OT cuối tuần · Hệ số {overtimePercentage(overtimeDate)}% · Không trừ 8 giờ làm.</p>}
            {editingOvertime?.status === "approved" && <p className="muted">Phiếu đã duyệt sẽ được gửi lại để duyệt sau khi sửa.</p>}
            {!editingOvertime && !weekendOvertime && date && missing > 0 && <p className="ms-work-warning" role="status">
              Thiếu {durationLabel(missing)} giờ làm. Phần thiếu được trừ vào OT.
            </p>}
            <form key={editingOvertime?.id ?? "new"} className="form-grid" onSubmit={(event) => void submit(event, "ot",
              (result) => editingOvertime
                ? (result ? "Đã cập nhật phiếu và gửi lại để duyệt." : "Phiếu chưa có thay đổi.")
                : !weekendOvertime && Number(result) < requiredWorkMinutes
                ? `Đã ghi nhận OT. Giờ làm việc chưa đủ 8 tiếng. Thiếu ${durationLabel(requiredWorkMinutes - Number(result))}.`
                : "Đã gửi OT đến Admin và CEO.",
              (data) => {
                if (!overtimeDate || overtimeDate > today) throw new Error("Chọn ngày làm hợp lệ.");
                const enteredJob = String(data.get("job") ?? "").trim();
                const name = exactName(enteredJob);
                const matches = availableJobs.filter((job) =>
                  [overtimeJobLabel(job), job.name, jobDisplayId(job)].some((entry) => exactName(entry) === name));
                const sameJob = editingOvertime?.jobId && enteredJob === originalJobLabel;
                if (!sameJob && matches.length > 1) throw new Error("Có nhiều job trùng tên. Hãy chọn gợi ý có đúng mã job.");
                const jobId = sameJob ? editingOvertime.jobId : matches[0]?.id;
                const job = jobId ? { jobId } : { jobName: enteredJob };
                const start = String(data.get("start"));
                const end = String(data.get("end"));
                const reason = String(data.get("reason") ?? "");
                if (!editingOvertime) return submitOvertime(owner, job, overtimeDate, start, end, reason);
                return editOvertime(editingOvertime, job, start, end, reason).then((changed) => {
                  if (changed) setEditingOvertime(null);
                  return changed;
                });
              }, !editingOvertime)}>
              <label>Tên job <input name="job" list={overtimeJobListId} placeholder="Gõ tên hoặc mã job"
                defaultValue={originalJobLabel} autoComplete="off" required /></label>
              <datalist id={overtimeJobListId}>
                {availableJobs.map((job) => <option key={job.id} value={overtimeJobLabel(job)} />)}
              </datalist>
              {formError("jobs")}
              <div className="ms-work-two"><label>Giờ bắt đầu <input type="time" name="start" defaultValue={editingOvertime?.startTime} required /></label>
                <label>Giờ kết thúc <input type="time" name="end" defaultValue={editingOvertime?.endTime} required /></label></div>
              <label>Lý do và công việc đã làm <textarea name="reason" rows={3} maxLength={1000} defaultValue={editingOvertime?.reason} required /></label>
              {formError("ot")}
              <div className="hr-create-actions">
                <button type="button" className="ghost-btn" disabled={!!activeForm} onClick={() => {
                  if (editingOvertime) {
                    setEditingOvertime(null);
                    setErrors((current) => ({ ...current, ot: "" }));
                  } else overtimeDialog.current?.close();
                }}>
                  <UiText id="Cancel" />
                </button>
                <button className="primary-btn" disabled={!!activeForm || !overtimeDate}>{editingOvertime ? "Lưu và gửi lại" : "Gửi yêu cầu OT"}</button>
              </div>
            </form>
          </section>
          <div className="dashboard-request-details stack-gap">
          <section className="stack-gap">
            <h3><UiText id="My overtime requests" /></h3>
            {formError("otRead")}
            {formError("totals")}
            {!ownOvertime.length && <p className="muted">Chưa có yêu cầu OT.</p>}
            <ul className="ms-work-records">{ownOvertime.map((request) => {
              const adjustment = adjustments.get(request.id);
              return <li key={request.id}>
              <div className="ms-work-heading"><strong>{request.date} · {durationLabel(request.minutes)}</strong><span className="hr-status">{overtimeStatuses[request.status]}</span></div>
              <p><strong>Job</strong> · {request.jobId ? `${jobById.get(request.jobId)?.name ?? "Đang tải tên job"} · ${jobDisplayId(jobById.get(request.jobId) ?? request.jobId)}` : request.jobName || "Đơn cũ chưa gắn job"}</p>
              {adjustment && <p className="muted">
                OT được tính {durationLabel(adjustment.eligible)}
                {adjustment.deducted > 0 && ` · Trừ ${durationLabel(adjustment.deducted)} bù giờ làm thiếu`}
              </p>}
              <p>{request.startTime} → {request.endTime} · {request.reason}</p>
              {request.reviewNote && <p><strong>Phản hồi của Admin</strong> · {request.reviewNote}</p>}
              {request.response && <p className="muted">Giải trình gần nhất · {request.response}</p>}
              <button type="button" className="ghost-btn" disabled={!!activeForm} onClick={() => {
                setEditingOvertime(request);
                setNotice("");
                setErrors((current) => ({ ...current, ot: "" }));
              }}><UiText id="Edit" /></button>
              {request.status === "clarification" && <form className="form-grid" onSubmit={(event) =>
                void submit(event, request.id, "Đã gửi lại để duyệt.", (data) => respondToOvertime(request.id, String(data.get("response") ?? "")))}>
                <label>Nội dung giải trình <textarea name="response" maxLength={1000} required /></label>
                {formError(request.id)}
                <button className="primary-btn" disabled={!!activeForm}>Gửi giải trình</button>
              </form>}
            </li>;
            })}</ul>
          </section>
          <section className="stack-gap">
            <h3><UiText id="Work log" /></h3>
            {formError("workRead")}
            {!logs.length && <p className="muted">Chưa ghi giờ làm.</p>}
            <ul className="ms-work-records">{logs.filter((log) => log.employeeId === employee.id).map((log) =>
              <li key={log.date} className="ms-work-heading"><div><strong>{log.date}</strong><p>{log.startTime} → {log.endTime} · {durationLabel(log.minutes)}</p></div>
                <button type="button" className="ghost-btn" onClick={() => setDate(log.date)}>Mở ngày</button></li>)}</ul>
          </section>
          </div>
        </dialog>
      </>}
      </div>
      <MyCalendarPage />
      </div>
    </div>
  );
}





