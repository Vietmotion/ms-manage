import { doc, runTransaction, serverTimestamp, type DocumentReference, type DocumentSnapshot, type Transaction } from "firebase/firestore";
import { auth, db } from "../../../firebase/config";

export function archiveRecord(transaction: Transaction, snapshot: DocumentSnapshot) {
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error("Phiên đăng nhập đã hết hạn.");
  if (!snapshot.exists()) return;
  transaction.set(doc(db, "deletedRecords", snapshot.ref.parent.id, "records", snapshot.id), {
    data: snapshot.data(),
    deletedAt: serverTimestamp(),
    deletedBy: uid
  });
}

export async function archiveAndDelete(ref: DocumentReference) {
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) return;
    archiveRecord(transaction, snapshot);
    transaction.delete(ref);
  });
}
