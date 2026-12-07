import { useEffect, useMemo, useRef, useState, type FormEvent, useCallback } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { useAuth } from "../../core/hooks/useAuth";
import { RichTextEditor } from "../../core/components/RichTextEditor";
import type { TaskCommentRecord, TaskPriority, TaskRecord, TaskStatus } from "../../core/types/domain";
import { db } from "../../firebase/config";
import {
  createTask,
  deleteTask,
  subscribeTasksForUser,
  updateTaskStatus,
  updateTaskSchedule,
  updateTaskDetails
} from "../../core/services/repositories/tasks.repository";
import {
  addTaskComment,
  subscribeTaskComments
} from "../../core/services/repositories/task-comments.repository";
import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { createNotification } from "../../core/services/repositories/notifications.repository";

const statuses: TaskStatus[] = ["todo", "in_progress", "review", "done", "blocked"];
const priorities: TaskPriority[] = ["low", "medium", "high", "critical"];
type DueDayFilter = "all" | "today" | "overdue" | "next_7_days" | "no_due_date";
type TaskViewMode = "list" | "kanban" | "timeline";

const statusLabels: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  review: "Review",
  done: "Done",
  blocked: "Late"
};

interface UserAvatarProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
}

type TimelineLaneKey = TaskStatus;

interface TimelineEventBar {
  task: TaskRecord;
  startIndex: number;
  span: number;
  rowIndex: number;
}

type TimelineResizeEdge = "start" | "end";

interface TimelineResizeState {
  taskId: string;
  edge: TimelineResizeEdge;
  pointerStartX: number;
  originalStart: string | null;
  originalEnd: string | null;
}

interface TimelineMoveState {
  taskId: string;
  pointerStartX: number;
  originalStart: string | null;
  originalEnd: string | null;
  originalStatus: TaskStatus;
}

interface DateRangeInput {
  start: string | null;
  end: string | null;
}

interface DateRangeEditorProps {
  label?: string;
  startValue: string | null;
  endValue: string | null;
  startTimeValue: string | null;
  endTimeValue: string | null;
  onStartChange: (value: string | null) => void;
  onEndChange: (value: string | null) => void;
  onStartTimeChange: (value: string | null) => void;
  onEndTimeChange: (value: string | null) => void;
}
type DateDueTone = "normal" | "near" | "overdue";

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const TIMELINE_DAY_WIDTH = 74;
const TIMELINE_HEADER_HEIGHT = 58;
const TIMELINE_ROW_HEIGHT = 72;

function startOfDayLocal(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function addDays(value: Date, amount: number): Date {
  const next = new Date(value);
  next.setDate(next.getDate() + amount);
  return startOfDayLocal(next);
}

function parseDateOnly(value: string | null): Date | null {
  if (!value) {
    return null;
  }

  const parts = value.slice(0, 10).split("-").map((item) => Number.parseInt(item, 10));
  if (parts.length !== 3 || parts.some((item) => Number.isNaN(item))) {
    return null;
  }

  const [year, month, day] = parts;
  const parsed = new Date(year, month - 1, day);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
    return null;
  }

  return parsed;
}

function getTaskSchedule(task: TaskRecord): { start: Date | null; end: Date | null } {
  const start = parseDateOnly(task.dueStartDate) ?? parseDateOnly(task.dueDate) ?? parseDateOnly(task.dueEndDate);
  const end = parseDateOnly(task.dueEndDate) ?? parseDateOnly(task.dueDate) ?? parseDateOnly(task.dueStartDate);

  if (!start && !end) {
    return { start: null, end: null };
  }

  if (!start) {
    return { start: end, end };
  }

  if (!end) {
    return { start, end: start };
  }

  return { start, end };
}

function formatDueSummary(endValue: string | null, endTimeValue: string | null): string {
  if (!endValue) {
    return "No due date";
  }

  const date = parseDateOnly(endValue);
  if (!date) {
    return endValue;
  }

  const dayLabel = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  });

  const timeLabel = endTimeValue ? endTimeValue.slice(0, 5) : "--:--";
  return `${dayLabel} · ${timeLabel}`;
}

function getDueTone(endValue: string | null, endTimeValue: string | null): DateDueTone {
  const parsedDate = parseDateOnly(endValue);
  if (!parsedDate) {
    return "normal";
  }

  const [hours, minutes] = (endTimeValue ?? "").split(":").map((item) => Number.parseInt(item, 10));
  const dueAt = new Date(parsedDate);
  if (!Number.isNaN(hours) && !Number.isNaN(minutes)) {
    dueAt.setHours(hours, minutes, 0, 0);
  } else {
    dueAt.setHours(23, 59, 59, 999);
  }

  const now = new Date();
  const diffMs = dueAt.getTime() - now.getTime();

  if (diffMs < 0) {
    return "overdue";
  }

  if (diffMs <= 48 * 60 * 60 * 1000) {
    return "near";
  }

  return "normal";
}

