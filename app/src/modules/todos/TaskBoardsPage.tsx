import { useEffect, useRef, useState, type FormEvent } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../../core/hooks/useAuth";
import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { createTaskBoard, subscribeTaskBoards, type TaskBoard } from "../../core/services/repositories/task-boards.repository";
import { canReadFinance } from "../../core/types/auth";
import { TodosPage } from "./TodosPage";
import { TaskBoardSettings } from "./TaskBoardSettings";

export function TaskBoardsPage({ scope = "all" }: { scope?: "all" | "mine" }) {
  const { boardId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManage = canReadFinance(user);
  const [boards, setBoards] = useState<TaskBoard[] | null>(null);
  const [jobs, setJobs] = useState<JobRecord[] | null>(null);
  const [editor, setEditor] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const board = boards?.find((item) => item.id === boardId);
  const canWorkInBoard = !board || board.visibility === "public" || board.memberUids.includes(user?.uid ?? "");
  const settings = board && canManage ? <TaskBoardSettings key={board.id} board={board} /> : undefined;

  useEffect(() => {
    if (!user || scope === "mine") return;
    return subscribeTaskBoards(user.uid, canManage, setBoards, () => setLoadError("Không tải được danh sách trang con."));
  }, [user?.uid, canManage, scope]);
  useEffect(() => {
    if (!editor) return;
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    return subscribeJobs(setJobs, () => setFormError("Không tải được danh mục job."));
  }, [editor]);

  function openEditor() {
    setJobs(null);
    setFormError("");
    setEditor(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !canManage || !user || !jobs || busy) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const jobIds = data.getAll("jobId").map(String);
    if (!name || jobIds.length > 100) {
      setFormError("Nhập tên trang và chọn tối đa 100 job.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const id = await createTaskBoard(name, jobIds, user.uid);
      dialog.current?.close();
      navigate(`/todos/boards/${id}`);
    } catch {
      setFormError("Không lưu được trang con. Kiểm tra quyền hoặc thử lại.");
    } finally {
      setBusy(false);
    }
  }

  const tab = ({ isActive }: { isActive: boolean }) => isActive ? "primary-btn" : "ghost-btn";
  const navigation = scope === "all" ? <nav className="ms-work-tabs todo-board-navigation" aria-label="Các trang Mighty-Tasks">
      <NavLink to="/todos" end className={tab}>All Tasks</NavLink>
      {boards?.map((item) => <NavLink key={item.id} to={`/todos/boards/${item.id}`} className={tab}>{item.name}</NavLink>)}
      {canManage && <button type="button" className="ghost-btn" aria-label="Tạo trang con" title="Tạo trang con" onClick={openEditor}>+</button>}
    </nav> : undefined;

  return <div className="stack-gap">
    {loadError && <p className="error-text" role="alert">{loadError}</p>}
    {(!boardId || board) && canWorkInBoard
      ? <TodosPage key={board?.id ?? scope} scope={scope} board={board} boards={boards ?? []} navigation={navigation} boardSettings={settings} />
      : <><div className="todo-function-menu">{navigation}{settings}</div>
        {!loadError && <p role="status">{board ? "Trang Private chỉ hiển thị task cho thành viên được chọn."
          : boards ? "Không tìm thấy trang con hoặc bạn chưa có quyền truy cập." : "Đang tải trang con…"}</p>}</>}
    {editor && <dialog {...{ closedby: "any" }} ref={dialog} className="modal-content hr-create-dialog task-board-dialog"
      aria-labelledby="task-board-editor" onClose={() => setEditor(false)}
      onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <h2 id="task-board-editor">Tạo trang con</h2>
      <form className="form-grid" onSubmit={submit}>
        <label>Tên trang <input name="name" maxLength={80} required /></label>
        <fieldset className="task-board-jobs">
          <legend>Job trong trang</legend>
          {jobs === null && !formError && <p className="muted">Đang tải job…</p>}
          {jobs?.filter((job) => job.status === "active").map((job) =>
            <label key={job.id}><input type="checkbox" name="jobId" value={job.id} />
              <span>{job.name} · {jobDisplayId(job)}</span>
            </label>)}
        </fieldset>
        {formError && <p className="error-text" role="alert">{formError}</p>}
        <div className="hr-create-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => dialog.current?.close()}>Hủy</button>
          <button type="submit" className="primary-btn" disabled={busy || !jobs}>{busy ? "Đang lưu…" : "Lưu"}</button>
        </div>
      </form>
    </dialog>}
  </div>;
}
