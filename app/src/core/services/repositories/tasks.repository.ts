import { subscribePublicTaskBoards } from "./task-boards.repository";
import { archiveAndDelete } from "./deleted-records.repository";
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  type Query,
  type Unsubscribe
} from "firebase/firestore";
import { db } from "../../../firebase/config";
import { taskStatuses, type TaskPriority, type TaskRecord, type TaskStatus } from "../../types/domain";
import { mapDoc, serverIsoFallback } from "../../utils/firestore-map";

interface CreateTaskInput {
  proposedJobName?: string;
  personal?: boolean;
  boardId?: string;
  title: string;
  jobId?: string | null;
  description: string;
  assigneeUid: string | null;
  assigneeUids: string[];
  reporterUid: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueStartDate: string | null;
  dueEndDate: string | null;
  dueStartTime: string | null;
  dueEndTime: string | null;
  dueDate: string | null;
}

interface UpdateTaskDetailsInput {
  title: string;
  jobId?: string | null;
  description: string;
  assigneeUid: string | null;
  assigneeUids: string[];
  score?: number | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueStartDate: string | null;
  dueEndDate: string | null;
  dueStartTime: string | null;
  dueEndTime: string | null;
  dueDate: string | null;
}

interface UpdateTaskScheduleInput {
  dueStartDate: string | null;
  dueEndDate: string | null;
  dueDate: string | null;
}

function mapTaskDoc(docSnap: Parameters<typeof mapDoc>[0]): TaskRecord {
  return mapDoc<TaskRecord>(docSnap, (id, data, toIsoDate) => ({
    id,
    personal: data.personal === true,
    proposedJobName: typeof data.proposedJobName === "string" ? data.proposedJobName : undefined,
    boardId: typeof data.boardId === "string" ? data.boardId : undefined,
    title: data.title ?? "",
    jobId: typeof data.jobId === "string" ? data.jobId : null,
    description: data.description ?? "",
    projectId: data.projectId ?? null,
    assigneeUid: data.assigneeUid ?? null,
    assigneeUids: Array.isArray(data.assigneeUids)
      ? data.assigneeUids.filter((item: unknown) => typeof item === "string")
      : (typeof data.assigneeUid === "string" && data.assigneeUid ? [data.assigneeUid] : []),
    reporterUid: data.reporterUid ?? "",
    priority: data.priority ?? "medium",
    status: taskStatuses.find((status) => status === data.status) ?? "todo",
    score: data.score ?? null,
    scoreApproved: data.scoreApproved === true,
    dueStartDate: toIsoDate(data.dueStartDate) || toIsoDate(data.dueDate) || null,
    dueEndDate: toIsoDate(data.dueEndDate) || toIsoDate(data.dueDate) || null,
    dueStartTime: typeof data.dueStartTime === "string" ? data.dueStartTime : null,
    dueEndTime: typeof data.dueEndTime === "string" ? data.dueEndTime : null,
    dueDate: toIsoDate(data.dueDate) || null,
    tags: Array.isArray(data.tags) ? data.tags : [],
    createdAt: serverIsoFallback(toIsoDate(data.createdAt)),
    updatedAt: serverIsoFallback(toIsoDate(data.updatedAt))
  }));
}

export function subscribeTasksForUser(
  uid: string,
  scope: "all" | "mine",
  onData: (records: TaskRecord[]) => void,
  onError: (error: unknown) => void,
  boardId?: string
): Unsubscribe {
  const tasks = collection(db, "tasks");
  if (boardId) {
    return subscribeTaskQueries([query(tasks, where("personal", "==", false), where("boardId", "==", boardId))], onData, onError);
  }
  return subscribeAcrossPublicBoards(uid, scope, onData, onError);
}

function subscribeTaskQueries(
  sources: Query[],
  onData: (records: TaskRecord[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const results = sources.map((): TaskRecord[] => []);
  const emit = () => onData(results.flat().sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)));
  const stop = sources.map((source, index) => onSnapshot(source, { includeMetadataChanges: true }, (snapshot) => {
    if (snapshot.metadata.fromCache) return;
    results[index] = snapshot.docs.map(mapTaskDoc);
    emit();
  }, (error) => {
    results[index] = [];
    emit();
    onError(error);
  }));
  return () => stop.forEach((unsubscribe) => unsubscribe());
}

