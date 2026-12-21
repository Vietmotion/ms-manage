import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react";
import { useUiText } from "../../core/components/UiText";

type CommentInputProps = Omit<ComponentPropsWithoutRef<"textarea">, "onChange" | "value"> & {
  value: string;
  onChange: (value: string) => void;
};

export function TaskCommentInput({ value, onChange, onKeyDown, className = "", ...props }: CommentInputProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const letTabLeave = useRef(false);
  const t = useUiText();

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || CSS.supports("field-sizing", "content")) return;
    input.style.height = "auto";
    const border = input.offsetHeight - input.clientHeight;
    input.style.height = `${input.scrollHeight + border}px`;
  }, [value]);

  function prefixLines(mode: "bullet" | "indent" | "outdent") {
    const input = inputRef.current;
    if (!input) return;
    const { selectionStart: start, selectionEnd: end } = input;
    const first = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
    const last = value.indexOf("\n", Math.max(start, end - 1));
    const lineEnd = last === -1 ? value.length : last;
    const lines = value.slice(first, lineEnd).split("\n");
    const removeBullet = lines.every((line) => /^\s*• /.test(line));
    const updated = lines.map((line) => {
      if (mode === "indent") return "  " + line;
      if (mode === "outdent") return line.replace(/^(?:\t| {1,2})/, "");
      return removeBullet ? line.replace(/^([ \t]*)• /, "$1") : line.replace(/^([ \t]*)(?:• )?/, "$1• ");
    });
    const replacement = updated.join("\n");
    onChange(value.slice(0, first) + replacement + value.slice(lineEnd));
    const caret = Math.max(first, start + updated[0].length - lines[0].length);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start === end ? caret : first, start === end ? caret : first + replacement.length);
    });
  }

  return <div className="comment-format-input">
    <div className="rte-toolbar">
      <button className="rte-toolbar-btn" type="button" disabled={props.disabled} title={t("Bullet list")}
        aria-label={t("Bullet list")} onMouseDown={(event) => event.preventDefault()} onClick={() => prefixLines("bullet")}>• ≡</button>
      <button className="rte-toolbar-btn" type="button" disabled={props.disabled} title={t("Indent")}
        aria-label={t("Indent")} onMouseDown={(event) => event.preventDefault()} onClick={() => prefixLines("indent")}>⇥</button>
    </div>
    <textarea {...props} ref={inputRef} className={`comment-textarea auto-grow-notes ${className}`} value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Escape") { letTabLeave.current = true; return; }
        if (event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey) {
          if (!letTabLeave.current) {
            event.preventDefault();
            prefixLines(event.shiftKey ? "outdent" : "indent");
          }
          letTabLeave.current = false;
          return;
        }
        letTabLeave.current = false;
        if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.nativeEvent.isComposing) {
          const input = event.currentTarget;
          const { selectionStart: start, selectionEnd: end } = input;
          const first = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
          const prefix = value.slice(first, start).match(/^[ \t]*• /)?.[0];
          if (start === end && prefix) {
            event.preventDefault();
            const emptyBullet = start - first === prefix.length && (value[end] === "\n" || end === value.length);
            const insertion = emptyBullet ? "" : "\n" + prefix;
            const offset = emptyBullet ? first : start;
            onChange(value.slice(0, offset) + insertion + value.slice(end));
            requestAnimationFrame(() => input.setSelectionRange(offset + insertion.length, offset + insertion.length));
            return;
          }
        }
        onKeyDown?.(event);
      }} />
  </div>;
}