function DateRangeEditor({
  label = "Dates",
  startValue,
  endValue,
  startTimeValue,
  endTimeValue,
  onStartChange,
  onEndChange,
  onStartTimeChange,
  onEndTimeChange
}: DateRangeEditorProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!isExpanded) {
        return;
      }

      if (!containerRef.current?.contains(event.target as Node)) {
        setIsExpanded(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [isExpanded]);

  const dueTone = getDueTone(endValue, endTimeValue);
  const summary = formatDueSummary(endValue, endTimeValue);

  return (
    <div className="date-range-editor" role="group" aria-label={label} ref={containerRef}>
      <div className="date-range-editor-head">
        <span>{label}</span>
        <button
          type="button"
          className="date-range-clear"
          onClick={() => {
            onStartChange(null);
            onEndChange(null);
            onStartTimeChange(null);
            onEndTimeChange(null);
          }}
        >
          Clear
        </button>
      </div>
      <button
        type="button"
        className={`date-range-summary ${dueTone !== "normal" ? `date-range-summary-${dueTone}` : ""}`}
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
      >
        <span className="date-range-summary-label">End Day</span>
        <span className="date-range-summary-value">{summary}</span>
        <span className="date-range-summary-hint" aria-hidden="true">
          {isExpanded ? "Hide details" : "Show details"}
        </span>
      </button>
      {isExpanded ? (
        <div className="date-range-editor-grid">
          <label>
            Due Start
            <input
              type="date"
              value={startValue ? startValue.slice(0, 10) : ""}
              onChange={(event) => onStartChange(event.target.value || null)}
              aria-label="Due start day"
            />
          </label>
          <label>
            Due End
            <input
              type="date"
              value={endValue ? endValue.slice(0, 10) : ""}
              onChange={(event) => onEndChange(event.target.value || null)}
              aria-label="Due end day"
            />
          </label>
          <label>
            Due Hour
            <input
              type="time"
              value={endTimeValue ?? ""}
              onChange={(event) => onEndTimeChange(event.target.value || null)}
              aria-label="Due end hour"
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}

function formatDateInput(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeDateRange(start: string | null, end: string | null): DateRangeInput {
  const startDate = parseDateOnly(start);
  const endDate = parseDateOnly(end);

  if (!startDate && !endDate) {
    return { start: null, end: null };
  }

  if (!startDate && endDate) {
    const normalized = formatDateInput(endDate);
    return { start: normalized, end: normalized };
  }

  if (startDate && !endDate) {
    const normalized = formatDateInput(startDate);
    return { start: normalized, end: normalized };
  }

  if (!startDate || !endDate) {
    return { start: null, end: null };
  }

  const normalizedStart = startDate.getTime() <= endDate.getTime() ? startDate : endDate;
  const normalizedEnd = startDate.getTime() <= endDate.getTime() ? endDate : startDate;

  return {
    start: formatDateInput(normalizedStart),
    end: formatDateInput(normalizedEnd)
  };
}

function getTaskDueTone(task: TaskRecord): "today" | "next" | "overdue" | "none" {
  const schedule = getTaskSchedule(task);
  const dueDate = schedule.end ?? schedule.start;

  if (!dueDate) {
    return "none";
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (dueDate.getTime() === startOfToday.getTime()) {
    return "today";
  }

  if (dueDate.getTime() < startOfToday.getTime()) {
    return "overdue";
  }

  return "next";
}

function startOfWeekMonday(value: Date): Date {
  const current = startOfDayLocal(value);
  const day = current.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(current, diff);
}

function dayDiff(from: Date, to: Date): number {
  return Math.round((startOfDayLocal(to).getTime() - startOfDayLocal(from).getTime()) / DAY_IN_MS);
}

function isSameDay(left: Date, right: Date): boolean {
  return startOfDayLocal(left).getTime() === startOfDayLocal(right).getTime();
}



function TaskJobSelect({ jobs, value, onChange }: {
  jobs: JobRecord[];
  value: string;
  onChange: (value: string) => void;
}) {
  const available = jobs.filter((job) => job.status === "active" || job.id === value);
  return <label>Job
    <select value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">Dùng tên task riêng</option>
      {value && !available.some((job) => job.id === value) && <option value={value}>{jobDisplayId(value)}</option>}
      {available.map((job) => <option value={job.id} key={job.id}>
        {job.name} · {jobDisplayId(job)}{job.status === "archived" ? " · Đã lưu trữ" : ""}
      </option>)}
    </select>
  </label>;
}

interface TodosPageProps {
  scope?: "all" | "mine";
}

export function TodosPage({ scope = "all" }: TodosPageProps) {
  const { user } = useAuth();
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [createJobId, setCreateJobId] = useState("");
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [jobsError, setJobsError] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeUidsInput, setAssigneeUidsInput] = useState<string[]>([]);
  const [createAssigneeQuery, setCreateAssigneeQuery] = useState("");
  const [isCreateAssigneePickerOpen, setIsCreateAssigneePickerOpen] = useState(false);
  const [status, setStatus] = useState<TaskStatus>("todo");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueStartDateInput, setDueStartDateInput] = useState("");
  const [dueEndDateInput, setDueEndDateInput] = useState("");
  const [dueStartTimeInput, setDueStartTimeInput] = useState("");
  const [dueEndTimeInput, setDueEndTimeInput] = useState("");

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TaskStatus>("all");
  const [priorityFilter, setPriorityFilter] = useState<"all" | TaskPriority>("all");
  const [dueDayFilter, setDueDayFilter] = useState<DueDayFilter>("all");
  const [taskViewMode, setTaskViewMode] = useState<TaskViewMode>("list");
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const [timelineAnchorDate, setTimelineAnchorDate] = useState<Date>(() => startOfDayLocal(new Date()));
  const [timelineResize, setTimelineResize] = useState<TimelineResizeState | null>(null);
  const [timelineMove, setTimelineMove] = useState<TimelineMoveState | null>(null);
  const timelineCalendarPanelRef = useRef<HTMLDivElement | null>(null);
  const shouldCenterTimelineTodayRef = useRef(false);
  const timelineResizeDraftRef = useRef<DateRangeInput | null>(null);
  const timelineResizeClickBlockRef = useRef(false);
  const timelineMoveDidDragRef = useRef(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskRecord | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isSavingDetails, setIsSavingDetails] = useState(false);
  const createDescriptionTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [comments, setComments] = useState<TaskCommentRecord[]>([]);
  const [commentBody, setCommentBody] = useState("");
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const commentListRef = useRef<HTMLDivElement | null>(null);
  const [userAvatarMap, setUserAvatarMap] = useState<Record<string, UserAvatarProfile>>({});
  const [detailAssigneeQuery, setDetailAssigneeQuery] = useState("");
  const [isDetailAssigneePickerOpen, setIsDetailAssigneePickerOpen] = useState(false);

  useEffect(() => subscribeJobs(setJobs, () => setJobsError("Không tải được danh mục job.")), []);
  const jobsById = useMemo(() => new Map(jobs.map((job) => [job.id, job])), [jobs]);
  const taskTitle = useCallback((task: TaskRecord) =>
    task.jobId ? jobsById.get(task.jobId)?.name || task.title || jobDisplayId(jobsById.get(task.jobId) ?? task.jobId) : task.title, [jobsById]);

  const filteredTasks = useMemo(() => {
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const endOfNext7Days = new Date(startOfToday);
    endOfNext7Days.setDate(endOfNext7Days.getDate() + 7);

    function toDateOnly(value: string | null): Date | null {
      if (!value) {
        return null;
      }

      const dateOnly = value.slice(0, 10);
      const parsed = new Date(`${dateOnly}T00:00:00`);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }

    return tasks.filter((task) => {
      const taskAssigneeUids = task.assigneeUids.length > 0
        ? task.assigneeUids
        : (task.assigneeUid ? [task.assigneeUid] : []);
      const matchesScope = scope !== "mine" || taskAssigneeUids.includes(user?.uid ?? "");
      const keyword = searchTerm.trim().toLowerCase();
      const matchesKeyword =
        keyword.length === 0 ||
        taskTitle(task).toLowerCase().includes(keyword) || (task.jobId ?? "").toLowerCase().includes(keyword) ||
        (task.jobId ? jobsById.get(task.jobId)?.code?.toLowerCase().includes(keyword) : false) ||
        task.description.toLowerCase().includes(keyword);
      const matchesStatus = statusFilter === "all" || task.status === statusFilter;
      const matchesPriority = priorityFilter === "all" || task.priority === priorityFilter;

      const schedule = getTaskSchedule(task);
      const dueDate = schedule.end ?? schedule.start;
      const matchesDueDay =
        dueDayFilter === "all" ||
        (dueDayFilter === "no_due_date" && dueDate === null) ||
        (dueDayFilter === "today" && dueDate !== null && dueDate.getTime() === startOfToday.getTime()) ||
        (dueDayFilter === "overdue" && dueDate !== null && dueDate.getTime() < startOfToday.getTime()) ||
        (
          dueDayFilter === "next_7_days" &&
          dueDate !== null &&
          dueDate.getTime() >= startOfToday.getTime() &&
          dueDate.getTime() <= endOfNext7Days.getTime()
        );

      return matchesScope && matchesKeyword && matchesStatus && matchesPriority && matchesDueDay;
    });
  }, [tasks, scope, user?.uid, searchTerm, statusFilter, priorityFilter, dueDayFilter, taskTitle, jobsById]);

  const kanbanColumns = useMemo(() => {
    return statuses.map((statusKey) => ({
      key: statusKey,
      label: formatStatusLabel(statusKey),
      tasks: filteredTasks.filter((task) => task.status === statusKey)
    }));
  }, [filteredTasks]);

  const timelineModel = useMemo(() => {
    const dayCount = 21;
    const rangeStart = startOfWeekMonday(timelineAnchorDate);
    const rangeEnd = addDays(rangeStart, dayCount - 1);
    const days = Array.from({ length: dayCount }, (_, index) => addDays(rangeStart, index));

    const lanes: Record<TimelineLaneKey, TaskRecord[]> = {
      todo: [],
      in_progress: [],
      review: [],
      blocked: [],
      done: []
    };

    filteredTasks.forEach((task) => {
      lanes[task.status].push(task);
    });

    const laneOrder: Array<{ key: TimelineLaneKey; label: string; subtitle: string }> = [
      { key: "todo", label: formatStatusLabel("todo"), subtitle: "To do tasks" },
      { key: "in_progress", label: formatStatusLabel("in_progress"), subtitle: "In progress tasks" },
      { key: "review", label: formatStatusLabel("review"), subtitle: "Review tasks" },
      { key: "blocked", label: formatStatusLabel("blocked"), subtitle: "Late tasks" },
      { key: "done", label: "DONE", subtitle: "Completed tasks" }
    ];

    const barsByLane: Record<TimelineLaneKey, TimelineEventBar[]> = {
      todo: [],
      in_progress: [],
      review: [],
      blocked: [],
      done: []
    };

    laneOrder.forEach(({ key }) => {
      const tasksByLane = [...lanes[key]].sort((left, right) => {
        const leftDue = getTaskSchedule(left).end ?? getTaskSchedule(left).start;
        const rightDue = getTaskSchedule(right).end ?? getTaskSchedule(right).start;
        if (!leftDue && !rightDue) {
          return taskTitle(left).localeCompare(taskTitle(right));
        }
        if (!leftDue) {
          return 1;
        }
        if (!rightDue) {
          return -1;
        }
        return leftDue.getTime() - rightDue.getTime();
      });

      const rowEnds: Array<number> = [-1, -1];

      tasksByLane.forEach((task) => {
        const schedule = getTaskSchedule(task);
        const dueDate = schedule.end ?? schedule.start;
        if (!dueDate) {
          return;
        }

        const startDate = schedule.start ?? dueDate;
        const endDate = schedule.end ?? dueDate;

        if (endDate.getTime() < rangeStart.getTime() || startDate.getTime() > rangeEnd.getTime()) {
          return;
        }

        const clampedStart = startDate.getTime() < rangeStart.getTime() ? rangeStart : startDate;
        const clampedEnd = endDate.getTime() > rangeEnd.getTime() ? rangeEnd : endDate;

        const startIndex = dayDiff(rangeStart, clampedStart);
        const span = Math.max(1, dayDiff(clampedStart, clampedEnd) + 1);
        const endIndex = startIndex + span - 1;

        let rowIndex = rowEnds.findIndex((lastEnd) => startIndex > lastEnd);
        if (rowIndex < 0) {
          rowIndex = rowEnds[0] <= rowEnds[1] ? 0 : 1;
        }
        rowEnds[rowIndex] = Math.max(rowEnds[rowIndex], endIndex);

        barsByLane[key].push({
          task,
          startIndex,
          span,
          rowIndex
        });
      });
    });

    return {
      days,
      laneOrder,
      lanes,
      barsByLane,
      monthLabel: timelineAnchorDate.toLocaleDateString(undefined, {
        month: "long",
        year: "numeric"
      })
    };
  }, [filteredTasks, timelineAnchorDate, taskTitle]);

  useEffect(() => {
    if (taskViewMode !== "timeline" || !shouldCenterTimelineTodayRef.current) {
      return;
    }

    const panel = timelineCalendarPanelRef.current;
    if (!panel) {
      shouldCenterTimelineTodayRef.current = false;
      return;
    }

    const todayIndex = timelineModel.days.findIndex((date) => isSameDay(date, startOfDayLocal(new Date())));
    if (todayIndex < 0) {
      shouldCenterTimelineTodayRef.current = false;
      return;
    }

    const targetLeft = Math.max(
      0,
      todayIndex * 74 + 37 - panel.clientWidth / 2
    );

    window.requestAnimationFrame(() => {
      panel.scrollTo({ left: targetLeft, behavior: "smooth" });
    });

    shouldCenterTimelineTodayRef.current = false;
  }, [taskViewMode, timelineModel.days, timelineAnchorDate]);

  useEffect(() => {
    if (!user) {
      return;
    }

    const unsubscribe = subscribeTasksForUser(
      user.uid,
      user.role,
      (records) => {
        setTasks(records);
        setLoading(false);
      },
      (err) => {
        setError(`Could not load tasks: ${String(err)}`);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [user]);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "users"),
      (snapshot) => {
        const nextMap: Record<string, UserAvatarProfile> = {};

        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data() as {
            displayName?: string;
            email?: string;
            photoURL?: string | null;
          };
          nextMap[docSnap.id] = {
            uid: docSnap.id,
            displayName: data.displayName ?? docSnap.id,
            email: data.email ?? "",
            photoURL: data.photoURL ?? null
          };
        });

        setUserAvatarMap(nextMap);
      },
      (err) => {
        console.error("Failed to load user avatars:", err);
      }
    );

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (showCreateModal) {
      setTitle("");
      setCreateJobId("");
      setDescription("");
      setAssigneeUidsInput([]);
      setCreateAssigneeQuery("");
      setIsCreateAssigneePickerOpen(false);
      setStatus("todo");
      setPriority("medium");
      setDueStartDateInput("");
      setDueEndDateInput("");
      setDueStartTimeInput("");
      setDueEndTimeInput("");
      setError(null);
      setIsCreating(false);
    }
  }, [showCreateModal]);

  useEffect(() => {
    if (!showCreateModal || !createDescriptionTextareaRef.current) {
      return;
    }

    const element = createDescriptionTextareaRef.current;
    const computed = window.getComputedStyle(element);
    const maxHeight = Number.parseFloat(computed.maxHeight || "0") || Number.POSITIVE_INFINITY;
    const minHeight = Number.parseFloat(computed.minHeight || "0") || 0;

    element.style.height = "auto";
    const targetHeight = Math.min(maxHeight, Math.max(minHeight, element.scrollHeight));
    element.style.height = `${targetHeight}px`;
  }, [showCreateModal, description]);

  useEffect(() => {
    if (!selectedTask) {
      setComments([]);
      setCommentBody("");
      return;
    }

    const unsubscribe = subscribeTaskComments(
      selectedTask.id,
      (records) => {
        setComments(records);
      },
      (err) => {
        console.error("Failed to load comments:", err);
      }
    );

    return unsubscribe;
  }, [selectedTask?.id]);

  useEffect(() => {
    if (commentListRef.current) {
      commentListRef.current.scrollTop = commentListRef.current.scrollHeight;
    }
  }, [comments]);

  const onSubmitComment = useCallback(async () => {
    if (!user || !selectedTask || !commentBody.trim()) {
      return;
    }

    const trimmedBody = commentBody.trim();
    setIsSubmittingComment(true);
    setCommentError(null);
    try {
      const createdId = await addTaskComment(selectedTask.id, user.uid, trimmedBody);
      setComments((prev) => {
        if (prev.some((item) => item.id === createdId)) {
          return prev;
        }

        return [
          ...prev,
          {
            id: createdId,
            taskId: selectedTask.id,
            authorUid: user.uid,
            body: trimmedBody,
            createdAt: new Date().toISOString()
          }
        ];
      });
      setCommentBody("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCommentError(`Failed to post: ${msg}`);
      console.error("Failed to post comment:", err);
    } finally {
      setIsSubmittingComment(false);
    }
  }, [user, selectedTask, commentBody]);

  function formatStatusLabel(value: TaskStatus) {
    return statusLabels[value];
  }

  function formatDueDayLabel(value: string | null) {
    if (!value) {
      return "No due day";
    }

    const dateOnly = value.slice(0, 10);
    const parsed = new Date(`${dateOnly}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return value;
    }

    return parsed.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit"
    });
  }

  function formatTaskDueDayLabel(task: TaskRecord) {
    const schedule = getTaskSchedule(task);
    if (!schedule.start || !schedule.end) {
      return "No due day";
    }

    const startLabel = schedule.start.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit"
    });
    const endLabel = schedule.end.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit"
    });

    return startLabel === endLabel ? endLabel : `${startLabel} - ${endLabel}`;
  }

  function getDueDayTone(value: string | null): "today" | "next" | "overdue" | "none" {
    if (!value) {
      return "none";
    }

    const dateOnly = value.slice(0, 10);
    const parsed = new Date(`${dateOnly}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return "none";
    }

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (parsed.getTime() === startOfToday.getTime()) {
      return "today";
    }

    if (parsed.getTime() < startOfToday.getTime()) {
      return "overdue";
    }

    return "next";
  }

  function formatDescriptionPreview(value: string) {
    const plain = value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (!plain) {
      return "No description";
    }

    const maxLength = 42;
    return plain.length > maxLength ? `${plain.slice(0, maxLength)}...` : plain;
  }

  function normalizeAssigneeUids(assigneeUids: string[]): string[] {
    const seen = new Set<string>();
    return assigneeUids
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .filter((item) => {
        if (seen.has(item)) {
          return false;
        }
        seen.add(item);
        return true;
      });
  }

  function getTaskAssigneeUids(task: TaskRecord): string[] {
    const fromArray = normalizeAssigneeUids(task.assigneeUids ?? []);
    if (fromArray.length > 0) {
      return fromArray;
    }
    return task.assigneeUid ? [task.assigneeUid] : [];
  }

  function resolveAssigneeProfile(assigneeUid: string | null): { label: string; photoURL: string | null } {
    if (!assigneeUid) {
      return { label: "Unassigned", photoURL: null };
    }

    if (assigneeUid === user?.uid) {
      return {
        label: "You",
        photoURL: user.photoURL ?? userAvatarMap[assigneeUid]?.photoURL ?? null
      };
    }

    const byUid = userAvatarMap[assigneeUid];
    if (byUid) {
      return {
        label: byUid.displayName,
        photoURL: byUid.photoURL
      };
    }

    const byDisplayName = Object.values(userAvatarMap).find((item) => item.displayName === assigneeUid);
    if (byDisplayName) {
      return {
        label: byDisplayName.displayName,
        photoURL: byDisplayName.photoURL
      };
    }

    return { label: assigneeUid, photoURL: null };
  }

  function resolveAssigneeProfiles(assigneeUids: string[]): Array<{ uid: string; label: string; photoURL: string | null }> {
    const normalized = normalizeAssigneeUids(assigneeUids);
    if (normalized.length === 0) {
      return [];
    }

    return normalized.map((uid) => {
      const profile = resolveAssigneeProfile(uid);
      return {
        uid,
        label: profile.label,
        photoURL: profile.photoURL
      };
    });
  }

  function getAssigneeSearchResults(query: string): UserAvatarProfile[] {
    const needle = query.trim().toLowerCase().replace(/^@/, "");
    const users = Object.values(userAvatarMap);

    if (!needle) {
      return users.slice(0, 8);
    }

    return users
      .filter((item) => {
        return (
          item.displayName.toLowerCase().includes(needle) ||
          item.email.toLowerCase().includes(needle) ||
          item.uid.toLowerCase().includes(needle)
        );
      })
      .slice(0, 8);
  }

  function getAvatarInitial(label: string): string {
    return label.charAt(0).toUpperCase() || "?";
  }

  function handleOpenCreateModal() {
    setShowCreateModal(true);
    setIsCreating(false);
  }

  function handleCloseCreateModal() {
    setShowCreateModal(false);
    setIsCreating(false);
  }

  async function onCreateTask() {
    if (!user) {
      setError("User not authenticated");
      return;
    }

    const job = createJobId ? jobsById.get(createJobId) : undefined;
    if (createJobId ? job?.status !== "active" : !title.trim()) {
      setError("Chọn một job đang dùng hoặc nhập tên task.");
      return;
    }
    const trimmedTitle = job?.name ?? title.trim();
    const trimmedDescription = description.trim();
    const normalizedAssigneeUids = normalizeAssigneeUids(
      assigneeUidsInput.length > 0 ? assigneeUidsInput : [user.uid]
    );
    const normalizedAssigneeUid = normalizedAssigneeUids[0] ?? user.uid;
    const normalizedRange = normalizeDateRange(
      dueStartDateInput.trim() || null,
      dueEndDateInput.trim() || null
    );
    const normalizedDueStartDate = normalizedRange.start;
    const normalizedDueEndDate = normalizedRange.end;
    const normalizedDueDate = normalizedDueEndDate;

    setError(null);
    setIsCreating(true);
    handleCloseCreateModal();

    try {
      const createdId = await createTask({
        title: job ? "" : trimmedTitle,
        jobId: job?.id ?? null,
        description: trimmedDescription,
        assigneeUid: normalizedAssigneeUid,
        assigneeUids: normalizedAssigneeUids,
        reporterUid: user.uid,
        priority,
        status,
        dueStartDate: normalizedDueStartDate,
        dueEndDate: normalizedDueEndDate,
        dueStartTime: dueStartTimeInput.trim() || null,
        dueEndTime: dueEndTimeInput.trim() || null,
        dueDate: normalizedDueDate
      });

      normalizedAssigneeUids
        .filter((uid) => uid !== user.uid)
        .forEach((recipientUid) => {
          void createNotification({
            recipientUid,
            type: "task",
            title: "New task assigned",
            message: trimmedTitle,
            entityType: "task",
            entityId: createdId
          }).catch((notifErr) => {
            console.warn("Notification creation failed (non-blocking):", notifErr);
          });
        });
    } catch (err) {
      const maybeCode =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code ?? "")
          : "";
      const errorMsg = err instanceof Error ? err.message : "Unknown error";
      setError(maybeCode ? `Failed to create task: ${maybeCode}` : `Failed to create task: ${errorMsg}`);
    } finally {
      setIsCreating(false);
    }
  }

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isCreating) {
      void onCreateTask();
    }
  }

  function handleTaskClick(task: TaskRecord) {
    setError(null);
    const normalizedAssigneeUids = getTaskAssigneeUids(task);
    setSelectedTask({
      ...task,
      assigneeUids: normalizedAssigneeUids,
      assigneeUid: normalizedAssigneeUids[0] ?? null,
      dueStartTime: task.dueStartTime ?? null,
      dueEndTime: task.dueEndTime ?? null
    });
    setDetailAssigneeQuery("");
    setIsDetailAssigneePickerOpen(false);
    setShowDetailModal(true);
  }

  function closeDetailModal() {
    setShowDetailModal(false);
    setSelectedTask(null);
  }

  async function onSaveTaskDetails() {
    if (!selectedTask) {
      return;
    }

    if (!selectedTask.jobId && !selectedTask.title.trim()) {
      setError("Chọn job hoặc nhập tên task trước khi lưu.");
      return;
    }
    setIsSavingDetails(true);
    setError(null);

    try {
      const normalizedRange = normalizeDateRange(
        selectedTask.dueStartDate ?? selectedTask.dueDate,
        selectedTask.dueEndDate ?? selectedTask.dueDate
      );
      await updateTaskDetails(selectedTask.id, {
        title: selectedTask.title.trim(),
        jobId: selectedTask.jobId ?? null,
        description: selectedTask.description.trim(),
        assigneeUid: getTaskAssigneeUids(selectedTask)[0] ?? null,
        assigneeUids: getTaskAssigneeUids(selectedTask),
        status: selectedTask.status,
        priority: selectedTask.priority,
        dueStartDate: normalizedRange.start,
        dueEndDate: normalizedRange.end,
        dueStartTime: selectedTask.dueStartTime ?? null,
        dueEndTime: selectedTask.dueEndTime ?? null,
        dueDate: normalizedRange.end
      });
    } catch (err) {
      console.error(err);
      setError("Failed to save task details.");
    } finally {
      setIsSavingDetails(false);
    }
  }

  async function onDeleteTask(id: string) {
    try {
      await deleteTask(id);
    } catch (err) {
      console.error(err);
      setError("Failed to delete task.");
    }
  }

  function startTimelineResize(taskId: string, edge: TimelineResizeEdge, pointerStartX: number) {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) {
      return;
    }

    const schedule = getTaskSchedule(task);
    const start = schedule.start ?? schedule.end ?? startOfDayLocal(new Date());
    const end = schedule.end ?? schedule.start ?? start;

    timelineResizeDraftRef.current = {
      start: formatDateInput(start),
      end: formatDateInput(end)
    };
    timelineResizeClickBlockRef.current = true;

    setTimelineResize({
      taskId,
      edge,
      pointerStartX,
      originalStart: formatDateInput(start),
      originalEnd: formatDateInput(end)
    });
  }

  function applyTimelineResizeDraft(taskId: string, start: string | null, end: string | null) {
    setTasks((prev) =>
      prev.map((task) =>
        task.id === taskId
          ? {
              ...task,
              dueStartDate: start,
              dueEndDate: end,
              dueDate: end
            }
          : task
      )
    );

    setSelectedTask((prev) =>
      prev && prev.id === taskId
        ? {
            ...prev,
            dueStartDate: start,
            dueEndDate: end,
            dueDate: end
          }
        : prev
    );
  }

  function applyTimelineMoveDraft(
    taskId: string,
    start: string | null,
    end: string | null,
    nextStatus: TaskStatus
  ) {
    setTasks((prev) =>
      prev.map((task) =>
        task.id === taskId
          ? {
              ...task,
              status: nextStatus,
              dueStartDate: start,
              dueEndDate: end,
              dueDate: end
            }
          : task
      )
    );

    setSelectedTask((prev) =>
      prev && prev.id === taskId
        ? {
            ...prev,
            status: nextStatus,
            dueStartDate: start,
            dueEndDate: end,
            dueDate: end
          }
        : prev
    );
  }

  function startTimelineMove(taskId: string, pointerStartX: number) {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) {
      return;
    }

    const schedule = getTaskSchedule(task);
    const start = schedule.start ?? schedule.end ?? startOfDayLocal(new Date());
    const end = schedule.end ?? schedule.start ?? start;

    timelineMoveDidDragRef.current = false;
    setTimelineMove({
      taskId,
      pointerStartX,
      originalStart: formatDateInput(start),
      originalEnd: formatDateInput(end),
      originalStatus: task.status
    });
  }

  useEffect(() => {
    if (!timelineResize) {
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      const shiftDays = Math.round((event.clientX - timelineResize.pointerStartX) / 74);
      const originalStart = parseDateOnly(timelineResize.originalStart);
      const originalEnd = parseDateOnly(timelineResize.originalEnd);

      if (!originalStart || !originalEnd) {
        return;
      }

      let nextStart = originalStart;
      let nextEnd = originalEnd;

      if (timelineResize.edge === "start") {
        nextStart = addDays(originalStart, shiftDays);
        if (nextStart.getTime() > nextEnd.getTime()) {
          nextStart = nextEnd;
        }
      } else {
        nextEnd = addDays(originalEnd, shiftDays);
        if (nextEnd.getTime() < nextStart.getTime()) {
          nextEnd = nextStart;
        }
      }

      const normalized = normalizeDateRange(formatDateInput(nextStart), formatDateInput(nextEnd));
      timelineResizeDraftRef.current = normalized;
      applyTimelineResizeDraft(timelineResize.taskId, normalized.start, normalized.end);
    };

    const handlePointerUp = async () => {
      const taskId = timelineResize.taskId;
      const draft = timelineResizeDraftRef.current;
      timelineResizeDraftRef.current = null;
      setTimelineResize(null);

      const task = tasks.find((item) => item.id === taskId);
      if (!task || !draft) {
        window.setTimeout(() => {
          timelineResizeClickBlockRef.current = false;
        }, 0);
        return;
      }

      const previous = getTaskSchedule(task);

      try {
        await updateTaskSchedule(taskId, {
          dueStartDate: draft.start,
          dueEndDate: draft.end,
          dueDate: draft.end
        });
      } catch (err) {
        console.error(err);
        const rollbackStart = previous.start ? formatDateInput(previous.start) : null;
        const rollbackEnd = previous.end ? formatDateInput(previous.end) : null;
        applyTimelineResizeDraft(taskId, rollbackStart, rollbackEnd);
        setError("Failed to update due date range.");
      }

      window.setTimeout(() => {
        timelineResizeClickBlockRef.current = false;
      }, 0);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [timelineResize, tasks]);

  useEffect(() => {
    if (!timelineMove) {
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      const originalStart = parseDateOnly(timelineMove.originalStart);
      const originalEnd = parseDateOnly(timelineMove.originalEnd);
      if (!originalStart || !originalEnd) {
        return;
      }

      const shiftDays = Math.round((event.clientX - timelineMove.pointerStartX) / TIMELINE_DAY_WIDTH);
      const nextStart = addDays(originalStart, shiftDays);
      const nextEnd = addDays(originalEnd, shiftDays);
      const normalized = normalizeDateRange(formatDateInput(nextStart), formatDateInput(nextEnd));

      let nextStatus = timelineMove.originalStatus;
      const panel = timelineCalendarPanelRef.current;
      if (panel) {
        const rect = panel.getBoundingClientRect();
        const relativeY = event.clientY - rect.top - TIMELINE_HEADER_HEIGHT;
        const rawRowIndex = Math.floor(relativeY / TIMELINE_ROW_HEIGHT);
        const clampedRowIndex = Math.max(0, Math.min(timelineModel.laneOrder.length - 1, rawRowIndex));
        nextStatus = timelineModel.laneOrder[clampedRowIndex]?.key ?? timelineMove.originalStatus;
      }

      if (shiftDays !== 0 || nextStatus !== timelineMove.originalStatus) {
        timelineMoveDidDragRef.current = true;
        timelineResizeClickBlockRef.current = true;
      }

      applyTimelineMoveDraft(timelineMove.taskId, normalized.start, normalized.end, nextStatus);
    };

    const handlePointerUp = async () => {
      const taskId = timelineMove.taskId;
      const task = tasks.find((item) => item.id === taskId);
      setTimelineMove(null);

      if (!timelineMoveDidDragRef.current) {
        window.setTimeout(() => {
          timelineResizeClickBlockRef.current = false;
        }, 0);
        return;
      }

      if (!task) {
        window.setTimeout(() => {
          timelineResizeClickBlockRef.current = false;
        }, 0);
        return;
      }

      const previousStart = timelineMove.originalStart;
      const previousEnd = timelineMove.originalEnd;
      const previousStatus = timelineMove.originalStatus;

      try {
        await updateTaskSchedule(taskId, {
          dueStartDate: task.dueStartDate,
          dueEndDate: task.dueEndDate,
          dueDate: task.dueEndDate
        });

        if (task.status !== previousStatus) {
          await updateTaskStatus(taskId, task.status);
        }
      } catch (err) {
        console.error(err);
        applyTimelineMoveDraft(taskId, previousStart, previousEnd, previousStatus);
        setError("Failed to move timeline task.");
      }

      window.setTimeout(() => {
        timelineResizeClickBlockRef.current = false;
        timelineMoveDidDragRef.current = false;
      }, 0);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [timelineMove, timelineModel.laneOrder, tasks]);

  function onKanbanDragStart(taskId: string) {
    setDraggingTaskId(taskId);
  }

  function onKanbanDragEnd() {
    setDraggingTaskId(null);
    setDragOverStatus(null);
  }

  async function onKanbanDrop(targetStatus: TaskStatus) {
    if (!draggingTaskId) {
      return;
    }

    const taskToMove = tasks.find((task) => task.id === draggingTaskId);
    if (!taskToMove || taskToMove.status === targetStatus) {
      onKanbanDragEnd();
      return;
    }

    const previousStatus = taskToMove.status;

    setTasks((prev) =>
      prev.map((task) =>
        task.id === draggingTaskId
          ? {
              ...task,
              status: targetStatus
            }
          : task
      )
    );

    try {
      await updateTaskStatus(draggingTaskId, targetStatus);
    } catch (err) {
      console.error(err);
      setTasks((prev) =>
        prev.map((task) =>
          task.id === draggingTaskId
            ? {
                ...task,
                status: previousStatus
              }
            : task
        )
      );
      setError("Failed to move task status.");
    } finally {
      onKanbanDragEnd();
    }
  }

  return (
    <div className="stack-gap">
      <div className="panel todo-menu-panel">
        <div className="todo-function-menu">
          <h2>{scope === "mine" ? "My Task" : "Mighty-Tasks"}</h2>
          <div className="todo-menu-actions">
            <button type="button" className="primary-btn" onClick={handleOpenCreateModal}>
              + Create Task
            </button>
            <label className="todo-filter-field">
              <span className="todo-filter-label">Status</span>
              <select
                className="todo-filter-select"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as "all" | TaskStatus)}
              >
                <option value="all">All</option>
                {statuses.map((item) => (
                  <option key={item} value={item}>
                    {formatStatusLabel(item)}
                  </option>
                ))}
              </select>
            </label>
            <label className="todo-filter-field">
              <span className="todo-filter-label">Priority</span>
              <select
                className="todo-filter-select"
                value={priorityFilter}
                onChange={(event) => setPriorityFilter(event.target.value as "all" | TaskPriority)}
              >
                <option value="all">All</option>
                {priorities.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="todo-filter-field">
              <span className="todo-filter-label">Due Day</span>
              <select
                className="todo-filter-select"
                value={dueDayFilter}
                onChange={(event) => setDueDayFilter(event.target.value as DueDayFilter)}
              >
                <option value="all">All</option>
                <option value="today">Today</option>
                <option value="overdue">Overdue</option>
                <option value="next_7_days">Next 7 days</option>
                <option value="no_due_date">No due day</option>
              </select>
            </label>
          </div>
        </div>
      </div>

      <div className="panel">
        <h3>Tasks ({filteredTasks.length})</h3>
        <div className="todo-view-switch" role="tablist" aria-label="Task view mode">
          <button
            type="button"
            className={taskViewMode === "list" ? "todo-view-btn todo-view-btn-active" : "todo-view-btn"}
            onClick={() => setTaskViewMode("list")}
          >
            List
          </button>
          <button
            type="button"
            className={taskViewMode === "kanban" ? "todo-view-btn todo-view-btn-active" : "todo-view-btn"}
            onClick={() => setTaskViewMode("kanban")}
          >
            Kanban
          </button>
          <button
            type="button"
            className={taskViewMode === "timeline" ? "todo-view-btn todo-view-btn-active" : "todo-view-btn"}
            onClick={() => setTaskViewMode("timeline")}
          >
            Timeline
          </button>
        </div>

        <div className="form-grid">
          <input
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search by task title or description"
          />
        </div>

        {loading && <p>Loading tasks...</p>}
        {error && <p className="error-text">{error}</p>}
        {!loading && filteredTasks.length === 0 ? <p>No tasks found.</p> : null}

        {taskViewMode === "list" && (
          <div className="tasks-table">
            <div className="tasks-table-header">
              <span>#</span>
              <span>Task</span>
              <span>Status</span>
              <span>Priority</span>
              <span>Due Day</span>
              <span>Assignee</span>
            </div>
            <div className="tasks-table-body">
              {filteredTasks.map((task, index) => {
                const assignees = resolveAssigneeProfiles(getTaskAssigneeUids(task));

                return (
                  <button
                    key={task.id}
                    type="button"
                    className="tasks-table-row"
                    onClick={() => handleTaskClick(task)}
                  >
                    <span className="tasks-cell-index">{index + 1}</span>
                    <span className="tasks-cell-title">
                      <strong>{taskTitle(task)}</strong>
                      <small>{formatDescriptionPreview(task.description)}</small>
                    </span>
                    <span className={`tasks-pill tasks-pill-status tasks-pill-status-${task.status}`}>
                      {formatStatusLabel(task.status)}
                    </span>
                    <span className={`tasks-pill tasks-pill-priority tasks-pill-priority-${task.priority}`}>
                      {task.priority}
                    </span>
                    <span className={`tasks-cell-due-day tasks-cell-due-day-${getTaskDueTone(task)}`}>
                      {formatTaskDueDayLabel(task)}
                    </span>
                    <span className="tasks-cell-assignee">
                      <span className="tasks-assignee-avatar-stack" aria-hidden="true">
                        {assignees.length === 0 ? (
                          <span className="tasks-assignee-avatar">?</span>
                        ) : (
                          assignees.slice(0, 5).map((assignee) => (
                            <span key={assignee.uid} className="tasks-assignee-avatar" title={assignee.label}>
                              {assignee.photoURL ? (
                                <img src={assignee.photoURL} alt="" className="tasks-assignee-avatar-img" />
                              ) : (
                                getAvatarInitial(assignee.label)
                              )}
                            </span>
                          ))
                        )}
                      </span>
                      <span className="tasks-assignee-name">
                        {assignees.length === 0 ? "Unassigned" : `${assignees.length} assignee${assignees.length > 1 ? "s" : ""}`}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {taskViewMode === "kanban" && (
          <div className="kanban-board">
            {kanbanColumns.map((column) => (
              <section
                key={column.key}
                className={
                  dragOverStatus === column.key ? "kanban-column kanban-column-drop-active" : "kanban-column"
                }
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragOverStatus(column.key);
                }}
                onDragEnter={(event) => {
                  event.preventDefault();
                  setDragOverStatus(column.key);
                }}
                onDragLeave={() => {
                  if (dragOverStatus === column.key) {
                    setDragOverStatus(null);
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  void onKanbanDrop(column.key);
                }}
              >
                <header className="kanban-column-header">
                  <strong>{column.label}</strong>
                  <span>{column.tasks.length}</span>
                </header>
                <div className="kanban-column-list">
                  {column.tasks.length === 0 ? <p className="muted">No tasks</p> : null}
                  {column.tasks.map((task) => {
                    const assignees = resolveAssigneeProfiles(getTaskAssigneeUids(task));

                    return (
                      <button
                        key={task.id}
                        type="button"
                        className="kanban-card"
                        draggable
                        onDragStart={() => onKanbanDragStart(task.id)}
                        onDragEnd={onKanbanDragEnd}
                        onClick={() => handleTaskClick(task)}
                      >
                        <strong>{taskTitle(task)}</strong>
                        <small>{formatDescriptionPreview(task.description)}</small>
                        <div className="kanban-card-meta">
                          <span className={`tasks-pill tasks-pill-priority tasks-pill-priority-${task.priority}`}>
                            {task.priority}
                          </span>
                          <span className={`tasks-cell-due-day tasks-cell-due-day-${getTaskDueTone(task)}`}>
                            {formatTaskDueDayLabel(task)}
                          </span>
                        </div>
                        <span className="tasks-cell-assignee">
                          <span className="tasks-assignee-avatar-stack" aria-hidden="true">
                            {assignees.length === 0 ? (
                              <span className="tasks-assignee-avatar">?</span>
                            ) : (
                              assignees.slice(0, 5).map((assignee) => (
                                <span key={assignee.uid} className="tasks-assignee-avatar" title={assignee.label}>
                                  {assignee.photoURL ? (
                                    <img src={assignee.photoURL} alt="" className="tasks-assignee-avatar-img" />
                                  ) : (
                                    getAvatarInitial(assignee.label)
                                  )}
                                </span>
                              ))
                            )}
                          </span>
                          <span className="tasks-assignee-name">
                            {assignees.length === 0 ? "Unassigned" : `${assignees.length} assignee${assignees.length > 1 ? "s" : ""}`}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        {taskViewMode === "timeline" && (
          <div className="timeline-board">
            <div className="timeline-toolbar">
              <div className="timeline-toolbar-left">
                <button
                  type="button"
                  className="timeline-nav-btn"
                  aria-label="Previous week"
                  onClick={() => setTimelineAnchorDate((prev) => addDays(prev, -7))}
                >
                  &lt;
                </button>
                <span className="timeline-month-label">{timelineModel.monthLabel}</span>
                <button
                  type="button"
                  className="timeline-nav-btn"
                  aria-label="Next week"
                  onClick={() => setTimelineAnchorDate((prev) => addDays(prev, 7))}
                >
                  &gt;
                </button>
                <button
                  type="button"
                  className="timeline-today-btn"
                  onClick={() => {
                    shouldCenterTimelineTodayRef.current = true;
                    setTimelineAnchorDate(startOfDayLocal(new Date()));
                  }}
                >
                  Today
                </button>
              </div>
              <div className="timeline-toolbar-right">
                <span className="timeline-view-chip timeline-view-chip-active">Week</span>
                <span className="timeline-view-chip">List</span>
              </div>
            </div>

            <div
              className="timeline-grid-shell"
              style={{
                ["--timeline-days" as string]: String(timelineModel.days.length)
              }}
            >
              <aside className="timeline-lanes-panel">
                <div className="timeline-lanes-header" />
                {timelineModel.laneOrder.map((lane) => (
                  <div key={lane.key} className="timeline-lane-label-row">
                    <div className="timeline-lane-label-main">{lane.label}</div>
                    <div className="timeline-lane-subline">
                      ({timelineModel.lanes[lane.key].length}) {lane.subtitle}
                    </div>
                  </div>
                ))}
              </aside>

              <div className="timeline-calendar-panel" ref={timelineCalendarPanelRef}>
                <div className="timeline-days-header">
                  {timelineModel.days.map((date) => (
                    <div
                      key={date.toISOString()}
                      className={[
                        "timeline-day-head",
                        isSameDay(date, startOfDayLocal(new Date())) ? "timeline-day-head-today" : "",
                        date.getDay() === 0 || date.getDay() === 6 ? "timeline-day-head-weekend" : ""
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      <small>{date.toLocaleDateString(undefined, { weekday: "short" }).toUpperCase()}</small>
                      <strong>{date.getDate()}</strong>
                    </div>
                  ))}
                </div>

                <div className="timeline-rows-wrap">
                  {timelineModel.laneOrder.map((lane) => (
                    <div key={lane.key} className="timeline-row-track">
                      <div className="timeline-row-columns" aria-hidden="true">
                        {timelineModel.days.map((date) => (
                          <span
                            key={`${lane.key}-${date.toISOString()}`}
                            className={[
                              "timeline-row-day",
                              isSameDay(date, startOfDayLocal(new Date())) ? "timeline-row-day-today" : "",
                              date.getDay() === 0 || date.getDay() === 6 ? "timeline-row-day-weekend" : ""
                            ]
                              .filter(Boolean)
                              .join(" ")}
                          />
                        ))}
                      </div>
                      {timelineModel.barsByLane[lane.key].map((bar) => (
                        <button
                          key={bar.task.id}
                          type="button"
                          className={[
                            "timeline-event-bar",
                            bar.rowIndex === 1 ? "timeline-event-bar-row-1" : "",
                            timelineMove?.taskId === bar.task.id ? "timeline-event-bar-moving" : ""
                          ]
                            .filter(Boolean)
                            .join(" ")}
                          style={{
                            left: `calc(${bar.startIndex} * var(--timeline-day-width) + 4px)`,
                            width: `calc(${bar.span} * var(--timeline-day-width) - 8px)`
                          }}
                          onPointerDown={(event) => {
                            const target = event.target as HTMLElement;
                            if (target.closest(".timeline-event-bar-handle")) {
                              return;
                            }

                            event.preventDefault();
                            startTimelineMove(bar.task.id, event.clientX);
                          }}
                          onClick={() => {
                            if (timelineResizeClickBlockRef.current) {
                              return;
                            }

                            handleTaskClick(bar.task);
                          }}
                          title={`${taskTitle(bar.task)} • ${formatTaskDueDayLabel(bar.task)}`}
                        >
                          <span className="timeline-event-bar-handle timeline-event-bar-handle-start" onPointerDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            startTimelineResize(bar.task.id, "start", event.clientX);
                          }} />
                          <span className="timeline-event-bar-label">{taskTitle(bar.task)}</span>
                          <span className="timeline-event-bar-handle timeline-event-bar-handle-end" onPointerDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            startTimelineResize(bar.task.id, "end", event.clientX);
                          }} />
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {showCreateModal && (
        <div className="modal-overlay" onClick={handleCloseCreateModal}>
          <div className="modal-content create-task-modal" onClick={(e) => e.stopPropagation()}>
            <h2>Create New Task</h2>
            {error && <p className="error-text">{error}</p>}
            <form className="form-grid" onSubmit={handleCreateSubmit}>
              <TaskJobSelect jobs={jobs} value={createJobId} onChange={setCreateJobId} />
              {jobsError && <p className="error-text">{jobsError}</p>}
              {!createJobId && <label>Tên task <input value={title} onChange={(event) => setTitle(event.target.value)} required /></label>}

              <div className="todo-create-inline">
                <div className="todo-assignee-field">
                  <span className="todo-field-label">Assignees</span>
                  <div className="tasks-assignee-chip-row">
                    {resolveAssigneeProfiles(assigneeUidsInput).map((assignee) => (
                      <span key={assignee.uid} className="tasks-assignee-chip">
                        <span className="tasks-assignee-avatar" aria-hidden="true">
                          {assignee.photoURL ? (
                            <img src={assignee.photoURL} alt="" className="tasks-assignee-avatar-img" />
                          ) : (
                            getAvatarInitial(assignee.label)
                          )}
                        </span>
                        <span className="tasks-assignee-chip-text">{assignee.label}</span>
                        <button
                          type="button"
                          className="tasks-assignee-chip-remove"
                          onClick={() =>
                            setAssigneeUidsInput((prev) => prev.filter((uid) => uid !== assignee.uid))
                          }
                          aria-label={`Remove ${assignee.label}`}
                        >
                          x
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="tasks-assignee-picker">
                    <input
                      value={createAssigneeQuery}
                      onFocus={() => setIsCreateAssigneePickerOpen(true)}
                      onBlur={() => {
                        setTimeout(() => {
                          setIsCreateAssigneePickerOpen(false);
                        }, 120);
                      }}
                      onChange={(event) => {
                        setCreateAssigneeQuery(event.target.value);
                        setIsCreateAssigneePickerOpen(true);
                      }}
                      placeholder="Add assignee by name, email, or UID"
                    />
                    {isCreateAssigneePickerOpen && (
                      <div className="tasks-assignee-suggestions">
                        {getAssigneeSearchResults(createAssigneeQuery)
                          .filter((option) => !assigneeUidsInput.includes(option.uid))
                          .length === 0 ? (
                          <div className="tasks-assignee-suggestion-empty">No matching account</div>
                        ) : (
                          getAssigneeSearchResults(createAssigneeQuery)
                            .filter((option) => !assigneeUidsInput.includes(option.uid))
                            .map((option) => (
                              <button
                                key={option.uid}
                                type="button"
                                className="tasks-assignee-suggestion"
                                onMouseDown={(event) => {
                                  event.preventDefault();
                                  setAssigneeUidsInput((prev) => normalizeAssigneeUids([...prev, option.uid]));
                                  setCreateAssigneeQuery("");
                                  setIsCreateAssigneePickerOpen(false);
                                }}
                              >
                                <span className="tasks-assignee-avatar" aria-hidden="true">
                                  {option.photoURL ? (
                                    <img src={option.photoURL} alt="" className="tasks-assignee-avatar-img" />
                                  ) : (
                                    getAvatarInitial(option.displayName || option.email || option.uid)
                                  )}
                                </span>
                                <span className="tasks-assignee-suggestion-text">
                                  <strong>{option.displayName || option.uid}</strong>
                                  <small>{option.email || option.uid}</small>
                                </span>
                              </button>
                            ))
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <label>
                  Status
                  <select value={status} onChange={(event) => setStatus(event.target.value as TaskStatus)}>
                    {statuses.map((item) => (
                      <option key={item} value={item}>
                        {formatStatusLabel(item)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Priority
                  <select value={priority} onChange={(event) => setPriority(event.target.value as TaskPriority)}>
                    {priorities.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>

              </div>

              <DateRangeEditor
                label="Dates"
                  startValue={dueStartDateInput || null}
                  endValue={dueEndDateInput || null}
                startTimeValue={dueStartTimeInput || null}
                endTimeValue={dueEndTimeInput || null}
                  onStartChange={(value) => setDueStartDateInput(value ?? "")}
                  onEndChange={(value) => setDueEndDateInput(value ?? "")}
                onStartTimeChange={(value) => setDueStartTimeInput(value ?? "")}
                onEndTimeChange={(value) => setDueEndTimeInput(value ?? "")}
              />

              <label>
                Description
                <textarea
                  ref={createDescriptionTextareaRef}
                  className="task-create-description"
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value);

                    const element = createDescriptionTextareaRef.current;
                    if (!element) {
                      return;
                    }

                    element.style.height = "auto";
                    element.style.height = `${element.scrollHeight}px`;
                  }}
                  placeholder="Description"
                  rows={3}
                />
              </label>

              <div style={{ display: "flex", gap: "0.5rem" }}>
                <button type="submit" className="primary-btn" disabled={isCreating}>
                  {isCreating ? "Creating..." : "Create task"}
                </button>
                <button type="button" className="ghost-btn" onClick={handleCloseCreateModal}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showDetailModal && selectedTask && (
        <div
          className="modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeDetailModal();
            }
          }}
        >
          <div
            className="modal-content task-detail-modal"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-topbar">
              <button type="button" className="modal-close-btn" onClick={closeDetailModal}>
                X
              </button>
            </div>

            <div className="task-detail-body">
              {/* Left column: task fields */}
              <div className="task-detail-left">
                <div className="form-grid">
                  <TaskJobSelect jobs={jobs} value={selectedTask.jobId ?? ""} onChange={(jobId) =>
                    setSelectedTask((prev) => prev ? { ...prev, jobId: jobId || null } : prev)} />
                  {jobsError && <p className="error-text">{jobsError}</p>}
                  {!selectedTask.jobId && <label>Tên task <input value={selectedTask.title} required
                    onChange={(event) => setSelectedTask((prev) => prev ? { ...prev, title: event.target.value } : prev)} /></label>}
                  {error && <p className="error-text" role="alert">{error}</p>}
                  <div className="todo-detail-inline">
                    <div className="todo-assignee-field">
                      <span className="todo-field-label">Assignees</span>
                      <div className="tasks-assignee-chip-row">
                        {resolveAssigneeProfiles(getTaskAssigneeUids(selectedTask)).map((assignee) => (
                          <span key={assignee.uid} className="tasks-assignee-chip">
                            <span className="tasks-assignee-avatar" aria-hidden="true">
                              {assignee.photoURL ? (
                                <img src={assignee.photoURL} alt="" className="tasks-assignee-avatar-img" />
                              ) : (
                                getAvatarInitial(assignee.label)
                              )}
                            </span>
                            <span className="tasks-assignee-chip-text">{assignee.label}</span>
                            <button
                              type="button"
                              className="tasks-assignee-chip-remove"
                              onClick={() =>
                                setSelectedTask((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        assigneeUids: prev.assigneeUids.filter((uid) => uid !== assignee.uid)
                                      }
                                    : prev
                                )
                              }
                              aria-label={`Remove ${assignee.label}`}
                            >
                              x
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="tasks-assignee-picker">
                        <input
                          value={detailAssigneeQuery}
                          onFocus={() => setIsDetailAssigneePickerOpen(true)}
                          onBlur={() => {
                            setTimeout(() => {
                              setIsDetailAssigneePickerOpen(false);
                            }, 120);
                          }}
                          onChange={(event) => {
                            setDetailAssigneeQuery(event.target.value);
                            setIsDetailAssigneePickerOpen(true);
                          }}
                          placeholder="Add assignee by name, email, or UID"
                        />
                        {isDetailAssigneePickerOpen && (
                          <div className="tasks-assignee-suggestions">
                            {getAssigneeSearchResults(detailAssigneeQuery)
                              .filter((option) => !getTaskAssigneeUids(selectedTask).includes(option.uid))
                              .length === 0 ? (
                              <div className="tasks-assignee-suggestion-empty">No matching account</div>
                            ) : (
                              getAssigneeSearchResults(detailAssigneeQuery)
                                .filter((option) => !getTaskAssigneeUids(selectedTask).includes(option.uid))
                                .map((option) => (
                                  <button
                                    key={option.uid}
                                    type="button"
                                    className="tasks-assignee-suggestion"
                                    onMouseDown={(event) => {
                                      event.preventDefault();
                                      setSelectedTask((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              assigneeUids: normalizeAssigneeUids([...getTaskAssigneeUids(prev), option.uid]),
                                              assigneeUid: normalizeAssigneeUids([...getTaskAssigneeUids(prev), option.uid])[0] ?? null
                                            }
                                          : prev
                                      );
                                      setDetailAssigneeQuery("");
                                      setIsDetailAssigneePickerOpen(false);
                                    }}
                                  >
                                    <span className="tasks-assignee-avatar" aria-hidden="true">
                                      {option.photoURL ? (
                                        <img src={option.photoURL} alt="" className="tasks-assignee-avatar-img" />
                                      ) : (
                                        getAvatarInitial(option.displayName || option.email || option.uid)
                                      )}
                                    </span>
                                    <span className="tasks-assignee-suggestion-text">
                                      <strong>{option.displayName || option.uid}</strong>
                                      <small>{option.email || option.uid}</small>
                                    </span>
                                  </button>
                                ))
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <label>
                      Status
                      <select
                        value={selectedTask.status}
                        onChange={(event) =>
                          setSelectedTask((prev) =>
                            prev ? { ...prev, status: event.target.value as TaskStatus } : prev
                          )
                        }
                      >
                        {statuses.map((item) => (
                          <option key={item} value={item}>
                            {formatStatusLabel(item)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Priority
                      <select
                        value={selectedTask.priority}
                        onChange={(event) =>
                          setSelectedTask((prev) =>
                            prev ? { ...prev, priority: event.target.value as TaskPriority } : prev
                          )
                        }
                      >
                        {priorities.map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <DateRangeEditor
                    label="Dates"
                      startValue={selectedTask.dueStartDate ?? selectedTask.dueDate}
                      endValue={selectedTask.dueEndDate ?? selectedTask.dueDate}
                    startTimeValue={selectedTask.dueStartTime}
                    endTimeValue={selectedTask.dueEndTime}
                      onStartChange={(value) =>
                        setSelectedTask((prev) =>
                          prev
                            ? { ...prev, dueStartDate: value }
                            : prev
                        )
                      }
                      onEndChange={(value) =>
                        setSelectedTask((prev) =>
                          prev
                            ? { ...prev, dueEndDate: value, dueDate: value }
                            : prev
                        )
                      }
                      onStartTimeChange={(value) =>
                        setSelectedTask((prev) =>
                          prev
                            ? { ...prev, dueStartTime: value }
                            : prev
                        )
                      }
                      onEndTimeChange={(value) =>
                        setSelectedTask((prev) =>
                          prev
                            ? { ...prev, dueEndTime: value }
                            : prev
                        )
                      }
                    />
                  <div className="rte-label">
                    <span className="rte-label-text">Description</span>
                    <RichTextEditor
                      value={selectedTask.description}
                      onChange={(html) =>
                        setSelectedTask((prev) =>
                          prev ? { ...prev, description: html } : prev
                        )
                      }
                      placeholder="Add a description..."
                    />
                  </div>
                </div>
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => void onSaveTaskDetails()}
                    disabled={isSavingDetails}
                  >
                    {isSavingDetails ? "Saving..." : "Save"}
                  </button>
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => {
                      void onDeleteTask(selectedTask.id);
                      closeDetailModal();
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>

              {/* Right column: comments */}
              <div className="task-detail-right">
                <div className="comment-section">
                  <h3 className="comment-section-title">Comments</h3>
                  <div className="comment-list" ref={commentListRef}>
                    {comments.length === 0 && (
                      <p className="comment-empty">No comments yet. Be the first!</p>
                    )}
                    {comments.map((comment) => {
                      const author = resolveAssigneeProfile(comment.authorUid);

                      return (
                        <div key={comment.id} className="comment-item">
                          <div className="comment-item-header">
                            <span className="comment-item-author-wrap">
                              <span className="comment-item-avatar" aria-hidden="true">
                                {author.photoURL ? (
                                  <img src={author.photoURL} alt="" className="tasks-assignee-avatar-img" />
                                ) : (
                                  getAvatarInitial(author.label)
                                )}
                              </span>
                              <span className="comment-item-author">{author.label}</span>
                            </span>
                            <span className="comment-item-date">
                              {new Date(comment.createdAt).toLocaleString(undefined, {
                                month: "short",
                                day: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit"
                              })}
                            </span>
                          </div>
                          <p className="comment-item-body">{comment.body}</p>
                        </div>
                      );
                    })}
                  </div>
                  <div className="comment-input-area">
                    {commentError && <p className="error-text" style={{ margin: 0 }}>{commentError}</p>}
                    <textarea
                      className="comment-textarea"
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      placeholder="Write a comment..."
                      rows={3}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !isSubmittingComment) {
                          void onSubmitComment();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="primary-btn comment-submit-btn"
                      onClick={() => void onSubmitComment()}
                      disabled={isSubmittingComment || !commentBody.trim()}
                    >
                      {isSubmittingComment ? "Commenting..." : "Comment"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


