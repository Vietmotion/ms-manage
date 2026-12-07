import {
  addDoc,
  collection,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  type Unsubscribe
} from "firebase/firestore";
import { db } from "../../../firebase/config";
import type { TaskCommentRecord } from "../../types/domain";
import { mapDoc, serverIsoFallback } from "../../utils/firestore-map";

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
        .sort((a, b) => (a.createdAt > b.createdAt ? 1 : a.createdAt < b.createdAt ? -1 : 0));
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