function subscribeAcrossPublicBoards(
  uid: string,
  scope: "all" | "mine",
  onData: (records: TaskRecord[]) => void,
  onError: (error: unknown) => void,
  date?: string
): Unsubscribe {
  const tasks = collection(db, "tasks");
  const optionalDate = date ? [where("dueDate", "==", date)] : [];
  const assignee = scope === "mine" ? [where("assigneeUid", "==", uid)] : [];
  const publicQuery = (boardId: string | null) =>
    query(tasks, where("boardId", "==", boardId), where("personal", "==", false), ...assignee, ...optionalDate);
  const records = new Map<string | null, TaskRecord[]>();
  const emit = () => onData([...records.values()].flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  const standalone = [publicQuery(null)];
  if (scope === "mine") standalone.push(query(tasks, where("personal", "==", true), where("reporterUid", "==", uid), ...optionalDate));
  const stopStandalone = subscribeTaskQueries(standalone, (items) => { records.set(null, items); emit(); }, onError);
  const boardStops = new Map<string, Unsubscribe>();
  function clearBoard(id: string) {
    boardStops.get(id)?.();
    boardStops.delete(id);
    records.delete(id);
  }
  const stopBoards = subscribePublicTaskBoards((ids) => {
    const visible = new Set(ids);
    boardStops.forEach((_, id) => { if (!visible.has(id)) clearBoard(id); });
    for (const id of ids) {
      if (!boardStops.has(id)) boardStops.set(id, subscribeTaskQueries([publicQuery(id)], (items) => {
        records.set(id, items);
        emit();
      }, onError));
    }
    emit();
  }, (error) => {
    boardStops.forEach((_, id) => clearBoard(id));
    emit();
    onError(error);
  });
  return () => {
    stopStandalone();
    stopBoards();
    boardStops.forEach((stop) => stop());
  };
}

export function subscribeTasksDueOn(
  uid: string, date: string, onData: (records: TaskRecord[]) => void, onError: (error: unknown) => void
): Unsubscribe {
  return subscribeAcrossPublicBoards(uid, "mine", onData, onError, date);
}

export async function createTask(input: CreateTaskInput): Promise<string> {
  const tasksRef = collection(db, "tasks");
  const created = await addDoc(tasksRef, {
    personal: input.personal === true,
    ...(input.proposedJobName ? { proposedJobName: input.proposedJobName } : {}),
    boardId: input.boardId ?? null,
    title: input.title,
    ...(input.jobId === undefined ? {} : { jobId: input.jobId }),
    description: input.description,
    projectId: null,
    assigneeUid: input.assigneeUid,
    assigneeUids: input.assigneeUids,
    reporterUid: input.reporterUid,
    priority: input.priority,
    status: input.status,
    dueStartDate: input.dueStartDate,
    dueEndDate: input.dueEndDate,
    dueStartTime: input.dueStartTime,
    dueEndTime: input.dueEndTime,
    dueDate: input.dueDate,
    tags: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return created.id;
}

export async function updateTaskStatus(id: string, status: TaskStatus): Promise<void> {
  await updateDoc(doc(db, "tasks", id), {
    status,
    updatedAt: serverTimestamp()
  });
}

export async function updateTaskDetails(id: string, input: Partial<UpdateTaskDetailsInput>): Promise<void> {
  await updateDoc(doc(db, "tasks", id), {
    ...input,
    updatedAt: serverTimestamp()
  });
}

export async function updateTaskSchedule(id: string, input: UpdateTaskScheduleInput): Promise<void> {
  await updateDoc(doc(db, "tasks", id), {
    dueStartDate: input.dueStartDate,
    dueEndDate: input.dueEndDate,
    dueDate: input.dueDate,
    updatedAt: serverTimestamp()
  });
}

export async function deleteTask(id: string): Promise<void> {
  await archiveAndDelete(doc(db, "tasks", id));
}


export async function reviewTaskScore(task: TaskRecord, score: number | null): Promise<void> {
  if (score !== null && (!Number.isInteger(score) || score < 1 || score > 5)) {
    throw new Error("Điểm task phải là số nguyên từ 1 đến 5.");
  }
  const taskRef = doc(db, "tasks", task.id);
  const awardRef = doc(db, "taskScoreAwards", task.id);
  await runTransaction(db, async (transaction) => {
    const data = (await transaction.get(taskRef)).data();
    if (!data || data.assigneeUid !== task.assigneeUid || data.status !== task.status ||
        (data.scoreApproved === true) !== Boolean(task.scoreApproved) || (data.score ?? null) !== (task.score ?? null)) {
      throw new Error("Task đã thay đổi. Hãy mở lại trước khi duyệt.");
    }
    if (score === null) {
      if (!data.scoreApproved) throw new Error("Task chưa được duyệt.");
      transaction.update(taskRef, { status: "review", scoreApproved: false, updatedAt: serverTimestamp() });
      transaction.delete(awardRef);
      return;
    }

    const uid = data.assigneeUid;
    if (data.personal === true) throw new Error("Task cá nhân không được tính điểm.");
    if (data.status === "canceled" || typeof uid !== "string" || !uid ||
        (Array.isArray(data.assigneeUids) && data.assigneeUids.length > 1)) {
      throw new Error("Task cần có đúng một người phụ trách và chưa bị hủy.");
    }
    const profile = (await transaction.get(doc(db, "users", uid))).data();
    if (!profile) throw new Error("Không tìm thấy tài khoản người phụ trách.");
    const displayName = typeof profile.displayName === "string" ? profile.displayName.trim().slice(0, 160) : "";
    transaction.update(taskRef, { status: "done", score, scoreApproved: true, updatedAt: serverTimestamp() });
    transaction.set(awardRef, { uid, displayName: displayName || "Thành viên", points: score });
  });
}
