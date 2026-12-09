import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe
} from "firebase/firestore";
import { db } from "../../../firebase/config";
import { taskStatuses, type TaskPriority, type TaskRecord, type TaskStatus } from "../../types/domain";
import { mapDoc, serverIsoFallback } from "../../utils/firestore-map";

interface CreateTaskInput {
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
  role: "admin" | "manager" | "hr" | "staff",
  onData: (records: TaskRecord[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const tasksRef = collection(db, "tasks");

  if (role !== "staff") {
    const tasksQuery = query(tasksRef, orderBy("updatedAt", "desc"));
    return onSnapshot(
      tasksQuery,
      (snapshot) => onData(snapshot.docs.map(mapTaskDoc)),
      onError
    );
  }

  // Staff: two separate single-field queries to avoid needing a composite index.
  // Merge by ID and sort client-side.
  const byReporter = new Map<string, TaskRecord>();
  const byAssignee = new Map<string, TaskRecord>();

  function merge() {
    const combined = new Map<string, TaskRecord>([...byReporter, ...byAssignee]);
    const sorted = Array.from(combined.values()).sort(
      (a, b) => (b.updatedAt > a.updatedAt ? 1 : b.updatedAt < a.updatedAt ? -1 : 0)
    );
    onData(sorted);
  }

  const reporterQuery = query(tasksRef, where("reporterUid", "==", uid));
  const assigneeQuery = query(tasksRef, where("assigneeUid", "==", uid));

  const unsubReporter = onSnapshot(
    reporterQuery,
    (snapshot) => {
      snapshot.docs.forEach((d) => byReporter.set(d.id, mapTaskDoc(d)));
      snapshot.docChanges().forEach((change) => {
        if (change.type === "removed") byReporter.delete(change.doc.id);
      });
      merge();
    },
    onError
  );

  const unsubAssignee = onSnapshot(
    assigneeQuery,
    (snapshot) => {
      snapshot.docs.forEach((d) => byAssignee.set(d.id, mapTaskDoc(d)));
      snapshot.docChanges().forEach((change) => {
        if (change.type === "removed") byAssignee.delete(change.doc.id);
      });
      merge();
    },
    onError
  );

  return () => {
    unsubReporter();
    unsubAssignee();
  };
}

export async function createTask(input: CreateTaskInput): Promise<string> {
  const tasksRef = collection(db, "tasks");
  const created = await addDoc(tasksRef, {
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

export async function updateTaskDetails(id: string, input: UpdateTaskDetailsInput): Promise<void> {
  await updateDoc(doc(db, "tasks", id), {
    title: input.title,
    ...(input.jobId === undefined ? {} : { jobId: input.jobId }),
    description: input.description,
    assigneeUid: input.assigneeUid,
    assigneeUids: input.assigneeUids,
    status: input.status,
    priority: input.priority,
    dueStartDate: input.dueStartDate,
    dueEndDate: input.dueEndDate,
    dueStartTime: input.dueStartTime,
    dueEndTime: input.dueEndTime,
    dueDate: input.dueDate,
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
  await deleteDoc(doc(db, "tasks", id));
}

