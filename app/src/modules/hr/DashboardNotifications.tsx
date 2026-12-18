import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { Link } from "react-router-dom";
import { db } from "../../firebase/config";
import { useAuth } from "../../core/hooks/useAuth";
import { isCeo } from "../../core/types/auth";
import type { EmployeeRecord, NotificationRecord, TaskRecord } from "../../core/types/domain";
import { markNotificationRead, subscribeNotifications } from "../../core/services/repositories/notifications.repository";
import { subscribeTasksDueOn } from "../../core/services/repositories/tasks.repository";
import { subscribePendingAccess } from "../../core/services/repositories/access.repository";
import { subscribeEmployees } from "../../core/services/repositories/hr.repository";
import { employeePay, employmentDate } from "../../core/utils/employee-pay";
import { CeoBirthdayReminders } from "../../core/components/CeoBirthdayReminders";

export function DashboardNotifications({ uid }: { uid: string }) {
  const { user } = useAuth();
  const [inbox, setInbox] = useState<NotificationRecord[]>([]);
  const [due, setDue] = useState<TaskRecord[]>([]);
  const [failed, setFailed] = useState(false);
  const [today, setToday] = useState(employmentDate);

  useEffect(() => {
    const timer = window.setInterval(() => setToday(employmentDate()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => subscribeNotifications(uid, setInbox, () => setFailed(true)), [uid]);
  useEffect(() => subscribeTasksDueOn(uid, today, setDue, () => setFailed(true)), [uid, today]);

  const actionable = due.filter((task) => task.status !== "done" && task.status !== "canceled");
  return <section className="panel stack-gap dashboard-notifications">
    <h3>Thông báo</h3>
    {failed && <p className="error-text" role="alert">Một số thông báo chưa tải được.</p>}
    <ul className="ms-work-records dashboard-notification-list">
      {actionable.map((task) => <li key={task.id}>
        <Link to={`/my-tasks?task=${encodeURIComponent(task.id)}`}><strong>Đến hạn hôm nay</strong> · {task.title || "Task"}</Link>
      </li>)}
      {inbox.map((item) => <li key={item.id} data-unread={!item.isRead}>
        <div className="ms-work-heading">
          <strong>{item.type === "mention" ? "Bạn được nhắc đến" : item.type === "task" ? "Bạn được giao task" : item.title}</strong>
          {!item.isRead && <button type="button" className="ghost-btn" onClick={() => void markNotificationRead(item.id).catch(() => setFailed(true))}>
            Đánh dấu đã đọc
          </button>}
        </div>
        {item.entityType === "task"
          ? <Link to={`/todos?task=${encodeURIComponent(item.entityId)}`}>{item.message}</Link>
          : <p>{item.message}</p>}
      </li>)}
    </ul>
    {!failed && !inbox.length && !actionable.length && <p className="muted">Chưa có thông báo cá nhân.</p>}
    {isCeo(user) && <CeoNotices uid={uid} today={today} />}
  </section>;
}

function CeoNotices({ uid, today }: { uid: string; today: string }) {
  const [access, setAccess] = useState(0);
  const [leave, setLeave] = useState(0);
  const [overtime, setOvertime] = useState(0);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const fail = () => setFailed(true);
    const pending = (path: string, setCount: (count: number) => void) =>
      onSnapshot(query(collection(db, path), where("status", "==", "pending")), (snapshot) => setCount(snapshot.size), fail);
    const stops = [
      subscribePendingAccess(setAccess, fail),
      pending("leaveRequests", setLeave),
      pending("overtimeRequests", setOvertime),
      subscribeEmployees(uid, "admin", setEmployees, fail),
    ];
    return () => stops.forEach((stop) => stop());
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
      <Link className="ghost-btn" to="/hr/leave">Đơn nghỉ chờ duyệt · {leave}</Link>
      <Link className="ghost-btn" to="/hr/overtime">OT chờ duyệt · {overtime}</Link>
    </div>
    {probation.length > 0 && <ul className="ms-work-records">
      {probation.map((person) => <li key={person.id}><Link to="/hr">{person.name} · Lên chính thức {person.date}</Link></li>)}
    </ul>}
    <CeoBirthdayReminders uid={uid} embedded sharedEmployees={employees} />
  </div>;
}
