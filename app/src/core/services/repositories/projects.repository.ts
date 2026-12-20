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
  where,
  type Unsubscribe
} from "firebase/firestore";
import { db } from "../../../firebase/config";
import type { ProjectRecord } from "../../types/domain";
import { mapDoc, serverIsoFallback } from "../../utils/firestore-map";

interface CreateProjectInput {
  name: string;
  code: string;
  description: string;
  ownerUid: string;
  createdBy: string;
}

export function subscribeProjects(
  uid: string,
  role: "admin" | "manager" | "hr" | "staff",
  onData: (records: ProjectRecord[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const projectsRef = collection(db, "projects");
  const projectsQuery =
    role === "staff"
      ? query(projectsRef, where("memberUids", "array-contains", uid), orderBy("updatedAt", "desc"))
      : query(projectsRef, orderBy("updatedAt", "desc"));

  return onSnapshot(
    projectsQuery,
    (snapshot) => {
      const records = snapshot.docs.map((docSnap) =>
        mapDoc<ProjectRecord>(docSnap, (id, data, toIsoDate) => ({
          id,
          name: data.name ?? "",
          code: data.code ?? "",
          description: data.description ?? "",
          ownerUid: data.ownerUid ?? "",
          memberUids: Array.isArray(data.memberUids) ? data.memberUids : [],
          status: data.status ?? "active",
          startDate: toIsoDate(data.startDate) || null,
          dueDate: toIsoDate(data.dueDate) || null,
          createdBy: data.createdBy ?? "",
          createdAt: serverIsoFallback(toIsoDate(data.createdAt)),
          updatedAt: serverIsoFallback(toIsoDate(data.updatedAt))
        }))
      );
      onData(records);
    },
    onError
  );
}

export async function createProject(input: CreateProjectInput): Promise<string> {
  const projectsRef = collection(db, "projects");
  const created = await addDoc(projectsRef, {
    name: input.name,
    code: input.code,
    description: input.description,
    ownerUid: input.ownerUid,
    memberUids: [input.ownerUid],
    status: "active",
    startDate: null,
    dueDate: null,
    createdBy: input.createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return created.id;
}

export async function updateProjectStatus(id: string, status: ProjectRecord["status"]): Promise<void> {
  await updateDoc(doc(db, "projects", id), {
    status,
    updatedAt: serverTimestamp()
  });
}

export async function deleteProject(id: string): Promise<void> {
  await archiveAndDelete(doc(db, "projects", id));
}
