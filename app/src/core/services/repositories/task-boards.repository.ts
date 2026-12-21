import { addDoc, arrayUnion, collection, doc, onSnapshot, query, runTransaction, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { db } from "../../../firebase/config";

export interface TaskBoard {
  id: string;
  name: string;
  jobIds: string[];
  visibility: "public" | "private";
  memberUids: string[];
}

export function subscribePublicTaskBoards(onData: (ids: string[]) => void, onError: (error: unknown) => void) {
  return onSnapshot(query(collection(db, "taskBoards"), where("visibility", "==", "public")), { includeMetadataChanges: true },
    (snapshot) => { if (!snapshot.metadata.fromCache) onData(snapshot.docs.map((record) => record.id)); }, onError);
}

export function subscribeTaskBoards(uid: string, canManage: boolean, onData: (boards: TaskBoard[]) => void, onError: () => void) {
  const boards = collection(db, "taskBoards");
  const sources = canManage ? [boards] : [
    query(boards, where("visibility", "==", "public")),
    query(boards, where("visibility", "==", "private"), where("memberUids", "array-contains", uid))
  ];
  const results = sources.map((): TaskBoard[] => []);
  const stops = sources.map((source, index) => onSnapshot(source, { includeMetadataChanges: true }, (snapshot) => {
    if (snapshot.metadata.fromCache) return;
    results[index] = snapshot.docs.map((record) => {
      const { name, jobIds, visibility, memberUids } = record.data();
      return { id: record.id, name, jobIds, visibility: visibility ?? "public", memberUids: memberUids ?? [] };
    });
    onData([...new Map(results.flat().map((board) => [board.id, board])).values()]
      .sort((a, b) => a.name.localeCompare(b.name, "vi")));
  }, onError));
  return () => stops.forEach((stop) => stop());
}

export async function createTaskBoard(name: string, jobIds: string[], uid: string) {
  const fields = { name: name.trim(), jobIds, visibility: "public", memberUids: [uid], updatedAt: serverTimestamp() };
  return (await addDoc(collection(db, "taskBoards"), fields)).id;
}

export async function saveTaskBoardAccess(board: TaskBoard, visibility: TaskBoard["visibility"], memberUids: string[]) {
  const ref = doc(db, "taskBoards", board.id);
  await runTransaction(db, async (transaction) => {
    const stored = (await transaction.get(ref)).data();
    if (!stored || (stored.visibility ?? "public") !== board.visibility ||
        JSON.stringify(stored.memberUids ?? []) !== JSON.stringify(board.memberUids)) {
      throw new Error("Quyền của trang đã thay đổi. Mở lại cài đặt để cập nhật.");
    }
    transaction.update(ref, { visibility, memberUids, updatedAt: serverTimestamp() });
  });
}

export async function addJobToTaskBoard(boardId: string, jobId: string) {
  await updateDoc(doc(db, "taskBoards", boardId), { jobIds: arrayUnion(jobId), updatedAt: serverTimestamp() });
}
