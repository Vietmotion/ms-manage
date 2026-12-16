import { addDoc, collection, doc, onSnapshot, serverTimestamp, updateDoc } from "firebase/firestore";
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

export async function saveTaskBoard(name: string, jobIds: string[], current?: TaskBoard) {
  const fields = { name: name.trim(), jobIds, updatedAt: serverTimestamp() };
  if (current) {
    await updateDoc(doc(db, "taskBoards", current.id), fields);
    return current.id;
  }
  return (await addDoc(collection(db, "taskBoards"), fields)).id;
}
