import { addDoc, arrayUnion, collection, doc, onSnapshot, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "../../../firebase/config";

export interface TaskBoard {
  id: string;
  name: string;
  jobIds: string[];
}

export function subscribeTaskBoards(onData: (boards: TaskBoard[]) => void, onError: () => void) {
  return onSnapshot(collection(db, "taskBoards"), (snapshot) => {
    onData(snapshot.docs.map((record) => {
      const { name, jobIds } = record.data();
      return { id: record.id, name, jobIds } as TaskBoard;
    }).sort((a, b) => a.name.localeCompare(b.name, "vi")));
  }, onError);
}

export async function createTaskBoard(name: string, jobIds: string[]) {
  const fields = { name: name.trim(), jobIds, updatedAt: serverTimestamp() };
  return (await addDoc(collection(db, "taskBoards"), fields)).id;
}

export async function addJobToTaskBoard(boardId: string, jobId: string) {
  await updateDoc(doc(db, "taskBoards", boardId), { jobIds: arrayUnion(jobId), updatedAt: serverTimestamp() });
}
