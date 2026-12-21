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
        <button type="button" className="ghost-btn" disabled={busy}
          onClick={() => { setDraft({ original: comment, body: comment.body }); setError(false); }}><UiText id="Edit" /></button>
        <button type="button" className="ghost-btn" disabled={busy} onClick={() => void remove()}><UiText id="Delete" /></button>
      </div>}
    </>}
    {error && <p className="error-text" role="alert"><UiText id="Could not update this comment. Try again." /></p>}
  </>;
}
