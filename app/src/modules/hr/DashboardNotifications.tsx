import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { Link } from "react-router-dom";
import { db } from "../../firebase/config";
import { useAuth } from "../../core/hooks/useAuth";
import { canReviewOvertime, isCeo } from "../../core/types/auth";
import type { EmployeeRecord, NotificationRecord, TaskRecord } from "../../core/types/domain";
import { markNotificationRead, subscribeNotifications } from "../../core/services/repositories/notifications.repository";
import { subscribeTasksDueOn } from "../../core/services/repositories/tasks.repository";
import { subscribePendingAccess } from "../../core/services/repositories/access.repository";
import { subscribeEmployees } from "../../core/services/repositories/hr.repository";
import { employeePay, employmentDate } from "../../core/utils/employee-pay";
import { CeoBirthdayReminders } from "../../core/components/CeoBirthdayReminders";

function loadDueReadState(key: string): { date: string; ids: string[] } {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof stored?.date === "string" && Array.isArray(stored.ids)) {
      return { date: stored.date, ids: stored.ids.filter((id: unknown) => typeof id === "string") };
    }
  } catch {
    // The reminder can still be marked read for this session.
  }
  return { date: "", ids: [] };
}

function ReadStatus({ read }: { read: boolean }) {
  return <span className="notification-read-status" data-read={read}>{read ? "Đã đọc" : "Chưa đọc"}</span>;
}

export function DashboardNotifications({ uid }: { uid: string }) {
  const { user } = useAuth();
  const [inbox, setInbox] = useState<NotificationRecord[]>([]);
  const [due, setDue] = useState<TaskRecord[]>([]);
  const [failed, setFailed] = useState(false);
  const [today, setToday] = useState(employmentDate);
  const dueReadKey = `mighty-stone:due-notifications:read:${uid}`;
  const [dueRead, setDueRead] = useState(() => loadDueReadState(dueReadKey));
  const [readError, setReadError] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setToday(employmentDate()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => subscribeNotifications(uid, setInbox, () => setFailed(true)), [uid]);
  useEffect(() => subscribeTasksDueOn(uid, today, setDue, () => setFailed(true)), [uid, today]);

  const actionable = due.filter((task) => task.status !== "done" && task.status !== "canceled");
  const readDueIds = new Set(dueRead.date === today ? dueRead.ids : []);
  const unreadCount = actionable.filter((task) => !readDueIds.has(task.id)).length +
    inbox.filter((item) => !item.isRead).length;

  function readDueTask(id: string) {
    if (readDueIds.has(id)) return;
    const next = { date: today, ids: [...readDueIds, id] };
    setDueRead(next);
    try {
      localStorage.setItem(dueReadKey, JSON.stringify(next));
    } catch {
      // Keep the in-memory read state if browser storage is unavailable.
    }
  }

  function readInboxItem(item: NotificationRecord) {
    if (item.isRead) return;
    setReadError(false);
    void markNotificationRead(item.id).catch(() => setReadError(true));
  }

  return <section className="panel stack-gap dashboard-notifications">
    <h3 className="dashboard-notification-heading">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 6-3 7-3 9h18c0-2-3-3-3-9M10 21h4" />
      </svg>
      Thông báo
      {unreadCount > 0 && <span className="notification-unread-count" aria-label={`${unreadCount} thông báo chưa đọc`}>
        {unreadCount}
      </span>}
    </h3>
    {failed && <p className="error-text" role="alert">Một số thông báo chưa tải được.</p>}
    {readError && <p className="error-text" role="alert">Chưa đánh dấu được thông báo. Hãy thử lại.</p>}
    <ul className="ms-work-records dashboard-notification-list">
      {actionable.map((task) => {
        const read = readDueIds.has(task.id);
        return <li key={`due-${task.id}`} data-unread={!read}>
          <div className="ms-work-heading">
            <Link to={`/my-tasks?task=${encodeURIComponent(task.id)}`} onClick={() => readDueTask(task.id)}>
              <strong>Đến hạn hôm nay</strong> · {task.title || "Task"}
            </Link>
            <span className="notification-read-controls">
              <ReadStatus read={read} />
              {!read && <button type="button" className="ghost-btn" onClick={() => readDueTask(task.id)}>
                Đánh dấu đã đọc
              </button>}
            </span>
          </div>
        </li>;
      })}
      {inbox.map((item) => <li key={item.id} data-unread={!item.isRead}>
        <div className="ms-work-heading">
          <strong>{item.type === "mention" ? "Bạn được nhắc đến" : item.type === "task" ? "Bạn được giao task" : item.title}</strong>
          <span className="notification-read-controls">
            <ReadStatus read={item.isRead} />
            {!item.isRead && <button type="button" className="ghost-btn" onClick={() => readInboxItem(item)}>
              Đánh dấu đã đọc
            </button>}
          </span>
        </div>
        {item.entityType === "task"
          ? <Link to={`/todos?task=${encodeURIComponent(item.entityId)}`} onClick={() => readInboxItem(item)}>{item.message}</Link>
          : <p>{item.message}</p>}
      </li>)}
    </ul>
    {!failed && !inbox.length && !actionable.length && <p className="muted">Chưa có thông báo cá nhân.</p>}
    {canReviewOvertime(user) && <ReviewNotices />}
    {isCeo(user) && <CeoNotices uid={uid} today={today} />}
  </section>;
}

