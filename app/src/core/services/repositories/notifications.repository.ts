import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  doc,
  type Unsubscribe
} from "firebase/firestore";
import { db } from "../../../firebase/config";
import type { NotificationRecord } from "../../types/domain";
import { mapDoc, serverIsoFallback } from "../../utils/firestore-map";

interface CreateNotificationInput {
  recipientUid: string;
  type: NotificationRecord["type"];
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  commentId?: string;
}

export function subscribeNotifications(
  uid: string,
  onData: (records: NotificationRecord[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const ref = collection(db, "notifications");
  const notificationsQuery = query(
    ref,
    where("recipientUid", "==", uid),
    orderBy("createdAt", "desc"),
    limit(30)
  );

  return onSnapshot(
    notificationsQuery,
    (snapshot) => {
      const records = snapshot.docs.map((docSnap) =>
        mapDoc<NotificationRecord>(docSnap, (id, data, toIsoDate) => ({
          id,
          recipientUid: data.recipientUid ?? "",
          type: data.type ?? "task",
          title: data.title ?? "",
          message: data.message ?? "",
          entityType: data.entityType ?? "",
          entityId: data.entityId ?? "",
          isRead: Boolean(data.isRead),
          createdAt: serverIsoFallback(toIsoDate(data.createdAt))
        }))
      );
      onData(records);
    },
    onError
  );
}

export async function createNotification(input: CreateNotificationInput): Promise<string> {
  const ref = collection(db, "notifications");
  const created = await addDoc(ref, {
    recipientUid: input.recipientUid,
    type: input.type,
    title: input.title,
    message: input.message,
    entityType: input.entityType,
    entityId: input.entityId,
    ...(input.commentId ? { commentId: input.commentId } : {}),
    isRead: false,
    createdAt: serverTimestamp()
  });

  return created.id;
}

export async function markNotificationRead(id: string): Promise<void> {
  await updateDoc(doc(db, "notifications", id), {
    isRead: true
  });
}
