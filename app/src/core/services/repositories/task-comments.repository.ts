import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Unsubscribe
} from "firebase/firestore";
import { db } from "../../../firebase/config";
import type { TaskCommentRecord } from "../../types/domain";
import { mapDoc, serverIsoFallback } from "../../utils/firestore-map";
import { archiveAndDelete } from "./deleted-records.repository";

function mapCommentDoc(docSnap: Parameters<typeof mapDoc>[0]): TaskCommentRecord {
  return mapDoc<TaskCommentRecord>(docSnap, (id, data, toIsoDate) => ({
    id,
    taskId: data.taskId ?? "",
    authorUid: data.authorUid ?? "",
    body: data.body ?? "",
    createdAt: serverIsoFallback(toIsoDate(data.createdAt))
  }));
}

export function subscribeTaskComments(
  taskId: string,
  onData: (records: TaskCommentRecord[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, "task_comments"),
    where("taskId", "==", taskId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const sorted = snapshot.docs
        .map(mapCommentDoc)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(sorted);
    },
    onError
  );
}

export async function addTaskComment(
  taskId: string,
  authorUid: string,
  body: string
): Promise<string> {
  const created = await addDoc(collection(db, "task_comments"), {
    taskId,
    authorUid,
    body,
    createdAt: serverTimestamp()
  });

  return created.id;
}

export async function updateTaskComment(comment: TaskCommentRecord, body: string): Promise<void> {
  const ref = doc(db, "task_comments", comment.id);
  await runTransaction(db, async (transaction) => {
    const stored = await transaction.get(ref);
    if (stored.data()?.body !== comment.body) {
      throw new Error("Comment changed.");
    }
    transaction.update(ref, { body });
  });
}

export function deleteTaskComment(id: string) {
  return archiveAndDelete(doc(db, "task_comments", id));
}