function ReviewNotices() {
  const [leave, setLeave] = useState(0);
  const [overtime, setOvertime] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const fail = () => setFailed(true);
    const pending = (path: string, setCount: (count: number) => void) =>
      onSnapshot(query(collection(db, path), where("status", "==", "pending")), (snapshot) => setCount(snapshot.size), fail);
    const stops = [
      pending("leaveRequests", setLeave),
      pending("overtimeRequests", setOvertime),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);

  return <div className="stack-gap dashboard-ceo-notices">
    <h4>Yêu cầu chờ duyệt</h4>
    {failed && <p className="error-text" role="alert">Một số mục cần duyệt chưa tải được.</p>}
    <div className="inline-actions">
      <Link className="ghost-btn" to="/hr/leave">Đơn nghỉ chờ duyệt · {leave}</Link>
      <Link className="ghost-btn" to="/hr/overtime">OT chờ duyệt · {overtime}</Link>
    </div>
  </div>;
}

function CeoNotices({ uid, today }: { uid: string; today: string }) {
  const [access, setAccess] = useState(0);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const fail = () => setFailed(true);
    const stopAccess = subscribePendingAccess(setAccess, fail);
    const stopEmployees = subscribeEmployees(uid, "admin", setEmployees, fail);
    return () => { stopAccess(); stopEmployees(); };
  }, [uid]);

  const nextWeek = employmentDate(new Date(Date.parse(today + "T12:00:00+07:00") + 7 * 86_400_000));
  const probation = employees.flatMap((employee) => {
    const pay = employeePay(employee, null, null, today);
    return pay.probationEnds && pay.probationEnds >= today && pay.probationEnds <= nextWeek
      ? [{ id: employee.id, name: employee.fullName, date: pay.probationEnds }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));

  return <div className="stack-gap dashboard-ceo-notices">
    <h4>CEO</h4>
    {failed && <p className="error-text">Một số mục cần duyệt chưa tải được.</p>}
    <div className="inline-actions">
      <Link className="ghost-btn" to="/my-work/access">Đăng nhập chờ duyệt · {access}</Link>
    </div>
    {probation.length > 0 && <ul className="ms-work-records">
      {probation.map((person) => <li key={person.id}><Link to="/hr">{person.name} · Lên chính thức {person.date}</Link></li>)}
    </ul>}
    <CeoBirthdayReminders uid={uid} embedded sharedEmployees={employees} />
  </div>;
}
