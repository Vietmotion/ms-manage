import { archiveAndDelete } from "./deleted-records.repository";
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  type Unsubscribe
} from "firebase/firestore";
import { db } from "../../../firebase/config";
import type { AnnouncementRecord } from "../../types/domain";
import { mapDoc, serverIsoFallback } from "../../utils/firestore-map";

interface CreateAnnouncementInput {
  title: string;
  body: string;
  audienceRoles: string[];
  publishedBy: string;
}

export function subscribeAnnouncements(
  onData: (records: AnnouncementRecord[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const ref = collection(db, "announcements");
  const announcementsQuery = query(ref, orderBy("publishedAt", "desc"));

  return onSnapshot(
    announcementsQuery,
    (snapshot) => {
      const records = snapshot.docs.map((docSnap) =>
        mapDoc<AnnouncementRecord>(docSnap, (id, data, toIsoDate) => ({
          id,
          title: data.title ?? "",
          body: data.body ?? "",
          audienceRoles: Array.isArray(data.audienceRoles) ? data.audienceRoles : [],
          publishedBy: data.publishedBy ?? "",
          publishedAt: serverIsoFallback(toIsoDate(data.publishedAt)),
          expiresAt: toIsoDate(data.expiresAt) || null,
          createdAt: serverIsoFallback(toIsoDate(data.createdAt)),
          updatedAt: serverIsoFallback(toIsoDate(data.updatedAt))
        }))
      );
      onData(records);
    },
    onError
  );
}

export async function createAnnouncement(input: CreateAnnouncementInput): Promise<string> {
  const ref = collection(db, "announcements");
  const created = await addDoc(ref, {
    title: input.title,
    body: input.body,
    audienceRoles: input.audienceRoles,
    publishedBy: input.publishedBy,
    publishedAt: serverTimestamp(),
    expiresAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return created.id;
}

export async function updateAnnouncement(id: string, title: string, body: string): Promise<void> {
  await updateDoc(doc(db, "announcements", id), {
    title,
    body,
    updatedAt: serverTimestamp()
  });
}

export async function deleteAnnouncement(id: string): Promise<void> {
  await archiveAndDelete(doc(db, "announcements", id));
}
