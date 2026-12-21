import { SearchInput } from "../../core/components/SearchInput";
import { UiText, useUiText } from "../../core/components/UiText";
import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, useCallback } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../core/hooks/useAuth";
import { RichTextEditor } from "../../core/components/RichTextEditor";
import { taskStatuses as statuses, type TaskCommentRecord, type TaskPriority, type TaskRecord, type TaskStatus } from "../../core/types/domain";
import { canReadFinance, isCeo } from "../../core/types/auth";
import { db } from "../../firebase/config";
import {
  createTask,
  deleteTask,
  subscribeTasksForUser,
  updateTaskStatus,
  updateTaskSchedule,
  updateTaskDetails,
  reviewTaskScore
} from "../../core/services/repositories/tasks.repository";
import {
  addTaskComment,
  subscribeTaskComments
} from "../../core/services/repositories/task-comments.repository";
import { jobDisplayId, saveJob, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { createNotification } from "../../core/services/repositories/notifications.repository";
import { TaskCommentBody } from "./TaskCommentBody";
import { addJobToTaskBoard, type TaskBoard } from "../../core/services/repositories/task-boards.repository";
import { exactName, suggestNames } from "../jobs/NameSuggestions";

const priorities: TaskPriority[] = ["low", "medium", "high", "critical"];
const sortableTaskColumns = ["#", "Task", "Status", "Priority", "Due Day", "Assignee"] as const;
type TaskSortColumn = typeof sortableTaskColumns[number];
type DueDayFilter = "all" | "today" | "overdue" | "next_7_days" | "no_due_date";
type TaskViewMode = "list" | "kanban" | "timeline";
type ReorderView = "list" | "kanban";

function applyTaskOrder<T>(items: T[], orderedIds: string[], idOf: (item: T) => string): T[] {
  const rank = new Map(orderedIds.map((id, index) => [id, index]));
  return [...items].sort((left, right) =>
    (rank.get(idOf(left)) ?? rank.size) - (rank.get(idOf(right)) ?? rank.size));
}

const statusLabels: Record<TaskStatus, string> = {
  backlog: "Backlog",
  todo: "To Do",
  in_progress: "In Progress",
  waiting_on_client: "Waiting on Client",
  review: "Review",
  done: "Done",
  canceled: "Cancel"
};

function readCollapsedKanbanColumns(storageKey: string): TaskStatus[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(stored)
      ? (Object.keys(statusLabels) as TaskStatus[]).filter((status) => stored.includes(status))
      : [];
  } catch {
    return [];
  }
}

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
  showsDeadline: boolean;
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
  endTimeValue: string | null;
  onStartChange: (value: string | null) => void;
  onEndChange: (value: string | null) => void;
  onStartTimeChange: (value: string | null) => void;
  onEndTimeChange: (value: string | null) => void;
}
type DateDueTone = "normal" | "near" | "overdue";

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const TIMELINE_DAY_WIDTH = 74;

function timelineDayWidth(panel: HTMLElement | null) {
  return panel?.querySelector(".timeline-day-head")?.getBoundingClientRect().width || TIMELINE_DAY_WIDTH;
}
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

