import { UiText } from "../../core/components/UiText";
export const financeNotesLimit = 2000;

export function FinanceNotesInput({ notes }: { notes?: string }) {
  return <label><UiText id="Notes" /> <textarea className="auto-grow-notes" name="notes" rows={3}
    maxLength={financeNotesLimit} defaultValue={notes ?? ""} /></label>;
}

export function FinanceNotes({ notes }: { notes?: string }) {
  if (!notes?.trim()) return <>—</>;
  return <details>
    <summary>Xem notes</summary>
    <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", minWidth: "12rem" }}>
      {notes.split(/(https?:\/\/[^\s<>"']+)/gi).map((part, index) => index % 2
        ? <a key={index} href={part} target="_blank" rel="noopener noreferrer">{part}</a>
        : part)}
    </div>
  </details>;
}
