import { useState, type FormEvent } from "react";
import { UiText, useUiText } from "../../core/components/UiText";
import { deleteTaskComment, updateTaskComment } from "../../core/services/repositories/task-comments.repository";
import type { TaskCommentRecord } from "../../core/types/domain";
import { TaskCommentInput } from "./TaskCommentInput";

export function TaskCommentBody({ comment, canEdit }: { comment: TaskCommentRecord; canEdit: boolean }) {
  const t = useUiText();
  const [draft, setDraft] = useState<{ original: TaskCommentRecord; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !draft || !draft.body.trim() || busy) return;
    setBusy(true);
    setError(false);
    try {
      const body = draft.body.trimEnd();
      if (body !== draft.original.body) await updateTaskComment(draft.original, body);
      setDraft(null);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!canEdit || busy || !window.confirm(t("Delete this comment?"))) return;
    setBusy(true);
    setError(false);
    try {
      await deleteTaskComment(comment.id);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <>
    {canEdit && draft ? (
      <form onSubmit={(event) => void save(event)}>
        <TaskCommentInput autoFocus rows={5} className="comment-edit-textarea" aria-label={t("Edit comment")}
          value={draft.body} disabled={busy}
          onChange={(body) => setDraft({ ...draft, body })} />
        <div className="comment-item-actions">
          <button type="button" className="ghost-btn" disabled={busy}
            onClick={() => { setDraft(null); setError(false); }}><UiText id="Cancel" /></button>
          <button type="submit" className="primary-btn" disabled={busy || !draft.body.trim()}><UiText id="Save" /></button>
        </div>
      </form>
    ) : <>
      <p className="comment-item-body">{comment.body}</p>
      {canEdit && <div className="comment-item-actions">
        <button type="button" className="task-icon-action" disabled={busy} aria-label={t("Edit")} title={t("Edit")}
          onClick={() => { setDraft({ original: comment, body: comment.body }); setError(false); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 4 4M4 20l4-.8L20 7l-4-4L4.8 15Z" /></svg>
        </button>
        <button type="button" className="task-icon-action task-icon-delete" disabled={busy}
          aria-label={t("Delete")} title={t("Delete")} onClick={() => void remove()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6" /></svg>
        </button>
      </div>}
    </>}
    {error && <p className="error-text" role="alert"><UiText id="Could not update this comment. Try again." /></p>}
  </>;
}
