import { TaskScoreboard } from "../../core/components/TaskScoreboard";
import { UiText } from "../../core/components/UiText";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import { subscribeAnnouncements } from "../../core/services/repositories/announcements.repository";
import { subscribeTasksForUser } from "../../core/services/repositories/tasks.repository";
import type { AnnouncementRecord, TaskRecord } from "../../core/types/domain";

function toDateOnly(value: string | null): Date | null {
  if (!value) {
    return null;
  }

  const dateOnly = value.slice(0, 10);
  const parsed = new Date(`${dateOnly}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getTaskDueEnd(task: TaskRecord): Date | null {
  return toDateOnly(task.dueEndDate ?? task.dueDate ?? task.dueStartDate);
}

export function MainboardPage() {
  const { user } = useAuth();
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loadingAnnouncements, setLoadingAnnouncements] = useState(true);
  const [loadingTasks, setLoadingTasks] = useState(true);

  useEffect(() => {
    const unsubscribe = subscribeAnnouncements(
      (records) => {
        setAnnouncements(records);
        setLoadingAnnouncements(false);
      },
      (err) => {
        console.error("Failed to load announcements:", err);
        setLoadingAnnouncements(false);
      }
    );

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!user) {
      return;
    }

    const unsubscribe = subscribeTasksForUser(
      user.uid,
      user.role,
      (records) => {
        setTasks(records);
        setLoadingTasks(false);
      },
      (err) => {
        console.error("Failed to load tasks for mainboard:", err);
        setLoadingTasks(false);
      }
    );

    return unsubscribe;
  }, [user]);

  const importantStats = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const assignedToMe = tasks.filter((task) => task.assigneeUid === user?.uid).length;
    const dueToday = tasks.filter((task) => {
      const dueDate = getTaskDueEnd(task);
      return dueDate ? dueDate.getTime() === startOfToday.getTime() : false;
    }).length;
    const overdue = tasks.filter((task) => {
      const dueDate = getTaskDueEnd(task);
      return dueDate ? dueDate.getTime() < startOfToday.getTime() : false;
    }).length;

    return {
      totalTasks: tasks.length,
      assignedToMe,
      dueToday,
      overdue,
      totalAnnouncements: announcements.length
    };
  }, [announcements.length, tasks, user?.uid]);

  return (
    <div className="stack-gap">
      <div className="panel">
        <h2><UiText id="Mighty-Mainboard" /></h2>
        <p>Important info and latest team updates.</p>
      </div>

      <div className="panel">
        <h3>Important Info</h3>
        {loadingTasks ? (
          <p>Loading task insights...</p>
        ) : (
          <div className="mainboard-info-row">
            <article className="list-item">
              <h4>Total tasks</h4>
              <p>{importantStats.totalTasks}</p>
            </article>
            <article className="list-item">
              <h4>Assigned to you</h4>
              <p>{importantStats.assignedToMe}</p>
            </article>
            <article className="list-item">
              <h4>Due today</h4>
              <p>{importantStats.dueToday}</p>
            </article>
            <article className="list-item">
              <h4><UiText id="Overdue" /></h4>
              <p>{importantStats.overdue}</p>
            </article>
            <article className="list-item">
              <h4>Announcements</h4>
              <p>{importantStats.totalAnnouncements}</p>
            </article>
          </div>
        )}
      </div>

      <TaskScoreboard />
      <div className="panel">
        <h3>Latest Announcements</h3>
        {loadingAnnouncements ? <p>Loading announcements...</p> : null}
        {!loadingAnnouncements && announcements.length === 0 ? <p>No announcements yet.</p> : null}
        <div className="list-grid">
          {announcements.slice(0, 8).map((announcement) => (
            <article key={announcement.id} className="list-item">
              <h4>{announcement.title}</h4>
              <p>{announcement.body}</p>
              <p className="muted">Published by {announcement.publishedBy}</p>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
