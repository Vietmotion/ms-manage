import { useEffect, useRef, useState, type FormEvent } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../../firebase/config";
import { saveTaskBoardAccess, type TaskBoard } from "../../core/services/repositories/task-boards.repository";

export function TaskBoardSettings({ board }: { board: TaskBoard }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [editing, setEditing] = useState(false);
  const [visibility, setVisibility] = useState(board.visibility);
  const [memberUids, setMembers] = useState(board.memberUids);
  const [people, setPeople] = useState<{ id: string; label: string }[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const originalBoard = useRef(board);
  const availableMembers = memberUids.filter((id) => people?.some((person) => person.id === id));

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) {
        menu.current.open = false;
      }
    }
    document.addEventListener("pointerdown", closeOutside, true);
    return () => document.removeEventListener("pointerdown", closeOutside, true);
  }, []);

  useEffect(() => {
    if (!editing) return;
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    return onSnapshot(collection(db, "taskAssigneeProfiles"), (snapshot) => {
      setPeople(snapshot.docs.map((person) => {
        const { displayName, email } = person.data();
        return { id: person.id, label: [displayName, email].filter(Boolean).join(" · ") || person.id };
      }).sort((left, right) => left.label.localeCompare(right.label, "vi")));
    }, () => setError("Không tải được danh sách thành viên."));
  }, [editing]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (visibility === "private" && !availableMembers.length)) return;
    setBusy(true);
    setError("");
    try {
      await saveTaskBoardAccess(originalBoard.current, visibility, visibility === "private" ? availableMembers : memberUids);
      dialog.current?.close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không lưu được quyền của trang.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <details ref={menu} className="task-detail-menu task-board-settings-menu">
      <summary className="ghost-btn" aria-label="Thao tác trang con">⋯</summary>
      <button type="button" className="ghost-btn" onClick={() => {
        if (menu.current) menu.current.open = false;
        originalBoard.current = board;
        setVisibility(board.visibility);
        setMembers(board.memberUids);
        setPeople(null);
        setError("");
        setEditing(true);
      }}>Cài đặt trang</button>
    </details>
    {editing && <dialog {...{ closedby: "any" }} ref={dialog} className="modal-content hr-create-dialog task-board-dialog"
      aria-labelledby="task-board-settings-title" onClose={() => setEditing(false)}
      onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <h2 id="task-board-settings-title">Cài đặt trang · {board.name}</h2>
      <form className="form-grid" onSubmit={(event) => void submit(event)}>
        <label>Quyền truy cập <select value={visibility} onChange={(event) => setVisibility(event.target.value === "private" ? "private" : "public")} disabled={busy}>
          <option value="public">Public</option>
          <option value="private">Private</option>
        </select></label>
        {visibility === "private" && <fieldset className="task-board-jobs" disabled={busy}>
          <legend>Thành viên của trang</legend>
          {!people && !error && <p className="muted">Đang tải thành viên…</p>}
          {(people ?? []).map((person) => <label key={person.id}>
            <input type="checkbox" checked={memberUids.includes(person.id)} onChange={(event) => {
              const checked = event.target.checked;
              setMembers((current) => checked ? [...current, person.id] : current.filter((id) => id !== person.id));
            }} />
            <span>{person.label}</span>
          </label>)}
          {people && !availableMembers.length && <p className="muted">Chọn ít nhất một thành viên.</p>}
        </fieldset>}
        {error && <p role="alert" className="error-text">{error}</p>}
        <div className="hr-create-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => dialog.current?.close()}>Hủy</button>
          <button type="submit" className="primary-btn" disabled={busy || (visibility === "private" && !availableMembers.length)}>Lưu</button>
        </div>
      </form>
    </dialog>}
  </>;
}