function formatKanbanDeadline(task: TaskRecord): string {
  const { end } = getTaskSchedule(task);
  return end ? end.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }) : "No due day";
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

  return endTimeValue ? `${dayLabel} · ${endTimeValue.slice(0, 5)}` : dayLabel;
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
  endTimeValue,
  onStartChange,
  onEndChange,
  onStartTimeChange,
  onEndTimeChange
}: DateRangeEditorProps) {
  const t = useUiText();
  const [draft, setDraft] = useState<{ start: string | null; end: string | null; endTime: string | null } | null>(null);

  const dialog = useRef<HTMLDialogElement>(null);
  const isOpen = draft !== null;

  useEffect(() => {
    const popup = dialog.current;
    if (isOpen && popup && !popup.open) popup.showModal();
    if (!isOpen && popup?.open) popup.close();
  }, [isOpen]);

  function saveDates() {
    if (!draft) return;
    onStartChange(draft.start);
    onEndChange(draft.end);
    if (!draft.start) onStartTimeChange(null);
    onEndTimeChange(draft.end ? draft.endTime : null);
    setDraft(null);
  }

  const dueTone = getDueTone(endValue, endTimeValue);
  const summary = endValue ? formatDueSummary(endValue, endTimeValue) : t("No due date");

  return (
    <div className="date-range-editor" role="group" aria-label={label}>
      <div className="date-range-editor-head">
        <span>{t(label)}</span>
        <button
          type="button"
          className="date-range-clear"
          onClick={() => setDraft({ start: null, end: null, endTime: null })}
        >
          Clear
        </button>
      </div>
      <button
        type="button"
        className={`date-range-summary ${dueTone !== "normal" ? `date-range-summary-${dueTone}` : ""}`}
        onClick={() => setDraft({ start: startValue, end: endValue, endTime: endTimeValue })}
        aria-haspopup="dialog"
      >
        <span className="date-range-summary-value">{summary}</span>
      </button>
      <dialog {...{ closedby: "any" }} ref={dialog} className="modal-content task-date-dialog" aria-label={t(label)}
        onClose={(event) => { if (!event.currentTarget.open) setDraft(null); }}>
        {draft && <>
          <header className="modal-topbar"><h3>{t(label)}</h3></header>
          <div className="date-range-editor-grid">
            <label>
              <UiText id="Due Start" />
              <input
                type="date"
                value={draft.start?.slice(0, 10) ?? ""}
                onChange={(event) => setDraft({ ...draft, start: event.target.value || null })}
                aria-label="Due start day"
              />
            </label>
            <label>
              <UiText id="Due End" />
              <input
                type="date"
                value={draft.end?.slice(0, 10) ?? ""}
                onChange={(event) => setDraft({ ...draft, end: event.target.value || null })}
                aria-label="Due end day"
              />
            </label>
            <label>
              <UiText id="Due Hour" />
              <input
                type="time"
                value={draft.endTime ?? ""}
                onChange={(event) => setDraft({ ...draft, endTime: event.target.value || null })}
                aria-label="Due end hour"
              />
            </label>
          </div>
          <div className="inline-actions date-range-actions">
            <button type="button" className="ghost-btn" onClick={() => setDraft(null)}><UiText id="Cancel" /></button>
            <button type="button" className="primary-btn" onClick={saveDates}><UiText id="Save" /></button>
          </div>
        </>}
      </dialog>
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
      <option value=""><UiText id="No linked job" /></option>
      {value && !available.some((job) => job.id === value) && <option value={value}>{jobDisplayId(value)}</option>}
      {available.map((job) => <option value={job.id} key={job.id}>
        {job.name} · {jobDisplayId(job)}{job.status === "archived" ? " · Đã lưu trữ" : ""}
      </option>)}
    </select>
  </label>;
}

interface TodosPageProps {
  scope?: "all" | "mine";
  board?: TaskBoard;
  boards: TaskBoard[];
  navigation?: React.ReactNode;
  boardSettings?: React.ReactNode;
}

export function TodosPage({ scope = "all", board, boards, navigation, boardSettings }: TodosPageProps) {
  const [tasksExpanded, setTasksExpanded] = useState(true);
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedTaskId = searchParams.get("task");
  const [listSort, setListSort] = useState<{ column: TaskSortColumn; direction: 1 | -1 } | null>(null);
  const t = useUiText();
  const { user } = useAuth();
  const kanbanStorageKey = `mighty-stone:kanban:collapsed:${user?.uid ?? "guest"}`;
  const [collapsedColumns, setCollapsedColumns] = useState(() => readCollapsedKanbanColumns(kanbanStorageKey));

  useEffect(() => {
    setCollapsedColumns(readCollapsedKanbanColumns(kanbanStorageKey));
  }, [kanbanStorageKey]);

  function toggleKanbanColumn(status: TaskStatus) {
    const next = collapsedColumns.includes(status)
      ? collapsedColumns.filter((column) => column !== status)
      : [...collapsedColumns, status];
    setCollapsedColumns(next);
    try {
      localStorage.setItem(kanbanStorageKey, JSON.stringify(next));
    } catch {
      // Keep the current view usable if the browser blocks local storage.
    }
  }
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const boardId = board?.id;
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [createJobId, setCreateJobId] = useState("");
  const [createJobQuery, setCreateJobQuery] = useState("");
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const createJobCandidates = showCreateJobCandidates();

  function showCreateJobCandidates() {
    if (createJobId || !createJobQuery.trim()) return [];
    const available = jobs.filter((job) => job.status === "active" && (!board || board.jobIds.includes(job.id)));
    const matches = suggestNames(createJobQuery, available.map((job) => ({
      id: job.id, name: job.name, context: jobDisplayId(job)
    })));
    const keyword = createJobQuery.trim().toLowerCase();
    const byCode = available.filter((job) => jobDisplayId(job).toLowerCase().includes(keyword));
    return [...new Set([...byCode.map((job) => job.id), ...matches.map((job) => job.id)])]
      .slice(0, 5).flatMap((id) => available.filter((job) => job.id === id));
  }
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
  const [dropPosition, setDropPosition] = useState<{ id: string; after: boolean } | null>(null);
  const [manualOrders, setManualOrders] = useState<Partial<Record<ReorderView, { context: string; ids: string[] }>>>({});
  const filterContext = JSON.stringify([user?.uid, scope, boardId, searchTerm, statusFilter, priorityFilter, dueDayFilter]);
  const listContext = JSON.stringify([filterContext, listSort]);

  useEffect(() => {
    setManualOrders((previous) => ({ list: previous.list?.context === listContext ? previous.list : undefined,
      kanban: previous.kanban?.context === filterContext ? previous.kanban : undefined }));
  }, [filterContext, listContext]);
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
  const [savedDetails, setSavedDetails] = useState(false);
  const savedTaskRef = useRef<TaskRecord | null>(null);

  const [comments, setComments] = useState<TaskCommentRecord[]>([]);
  const [commentBody, setCommentBody] = useState("");
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const commentListRef = useRef<HTMLDivElement | null>(null);
  const taskDetailMenuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!showDetailModal) return;
    function closeMenuOnOutsideClick(event: PointerEvent) {
      const menu = taskDetailMenuRef.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) {
        menu.open = false;
      }
    }
    document.addEventListener("pointerdown", closeMenuOnOutsideClick, true);
    return () => document.removeEventListener("pointerdown", closeMenuOnOutsideClick, true);
  }, [showDetailModal]);
  const [userAvatarMap, setUserAvatarMap] = useState<Record<string, UserAvatarProfile>>({});
  const [detailAssigneeQuery, setDetailAssigneeQuery] = useState("");
  const [isDetailAssigneePickerOpen, setIsDetailAssigneePickerOpen] = useState(false);

  useEffect(() => subscribeJobs(setJobs, () => setJobsError("Không tải được danh mục job.")), []);
  const jobsById = useMemo(() => new Map(jobs.map((job) => [job.id, job])), [jobs]);
  const taskTitle = useCallback((task: TaskRecord) =>
    task.title.trim() || (task.jobId ? jobsById.get(task.jobId)?.name || jobDisplayId(task.jobId) : ""), [jobsById]);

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
      const matchesScope = scope === "mine"
        ? taskAssigneeUids.includes(user?.uid ?? "")
        : !task.personal && (!board || task.boardId === board.id);
      const keyword = searchTerm.trim().toLowerCase();
      const matchesKeyword =
        keyword.length === 0 ||
        taskTitle(task).toLowerCase().includes(keyword) || (task.jobId ?? "").toLowerCase().includes(keyword) ||
        (task.jobId ? (jobsById.get(task.jobId)?.code?.toLowerCase().includes(keyword) || jobsById.get(task.jobId)?.name.toLowerCase().includes(keyword)) : false) ||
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
  }, [tasks, scope, board, user?.uid, searchTerm, statusFilter, priorityFilter, dueDayFilter, taskTitle, jobsById]);

  const kanbanOrder = manualOrders.kanban?.context === filterContext ? manualOrders.kanban : undefined;
  const kanbanColumns = useMemo(() => {
    const orderedTasks = kanbanOrder ? applyTaskOrder(filteredTasks, kanbanOrder.ids, (task) => task.id) : filteredTasks;
    return statuses.map((statusKey) => ({
      key: statusKey,
      label: formatStatusLabel(statusKey),
      tasks: orderedTasks.filter((task) => task.status === statusKey)
    }));
  }, [filteredTasks, kanbanOrder, t]);

  const timelineModel = useMemo(() => {
    const dayCount = 21;
    const rangeStart = startOfWeekMonday(timelineAnchorDate);
    const rangeEnd = addDays(rangeStart, dayCount - 1);
    const days = Array.from({ length: dayCount }, (_, index) => addDays(rangeStart, index));

    const lanes = new Map<TimelineLaneKey, TaskRecord[]>();
    for (const task of filteredTasks) {
      const lane = lanes.get(task.status) ?? [];
      lane.push(task);
      lanes.set(task.status, lane);
    }

    const laneOrder = statuses.map((key) => ({
      key,
      label: t(statusLabels[key]),
      subtitle: key === "done" ? t("Completed tasks") : key === "canceled" ? t("Canceled tasks") : t(statusLabels[key])
    }));

    const barsByLane = new Map<TimelineLaneKey, TimelineEventBar[]>();

    laneOrder.forEach(({ key }) => {
      const bars: TimelineEventBar[] = [];
      barsByLane.set(key, bars);
      const tasksByLane = [...(lanes.get(key) ?? [])].sort((left, right) => {
        const leftSchedule = getTaskSchedule(left);
        const rightSchedule = getTaskSchedule(right);
        const leftDue = leftSchedule.start ?? leftSchedule.end;
        const rightDue = rightSchedule.start ?? rightSchedule.end;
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

      const rowEnds: number[] = [];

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
          rowIndex = rowEnds.length;
        }
        rowEnds[rowIndex] = endIndex;

        bars.push({
          task,
          startIndex,
          span,
          rowIndex,
          showsDeadline: schedule.end !== null && endDate.getTime() <= rangeEnd.getTime()
        });
      });
    });

    return {
      days,
      laneOrder,
      lanes,
      barsByLane,
      laneHeights: new Map(laneOrder.map(({ key }) => [
        key, Math.max(TIMELINE_ROW_HEIGHT, (barsByLane.get(key) ?? []).reduce(
          (height, bar) => Math.max(height, (bar.rowIndex + 1) * (TIMELINE_ROW_HEIGHT / 2)), 0
        ))
      ])),
      monthLabel: timelineAnchorDate.toLocaleDateString(undefined, {
        month: "long",
        year: "numeric"
      })
    };
  }, [filteredTasks, timelineAnchorDate, taskTitle, t]);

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
      (todayIndex + 0.5) * timelineDayWidth(panel) - panel.clientWidth / 2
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
      scope,
      (records) => {
        setTasks(records);
        setLoading(false);
      },
      (err) => {
        setError(`Could not load tasks: ${String(err)}`);
        setLoading(false);
      },
      boardId
    );

    return unsubscribe;
  }, [user, boardId, scope]);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "taskAssigneeProfiles"),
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
      setCreateJobQuery("");
      setDescription("");
      setAssigneeUidsInput(scope === "mine" && user?.uid ? [user.uid] : []);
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
  }, [showCreateModal, scope, user?.uid]);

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
      commentListRef.current.scrollTop = 0;
    }
  }, [comments[0]?.id]);

  const onSubmitComment = useCallback(async () => {
    if (!user || !selectedTask || !commentBody.trim()) {
      return;
    }

    const trimmedBody = commentBody.trim();
    setIsSubmittingComment(true);
    setCommentError(null);
    try {
      const createdId = await addTaskComment(selectedTask.id, user.uid, trimmedBody);
      const mentionEmails = new Set([...trimmedBody.matchAll(/(?:^|\s)@([^\s]+@[^\s]+)/g)]
        .map((match) => match[1].replace(/[.,!?;:]+$/, "").toLowerCase()));
      if (!selectedTask.personal && board?.visibility !== "private") {
        const mentioned = Object.values(userAvatarMap).filter((profile) =>
          profile.uid !== user.uid && mentionEmails.has(profile.email.toLowerCase()));
        void Promise.all(mentioned.map((profile) => createNotification({
          recipientUid: profile.uid, type: "mention", title: "You were mentioned",
          message: selectedTask.boardId ? "Mở Mighty-Tasks để xem chi tiết." : selectedTask.title.slice(0, 500),
          entityType: "task", entityId: selectedTask.id, commentId: createdId
        }))).catch(() => setCommentError("Đã đăng bình luận, nhưng chưa gửi được một số thông báo nhắc tên."));
      }
      setComments((prev) => {
        if (prev.some((item) => item.id === createdId)) {
          return prev;
        }

        return [
          {
            id: createdId,
            taskId: selectedTask.id,
            authorUid: user.uid,
            body: trimmedBody,
            createdAt: new Date().toISOString()
          },
          ...prev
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
  }, [user, selectedTask, commentBody, userAvatarMap, board?.visibility]);

  function formatStatusLabel(value: TaskStatus) {
    return t(statusLabels[value]);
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

  function formatTaskDueDayLabel(task: TaskRecord, includeYear = false) {
    const schedule = getTaskSchedule(task);
    if (!schedule.start || !schedule.end) {
      return "No due day";
    }

    const startLabel = schedule.start.toLocaleDateString(undefined, {
      year: includeYear ? "numeric" : undefined,
      month: "short",
      day: "2-digit"
    });
    const endLabel = schedule.end.toLocaleDateString(undefined, {
      year: includeYear ? "numeric" : undefined,
      month: "short",
      day: "2-digit"
    });

    return schedule.start.getTime() === schedule.end.getTime() ? endLabel : `${startLabel} - ${endLabel}`;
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

  function taskSortValue(task: TaskRecord, column: TaskSortColumn, rowNumber: number) {
    switch (column) {
      case "#": return rowNumber;
      case "Task": return taskTitle(task) || null;
      case "Status": return statuses.indexOf(task.status);
      case "Priority": return priorities.indexOf(task.priority);
      case "Due Day": return getTaskSchedule(task).end?.getTime() ?? null;
      case "Assignee": {
        const uid = getTaskAssigneeUids(task)[0];
        if (!uid) return null;
        return (uid === user?.uid ? user?.displayName : userAvatarMap[uid]?.displayName) || null;
      }
    }
  }

  let listTasks = taskViewMode === "list" ? filteredTasks.map((task, index) => ({ task, rowNumber: index + 1 })) : [];
  if (listSort) {
    listTasks.sort((left, right) => {
      const a = taskSortValue(left.task, listSort.column, left.rowNumber);
      const b = taskSortValue(right.task, listSort.column, right.rowNumber);
      if (a === null || b === null) return Number(a === null) - Number(b === null);
      const order = typeof a === "number" && typeof b === "number"
        ? a - b
        : String(a).localeCompare(String(b), "vi", { sensitivity: "base", numeric: true });
      return order * listSort.direction;
    });
  }
  if (manualOrders.list?.context === listContext) {
    listTasks = applyTaskOrder(listTasks, manualOrders.list.ids, ({ task }) => task.id);
  }

  function getAssigneeSearchResults(query: string): UserAvatarProfile[] {
    const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
    const needle = normalize(query.trim().replace(/^@/, ""));
    const users = Object.values(userAvatarMap).filter((profile) =>
      board?.visibility !== "private" || board.memberUids.includes(profile.uid));

    if (!needle) {
      return users.slice(0, 8);
    }

    return users
      .filter((item) => {
        return (
          normalize(item.displayName).includes(needle) ||
          item.email.toLowerCase().includes(needle) ||
          item.uid.toLowerCase().includes(needle)
        );
      })
      .slice(0, 8);
  }

  const mentionDraft = selectedTask?.personal || board?.visibility === "private" ? null : commentBody.match(/(?:^|\s)@([^\s]*)$/);
  const mentionOptions = mentionDraft
    ? getAssigneeSearchResults(mentionDraft[1]).filter((profile) => profile.email && profile.uid !== user?.uid)
    : [];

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

  async function resolveTaskJob(name: string, uid: string, targetBoard?: TaskBoard) {
    const existing = jobs.find((job) => job.status === "active" && exactName(job.name) === exactName(name));
    if (targetBoard && !targetBoard.jobIds.includes(existing?.id ?? "") && targetBoard.jobIds.length >= 100) {
      throw new Error("Trang con đã đủ 100 job.");
    }
    const id = existing?.id ?? await saveJob({ name, customer: "", receivedDate: "", phase: "contact" }, uid);
    if (targetBoard && !targetBoard.jobIds.includes(id)) await addJobToTaskBoard(targetBoard.id, id);
    return id;
  }

  async function onCreateTask() {
    if (!user) {
      setError("User not authenticated");
      return;
    }

    const job = createJobId ? jobsById.get(createJobId) : undefined;
    if (!title.trim() || (createJobId && (job?.status !== "active" || (board && !board.jobIds.includes(createJobId))))) {
      setError("Nhập tên task và chọn job đang hoạt động nếu cần liên kết.");
      return;
    }
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const normalizedAssigneeUids = normalizeAssigneeUids(
      scope === "mine" || assigneeUidsInput.length === 0 ? [user.uid] : assigneeUidsInput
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

    try {
      let jobId = job?.id ?? null;
      const enteredJobName = createJobQuery.trim();
      const canAddJob = scope !== "mine" && canReadFinance(user);
      if (!jobId && enteredJobName && canAddJob) {
        jobId = await resolveTaskJob(enteredJobName, user.uid, board).catch(() => null);
      }
      const createdId = await createTask({
        title: trimmedTitle,
        personal: scope === "mine",
        boardId: board?.id,
        jobId,
        proposedJobName: !jobId && enteredJobName ? enteredJobName : undefined,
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

      handleCloseCreateModal();
      if (board?.visibility !== "private") normalizedAssigneeUids
        .filter((uid) => uid !== user.uid)
        .forEach((recipientUid) => {
          void createNotification({
            recipientUid,
            type: "task",
            title: "New task assigned",
            message: board ? "Mở Mighty-Tasks để xem chi tiết." : trimmedTitle.slice(0, 500),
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
    const draft = {
      ...task,
      title: taskTitle(task),
      assigneeUids: normalizedAssigneeUids,
      assigneeUid: normalizedAssigneeUids[0] ?? null,
      dueStartTime: task.dueStartTime ?? null,
      dueEndTime: task.dueEndTime ?? null
    };
    savedTaskRef.current = draft;
    setSavedDetails(false);
    setSelectedTask(draft);
    setDetailAssigneeQuery("");
    setIsDetailAssigneePickerOpen(false);
    setShowDetailModal(true);
  }

  useEffect(() => {
    if (!linkedTaskId) return;
    const task = tasks.find((item) => item.id === linkedTaskId && (!item.personal || item.reporterUid === user?.uid));
    if (!task) return;
    handleTaskClick(task);
    setSearchParams((params) => {
      const next = new URLSearchParams(params);
      next.delete("task");
      return next;
    }, { replace: true });
  }, [linkedTaskId, tasks, user?.uid, setSearchParams]);

  function dismissDetailModal() {
    setShowDetailModal(false);
    setSelectedTask(null);
  }

  function closeDetailModal() {
    if (isSavingDetails) return;
    if (selectedTask && Object.keys(detailChanges(selectedTask)).length &&
        !window.confirm("Đóng task và bỏ các thay đổi chưa lưu?")) return;
    dismissDetailModal();
  }

  async function onReviewScore(revoke = false) {
    if (!selectedTask || !isCeo(user) || isSavingDetails || (selectedTask.personal && !revoke)) return;
    const score = selectedTask.score;
    if (!revoke && (score == null || !Number.isInteger(score) || score < 1 || score > 5)) {
      setError("Nhập điểm nguyên từ 1 đến 5 trước khi duyệt.");
      return;
    }
    const changes = detailChanges(selectedTask);
    if (Object.keys(changes).some((field) => field !== "score")) {
      setError("Bấm Save để lưu thay đổi trước khi duyệt.");
      return;
    }
    const savedTask = savedTaskRef.current;
    if (!savedTask || savedTask.id !== selectedTask.id) return;
    setError(null);
    setIsSavingDetails(true);
    try {
      await reviewTaskScore(savedTask, revoke ? null : score ?? null);
      savedTaskRef.current = { ...savedTask, status: revoke ? "review" : "done", scoreApproved: !revoke, score: revoke ? savedTask.score : score };
      setSelectedTask((task) => task?.id === savedTask.id ? {
        ...task,
        status: revoke ? "review" : "done",
        scoreApproved: !revoke,
      } : task);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không cập nhật được điểm task.");
    } finally {
      setIsSavingDetails(false);
    }
  }

  function detailFields(task: TaskRecord) {
    const range = normalizeDateRange(task.dueStartDate ?? task.dueDate, task.dueEndDate ?? task.dueDate);
    const assignees = getTaskAssigneeUids(task);
    return {
      title: task.title.trim(), jobId: task.jobId ?? null, description: task.description.trim(),
      assigneeUid: assignees[0] ?? null, assigneeUids: assignees,
      status: task.status, priority: task.priority, dueStartDate: range.start, dueEndDate: range.end,
      dueStartTime: task.dueStartTime ?? null, dueEndTime: task.dueEndTime ?? null, dueDate: range.end,
      ...(isCeo(user) && !task.personal && !task.scoreApproved ? { score: task.score ?? null } : {})
    };
  }

  function detailChanges(draft: TaskRecord) {
    const saved = savedTaskRef.current;
    if (!saved || saved.id !== draft.id) return {};
    const before = detailFields(saved);
    const after = detailFields(draft);
    return Object.fromEntries(Object.entries(after).filter(([key, value]) =>
      JSON.stringify(value) !== JSON.stringify(before[key as keyof typeof before])));
  }

  async function saveTaskDetails(draft: TaskRecord) {
    if (isSavingDetails) return;
    const changes = detailChanges(draft);
    if (!Object.keys(changes).length) return;
    const fields = detailFields(draft);
    if (!fields.title) {
      setError("Nhập tên task trước khi lưu.");
      return;
    }
    if (fields.score != null && (!Number.isInteger(fields.score) || fields.score < 1 || fields.score > 5)) {
      setError("Điểm task phải là số nguyên từ 1 đến 5.");
      return;
    }

    setIsSavingDetails(true);
    setError(null);
    try {
      await updateTaskDetails(draft.id, changes);
      const taskBoard = boards.find((item) => item.id === draft.boardId);
      if (!draft.personal && taskBoard?.visibility !== "private" &&
          fields.assigneeUid && fields.assigneeUid !== user?.uid && "assigneeUid" in changes) {
        void createNotification({
          recipientUid: fields.assigneeUid, type: "task", title: "New task assigned",
          message: draft.boardId ? "Mở Mighty-Tasks để xem chi tiết." : fields.title.slice(0, 500),
          entityType: "task", entityId: draft.id
        }).catch((error) => console.warn("Could not notify task assignee:", error));
      }
      savedTaskRef.current = { ...draft, score: fields.score === undefined ? savedTaskRef.current?.score : fields.score };
      setSavedDetails(true);
    } catch (error) {
      console.error(error);
      setError("Chưa lưu được thay đổi. Bấm Save để thử lại.");
    } finally {
      setIsSavingDetails(false);
    }
  }

  async function linkProposedTaskJob(task: TaskRecord) {
    if (!user || !canReadFinance(user) || !task.proposedJobName || task.personal || isSavingDetails) return;
    setIsSavingDetails(true);
    setError(null);
    try {
      const targetBoard = boards.find((item) => item.id === task.boardId);
      if (task.boardId && !targetBoard) throw new Error("Chưa tải được trang con của task.");
      const jobId = await resolveTaskJob(task.proposedJobName, user.uid, targetBoard);
      await updateTaskDetails(task.id, { jobId });
      if (savedTaskRef.current?.id === task.id) savedTaskRef.current = { ...savedTaskRef.current, jobId };
      setSelectedTask((current) => current?.id === task.id ? { ...current, jobId } : current);
      setSavedDetails(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể thêm job vào danh mục.");
    } finally {
      setIsSavingDetails(false);
    }
  }

  async function onDeleteTask(task: TaskRecord) {
    if (isSavingDetails || task.scoreApproved || !window.confirm(`Xóa task “${task.title}”?`)) return;
    setIsSavingDetails(true);
    try {
      await deleteTask(task.id);
      dismissDetailModal();
    } catch (err) {
      console.error(err);
      setError("Không xóa được task.");
    } finally {
      setIsSavingDetails(false);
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
      const shiftDays = Math.round((event.clientX - timelineResize.pointerStartX) / timelineDayWidth(timelineCalendarPanelRef.current));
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

      const shiftDays = Math.round((event.clientX - timelineMove.pointerStartX) / timelineDayWidth(timelineCalendarPanelRef.current));
      const nextStart = addDays(originalStart, shiftDays);
      const nextEnd = addDays(originalEnd, shiftDays);
      const normalized = normalizeDateRange(formatDateInput(nextStart), formatDateInput(nextEnd));

      let nextStatus = timelineMove.originalStatus;
      const panel = timelineCalendarPanelRef.current;
      if (panel) {
        const tracks = Array.from(panel.querySelectorAll(".timeline-row-track"));
        const index = tracks.findIndex((track) => event.clientY < track.getBoundingClientRect().bottom);
        nextStatus = timelineModel.laneOrder[index < 0 ? tracks.length - 1 : index]?.key ?? timelineMove.originalStatus;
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

  function startTaskDrag(event: DragEvent<HTMLButtonElement>, taskId: string) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", taskId);
    setDraggingTaskId(taskId);
  }

  function endTaskDrag() {
    setDraggingTaskId(null);
    setDragOverStatus(null);
    setDropPosition(null);
  }

  function isAfterDropMidpoint(event: DragEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientY >= bounds.top + bounds.height / 2;
  }

  function markTaskDrop(event: DragEvent<HTMLElement>, id: string) {
    if (!draggingTaskId) return;
    event.preventDefault();
    event.stopPropagation();
    if (draggingTaskId === id) {
      setDropPosition(null);
      return;
    }
    event.dataTransfer.dropEffect = "move";
    const after = isAfterDropMidpoint(event);
    setDropPosition((previous) => previous?.id === id && previous.after === after ? previous : { id, after });
  }

  function reorderTasks(view: ReorderView, visibleIds: string[], draggedId: string, target?: { id: string; after: boolean }) {
    if (draggedId === target?.id) return;
    const ids = visibleIds.filter((id) => id !== draggedId);
    const targetIndex = target ? ids.indexOf(target.id) : -1;
    ids.splice(targetIndex < 0 ? ids.length : targetIndex + Number(target?.after), 0, draggedId);
    setManualOrders((previous) => ({
      ...previous,
      [view]: { context: view === "list" ? listContext : filterContext, ids }
    }));
  }

  async function onKanbanDrop(targetStatus: TaskStatus, target?: { id: string; after: boolean }) {
    if (!draggingTaskId) {
      return;
    }

    const taskToMove = tasks.find((task) => task.id === draggingTaskId);
    endTaskDrag();
    if (!taskToMove) return;
    const visibleIds = kanbanColumns.flatMap((column) => column.tasks.map((task) => task.id));
    if (taskToMove.status === targetStatus) {
      reorderTasks("kanban", visibleIds, draggingTaskId, target);
      return;
    }
    if (taskToMove.scoreApproved) return;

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
      reorderTasks("kanban", visibleIds, draggingTaskId, target);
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
    }
  }

  return (
    <div className="stack-gap">
      <div className={navigation ? "panel todo-menu-panel todo-board-toolbar" : "panel todo-menu-panel"}>
        <div className="todo-function-menu">
          {navigation ?? <h2>{scope === "mine" ? "My Task" : board?.name ?? "Mighty-Tasks"}</h2>}
          <div className={boardSettings ? "todo-menu-actions has-board-settings" : "todo-menu-actions"}>
            <button type="button" className="primary-btn" onClick={handleOpenCreateModal}>
              + Create Task
            </button>
            <label className="todo-filter-field">
              <span className="todo-filter-label"><UiText id="Status" /></span>
              <select
                className="todo-filter-select"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as "all" | TaskStatus)}
              >
                <option value="all"><UiText id="All" /></option>
                {statuses.map((item) => (
                  <option key={item} value={item}>
                    {formatStatusLabel(item)}
                  </option>
                ))}
              </select>
            </label>
            <label className="todo-filter-field">
              <span className="todo-filter-label"><UiText id="Priority" /></span>
              <select
                className="todo-filter-select"
                value={priorityFilter}
                onChange={(event) => setPriorityFilter(event.target.value as "all" | TaskPriority)}
              >
                <option value="all"><UiText id="All" /></option>
                {priorities.map((item) => (
                  <option key={item} value={item}>
                    {t(item)}
                  </option>
                ))}
              </select>
            </label>
            <label className="todo-filter-field">
              <span className="todo-filter-label"><UiText id="Due Day" /></span>
              <select
                className="todo-filter-select"
                value={dueDayFilter}
                onChange={(event) => setDueDayFilter(event.target.value as DueDayFilter)}
              >
                <option value="all"><UiText id="All" /></option>
                <option value="today"><UiText id="Today" /></option>
                <option value="overdue"><UiText id="Overdue" /></option>
                <option value="next_7_days"><UiText id="Next 7 days" /></option>
                <option value="no_due_date"><UiText id="No due day" /></option>
              </select>
            </label>
            {boardSettings}
          </div>
        </div>
      </div>

      <div className="panel todo-results-panel">
        <div className="todo-results-toolbar">
          <h3><button type="button" className="task-section-toggle" aria-expanded={tasksExpanded}
            onClick={() => setTasksExpanded((expanded) => !expanded)}>
            <span aria-hidden="true">{tasksExpanded ? "▾" : "▸"}</span> Tasks ({filteredTasks.length})
          </button></h3>
        {tasksExpanded && <>
        <div className="todo-view-switch" role="tablist" aria-label="Task view mode">
          <button
            type="button"
            className={taskViewMode === "list" ? "todo-view-btn todo-view-btn-active" : "todo-view-btn"}
            onClick={() => setTaskViewMode("list")}
          >
            <UiText id="List" />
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
            <UiText id="Timeline" />
          </button>
        </div>

        <div className="form-grid tasks-search">
          <SearchInput
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder={t("Search by task title or description")}
          />
        </div>
        </>}

        </div>
        {tasksExpanded && <>
        {loading && <p><UiText id="Loading tasks..." /></p>}
        {error && <p className="error-text">{error}</p>}
        {!loading && filteredTasks.length === 0 ? <p><UiText id="No tasks found." /></p> : null}

        {taskViewMode === "list" && (
          <div className="tasks-table">
            <div className="tasks-table-header">
              {sortableTaskColumns.map((column) => {
                const active = listSort?.column === column;
                return <button key={column} type="button" className="tasks-sort-button"
                  aria-pressed={active} aria-label={column === "#" ? "Số thứ tự" : undefined}
                  onClick={() => setListSort((previous) => ({
                    column,
                    direction: previous?.column === column && previous.direction === 1 ? -1 : 1
                  }))}>
                  <span className="tasks-sort-icon">
                    <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor"
                      strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M6 2v8" />
                      {(!active || listSort.direction === 1) && <path d="m3.75 4.25 2.25-2.25 2.25 2.25" />}
                      {(!active || listSort.direction === -1) && <path d="m3.75 7.75 2.25 2.25 2.25-2.25" />}
                    </svg>
                  </span>
                  {column === "#" ? "#" : <UiText id={column} />}
                </button>;
              })}
            </div>
            <div className="tasks-table-body">
              {listTasks.map(({ task, rowNumber }) => {
                const assignees = resolveAssigneeProfiles(getTaskAssigneeUids(task));

                return (
                  <div
                    key={task.id}
                    className="task-drop-target"
                    data-drop-position={dropPosition?.id === task.id ? (dropPosition.after ? "after" : "before") : undefined}
                    onDragOver={(event) => markTaskDrop(event, task.id)}
                    onDrop={(event) => {
                      if (!draggingTaskId) return;
                      event.preventDefault();
                      reorderTasks("list", listTasks.map(({ task }) => task.id), draggingTaskId,
                        { id: task.id, after: isAfterDropMidpoint(event) });
                      endTaskDrag();
                    }}
                  >
                    <button type="button" className="tasks-table-row" draggable
                      onDragStart={(event) => startTaskDrag(event, task.id)}
                      onDragEnd={endTaskDrag}
                      onClick={() => handleTaskClick(task)}>
                      <span className="tasks-cell-index">{rowNumber}</span>
                      <span className="tasks-cell-title">
                        <strong>{taskTitle(task)}</strong>
                        <small>{formatDescriptionPreview(task.description)}</small>
                      </span>
                      <span className={`tasks-pill tasks-pill-status tasks-pill-status-${task.status}`}>
                        {formatStatusLabel(task.status)}
                      </span>
                      <span className={`tasks-pill tasks-pill-priority tasks-pill-priority-${task.priority}`}>
                        {t(task.priority)}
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
                  </div>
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
                data-collapsed={collapsedColumns.includes(column.key)}
                className={
                  dragOverStatus === column.key ? "kanban-column kanban-column-drop-active" : "kanban-column"
                }
                onDragOver={(event) => {
                  if (!draggingTaskId) return;
                  event.preventDefault();
                  setDragOverStatus(column.key);
                  setDropPosition(null);
                }}
                onDragEnter={(event) => {
                  if (!draggingTaskId) return;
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
                <button type="button" className="kanban-column-header task-section-toggle"
                  aria-expanded={!collapsedColumns.includes(column.key)}
                  onClick={() => toggleKanbanColumn(column.key)}>
                  <span aria-hidden="true">{collapsedColumns.includes(column.key) ? "▸" : "◂"}</span>
                  <strong>{column.label}</strong>
                  <span>{column.tasks.length}</span>
                </button>
                {!collapsedColumns.includes(column.key) && <div className="kanban-column-list">
                  {column.tasks.length === 0 ? <p className="muted"><UiText id="No tasks" /></p> : null}
                  {column.tasks.map((task) => {
                    const assignees = resolveAssigneeProfiles(getTaskAssigneeUids(task));

                    return (
                      <div
                        key={task.id}
                        className="task-drop-target"
                        data-drop-position={dropPosition?.id === task.id ? (dropPosition.after ? "after" : "before") : undefined}
                        onDragOver={(event) => markTaskDrop(event, task.id)}
                        onDrop={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          void onKanbanDrop(column.key, { id: task.id, after: isAfterDropMidpoint(event) });
                        }}
                      >
                        <button type="button" className="kanban-card" draggable
                          onDragStart={(event) => startTaskDrag(event, task.id)}
                          onDragEnd={endTaskDrag}
                          onClick={() => handleTaskClick(task)}>
                          <strong>{taskTitle(task)}</strong>
                          <small>{formatDescriptionPreview(task.description)}</small>
                          <div className="kanban-card-meta">
                            <span className={`tasks-pill tasks-pill-priority tasks-pill-priority-${task.priority}`}>
                              {t(task.priority)}
                            </span>
                            <span className={`tasks-cell-due-day tasks-cell-due-day-${getTaskDueTone(task)}`}>
                              {t(formatKanbanDeadline(task))}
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
                      </div>
                    );
                  })}
                </div>}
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
                  <UiText id="Today" />
                </button>
              </div>
              <div className="timeline-toolbar-right">
                <span className="timeline-view-chip timeline-view-chip-active"><UiText id="Week" /></span>
                <span className="timeline-view-chip"><UiText id="List" /></span>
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
                  <div key={lane.key} className="timeline-lane-label-row" data-status={lane.key} style={{ height: timelineModel.laneHeights.get(lane.key) }}>
                    <div className="timeline-lane-label-main">{lane.label}</div>
                    <div className="timeline-lane-subline">
                      ({timelineModel.lanes.get(lane.key)?.length ?? 0}) {lane.subtitle}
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
                    <div key={lane.key} className="timeline-row-track" style={{ height: timelineModel.laneHeights.get(lane.key) }}>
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
                      {(timelineModel.barsByLane.get(lane.key) ?? []).map((bar) => (
                        <button
                          key={bar.task.id}
                          type="button"
                          data-status={lane.key}
                          className={[
                            "timeline-event-bar",
                            bar.showsDeadline ? "timeline-event-bar-deadline" : "",
                            timelineMove?.taskId === bar.task.id ? "timeline-event-bar-moving" : ""
                          ]
                            .filter(Boolean)
                            .join(" ")}
                          style={{
                            top: 7 + bar.rowIndex * (TIMELINE_ROW_HEIGHT / 2),
                            left: `calc(${100 * bar.startIndex / timelineModel.days.length}% + 4px)`,
                            width: `calc(${100 * bar.span / timelineModel.days.length}% - 8px)`,
                            backgroundImage: bar.showsDeadline
                              ? `linear-gradient(to right, transparent ${100 - 100 / bar.span}%, var(--timeline-deadline) ${100 - 75 / bar.span}%, var(--timeline-deadline-soft) 100%)`
                              : undefined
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
                          title={`${taskTitle(bar.task)} • ${formatTaskDueDayLabel(bar.task, true)}`}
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
        </>}
      </div>

      {showCreateModal && (
        <div className="modal-overlay" onClick={handleCloseCreateModal}>
          <div className="modal-content create-task-modal" onClick={(e) => e.stopPropagation()}>
            <h2><UiText id="Create New Task" /></h2>
            {error && <p className="error-text">{error}</p>}
            <form className="form-grid" onSubmit={handleCreateSubmit}>
              <div className="tasks-assignee-picker task-job-picker">
                <label>Job
                  <SearchInput value={createJobQuery} maxLength={120} placeholder="Tìm theo tên hoặc mã job"
                    onChange={(event) => { setCreateJobQuery(event.target.value); setCreateJobId(""); }} />
                </label>
                {!createJobId && createJobQuery.trim() && <div className="tasks-assignee-suggestions">
                  {createJobCandidates.length === 0 && <div className="tasks-assignee-suggestion-empty">
                    {scope !== "mine" && canReadFinance(user) ? "Tên mới sẽ được thêm vào danh mục khi tạo task." : "Tên mới sẽ được lưu cùng task."}
                  </div>}
                  {createJobCandidates.map((job) => <button key={job.id} type="button" className="tasks-assignee-suggestion"
                    onClick={() => { setCreateJobId(job.id); setCreateJobQuery(job.name); }}>
                    <span className="tasks-assignee-suggestion-text"><strong>{job.name}</strong><small>{jobDisplayId(job)}</small></span>
                  </button>)}
                </div>}
              </div>
              {jobsError && <p className="error-text">{jobsError}</p>}
              <label>Task <input className="task-create-title-input" value={title} onChange={(event) => setTitle(event.target.value)} required /></label>

              <div className="todo-create-inline">
                <div className="todo-assignee-field">
                  <span className="todo-field-label"><UiText id="Assignee" /></span>
                  {assigneeUidsInput.length > 0 ? <div className="tasks-assignee-chip-row">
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
                          disabled={scope === "mine"}
                          aria-label={`Remove ${assignee.label}`}
                        >
                          x
                        </button>
                      </span>
                    ))}
                  </div>
                  : <div className="tasks-assignee-picker">
                    <SearchInput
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
                      placeholder={t("Add assignee by name, email, or UID")}
                    />
                    {isCreateAssigneePickerOpen && (
                      <div className="tasks-assignee-suggestions">
                        {getAssigneeSearchResults(createAssigneeQuery)
                          .filter((option) => !assigneeUidsInput.includes(option.uid))
                          .length === 0 ? (
                          <div className="tasks-assignee-suggestion-empty"><UiText id="No matching account" /></div>
                        ) : (
                          getAssigneeSearchResults(createAssigneeQuery)
                            .filter((option) => !assigneeUidsInput.includes(option.uid))
                            .map((option) => (
                              <button
                                key={option.uid}
                                type="button"
                                className="tasks-assignee-suggestion"
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => {
                                  setAssigneeUidsInput([option.uid]);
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
                  </div>}
                </div>

                <label>
                  <UiText id="Status" />
                  <select value={status} onChange={(event) => setStatus(event.target.value as TaskStatus)}>
                    {statuses.map((item) => (
                      <option key={item} value={item}>
                        {formatStatusLabel(item)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <UiText id="Priority" />
                  <select className="task-priority-field" data-priority={priority} value={priority} onChange={(event) => setPriority(event.target.value as TaskPriority)}>
                    {priorities.map((item) => (
                      <option key={item} value={item}>
                        {t(item)}
                      </option>
                    ))}
                  </select>
                </label>

                <DateRangeEditor
                  label="Dates"
                  startValue={dueStartDateInput || null}
                  endValue={dueEndDateInput || null}
                  endTimeValue={dueEndTimeInput || null}
                  onStartChange={(value) => setDueStartDateInput(value ?? "")}
                  onEndChange={(value) => setDueEndDateInput(value ?? "")}
                  onStartTimeChange={(value) => setDueStartTimeInput(value ?? "")}
                  onEndTimeChange={(value) => setDueEndTimeInput(value ?? "")}
                />
              </div>

              <div className="rte-label">
                <span className="rte-label-text"><UiText id="Description" /></span>
                <RichTextEditor value={description} onChange={setDescription} placeholder={t("Add a description...")} />
              </div>

              <div className="task-form-actions">
                <button type="button" className="ghost-btn" onClick={handleCloseCreateModal}>
                  <UiText id="Cancel" />
                </button>
                <button type="submit" className="primary-btn" disabled={isCreating}>
                  {isCreating ? "Creating..." : "Create task"}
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
              {!selectedTask.scoreApproved && <details ref={taskDetailMenuRef} className="task-detail-menu">
                <summary className="ghost-btn" aria-label="Thao tác task">⋯</summary>
                <button type="button" className="danger-btn" disabled={isSavingDetails}
                  onClick={() => void onDeleteTask(selectedTask)}>Xóa task</button>
              </details>}
              <button type="button" className="modal-close-btn" onClick={closeDetailModal}>
                X
              </button>
            </div>

            <div className="task-detail-body">
              {/* Left column: task fields */}
              <div className="task-detail-left">
                <div className="form-grid">
                  <div className="task-job-score-row">
                    <TaskJobSelect jobs={selectedTask.boardId
                      ? jobs.filter((job) => boards.find((item) => item.id === selectedTask.boardId)?.jobIds.includes(job.id))
                      : jobs} value={selectedTask.jobId ?? ""} onChange={(jobId) =>
                      setSelectedTask((prev) => prev ? { ...prev, jobId: jobId || null } : prev)} />
                    {jobsError && <p className="error-text">{jobsError}</p>}
                    <label className="task-title-field">Task <input value={selectedTask.title} required
                      onChange={(event) => setSelectedTask((prev) => prev ? { ...prev, title: event.target.value } : prev)} /></label>
                    {!selectedTask.personal && <div className="inline-actions task-score-controls">
                      <label><UiText id="Points" />
                        <input type="number" min={1} max={5} step={1} value={selectedTask.score ?? ""}
                          readOnly={!isCeo(user)} disabled={isSavingDetails}
                          onChange={(event) => {
                            const score = event.currentTarget.value === "" ? null : event.currentTarget.valueAsNumber;
                            setSelectedTask((task) => task ? { ...task, score } : task);
                          }} />
                      </label>
                      <label className="task-done-checkbox">
                        <input type="checkbox" checked={Boolean(selectedTask.scoreApproved)}
                          disabled={!isCeo(user) || isSavingDetails || selectedTask.status === "canceled"}
                          onChange={(event) => void onReviewScore(!event.currentTarget.checked)} />
                        <UiText id="Done" />
                      </label>
                      {isCeo(user) && selectedTask.scoreApproved &&
                        selectedTask.score !== tasks.find(({ id }) => id === selectedTask.id)?.score &&
                        <button type="button" className="ghost-btn" disabled={isSavingDetails}
                          onClick={() => void onReviewScore()}><UiText id="Update score" /></button>}
                    </div>}
                    {selectedTask.personal && selectedTask.scoreApproved && isCeo(user) &&
                      <button type="button" className="ghost-btn" disabled={isSavingDetails}
                        onClick={() => void onReviewScore(true)}>Hủy điểm đã cộng</button>}
                  </div>
                  {selectedTask.proposedJobName && !selectedTask.jobId && <div className="inline-actions">
                    <span className="muted">Tên job đề xuất · {selectedTask.proposedJobName}</span>
                    {!selectedTask.personal && canReadFinance(user) && <button type="button" className="ghost-btn"
                      disabled={isSavingDetails} onClick={() => void linkProposedTaskJob(selectedTask)}>Thêm và gắn job</button>}
                  </div>}
                  {error && <p className="error-text" role="alert">{error}</p>}
                  <div className="todo-detail-inline">
                    <div className="todo-assignee-field">
                      <span className="todo-field-label"><UiText id="Assignee" /></span>
                      {getTaskAssigneeUids(selectedTask).length > 0 ? <div className="tasks-assignee-chip-row">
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
                              onClick={() => setSelectedTask((prev) => {
                                if (!prev) return prev;
                                const remaining = getTaskAssigneeUids(prev).filter((uid) => uid !== assignee.uid);
                                return { ...prev, assigneeUids: remaining, assigneeUid: remaining[0] ?? null };
                              })}
                              disabled={selectedTask.personal || selectedTask.scoreApproved || isSavingDetails}
                              aria-label={`Remove ${assignee.label}`}
                            >
                              x
                            </button>
                          </span>
                        ))}
                      </div>
                      : <div className="tasks-assignee-picker">
                        <SearchInput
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
                          placeholder={t("Add assignee by name, email, or UID")}
                        />
                        {isDetailAssigneePickerOpen && (
                          <div className="tasks-assignee-suggestions">
                            {getAssigneeSearchResults(detailAssigneeQuery)
                              .filter((option) => !getTaskAssigneeUids(selectedTask).includes(option.uid))
                              .length === 0 ? (
                              <div className="tasks-assignee-suggestion-empty"><UiText id="No matching account" /></div>
                            ) : (
                              getAssigneeSearchResults(detailAssigneeQuery)
                                .filter((option) => !getTaskAssigneeUids(selectedTask).includes(option.uid))
                                .map((option) => (
                                  <button
                                    key={option.uid}
                                    type="button"
                                    className="tasks-assignee-suggestion"
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={() => {
                                      setSelectedTask((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              assigneeUids: [option.uid],
                                              assigneeUid: option.uid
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
                      </div>}
                    </div>
                    <label>
                      <UiText id="Status" />
                      <select
                        value={selectedTask.status}
                        disabled={selectedTask.scoreApproved || isSavingDetails}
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
                      <UiText id="Priority" />
                      <select
                        className="task-priority-field"
                        data-priority={selectedTask.priority}
                        value={selectedTask.priority}
                        onChange={(event) =>
                          setSelectedTask((prev) =>
                            prev ? { ...prev, priority: event.target.value as TaskPriority } : prev
                          )
                        }
                      >
                        {priorities.map((item) => (
                          <option key={item} value={item}>
                            {t(item)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <DateRangeEditor
                      label="Dates"
                        startValue={selectedTask.dueStartDate ?? selectedTask.dueDate}
                        endValue={selectedTask.dueEndDate ?? selectedTask.dueDate}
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
                  </div>
                  {error && <p className="error-text" role="alert">{error}</p>}
                  <div className="rte-label">
                    <span className="rte-label-text"><UiText id="Description" /></span>
                    <RichTextEditor
                      value={selectedTask.description}
                      onChange={(html) =>
                        setSelectedTask((prev) =>
                          prev ? { ...prev, description: html } : prev
                        )
                      }
                      placeholder={t("Add a description...")}
                    />
                  </div>
                </div>
                <div className="task-form-actions task-detail-footer">
                  {savedDetails && !error && !Object.keys(detailChanges(selectedTask)).length &&
                    <span className="task-saved-status" role="status"><span aria-hidden="true">✓</span> Đã lưu</span>}
                  <button type="button" className="primary-btn" disabled={isSavingDetails}
                    onClick={() => void saveTaskDetails(selectedTask)}>
                    {isSavingDetails ? "Đang lưu…" : <UiText id="Save" />}
                  </button>
                </div>
              </div>

              {/* Right column: comments */}
              <div className="task-detail-right">
                <div className="comment-section">
                  <h3 className="comment-section-title"><UiText id="Comments" /></h3>
                  <div className="comment-list" ref={commentListRef}>
                    {comments.length === 0 && (
                      <p className="comment-empty"><UiText id="No comments yet. Be the first!" /></p>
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
                          <TaskCommentBody comment={comment} canEdit={comment.authorUid === user?.uid} />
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
                      placeholder={t("Write a comment...")}
                      rows={3}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !isSubmittingComment) {
                          void onSubmitComment();
                        }
                      }}
                    />
                    {mentionOptions.length > 0 && <div className="inline-actions task-comment-mentions" aria-label="Gợi ý nhắc tên">
                      {mentionOptions.map((profile) => <button key={profile.uid} type="button" className="ghost-btn"
                        onClick={() => setCommentBody((body) => body.replace(/@[^\s]*$/, () => `@${profile.email} `))}>
                        {profile.displayName || profile.email}
                      </button>)}
                    </div>}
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


