import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { liftListItem, sinkListItem } from "@tiptap/pm/schema-list";
import { useEffect, useRef } from "react";

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
}

interface ToolbarButtonProps {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title: string;
  children: React.ReactNode;
}

function editorContent(value: string) {
  if (!value || /^\s*<(?:p|h[1-6]|ul|ol|blockquote|pre|hr)(?:\s|\/?>)/i.test(value)) {
    return value;
  }
  // Descriptions from the old create form are plain text.
  const escaped = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<p>${escaped.replace(/\r\n?|\n/g, "<br>")}</p>`;
}

function ToolbarButton({ onClick, active, disabled, title, children }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rte-toolbar-btn${active ? " rte-toolbar-btn-active" : ""}`}
    >
      {children}
    </button>
  );
}

export function RichTextEditor({ value, onChange, placeholder }: RichTextEditorProps) {
  const letTabLeave = useRef(false);
  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      Link.configure({ openOnClick: false }),
      Placeholder.configure({ placeholder: placeholder ?? "Write something..." }),
    ],
    content: editorContent(value),
    editorProps: {
      handleKeyDown(view, event) {
        if (event.key === "Escape") { letTabLeave.current = true; return false; }
        const leave = letTabLeave.current;
        letTabLeave.current = false;
        if (event.key !== "Tab" || leave || event.altKey || event.ctrlKey || event.metaKey) return false;
        const { state, dispatch } = view;
        const { $from, from, to } = state.selection;
        const listItem = state.schema.nodes.listItem;
        for (let depth = $from.depth; depth > 0; depth--) {
          if ($from.node(depth).type === listItem) {
            const command = event.shiftKey ? liftListItem : sinkListItem;
            command(listItem)(state, dispatch);
            return true;
          }
        }
        if (!event.shiftKey) {
          dispatch(state.tr.insertText("\u00a0".repeat(4), from, to));
        } else if (from === to) {
          const before = $from.parent.textBetween(0, $from.parentOffset);
          const spaces = before.match(/\u00a0{1,4}$/)?.[0].length ?? 0;
          if (spaces) dispatch(state.tr.delete(from - spaces, from));
        }
        return true;
      }
    },
    onUpdate({ editor: e }) {
      const html = e.getHTML();
      onChange(html === "<p></p>" ? "" : html);
    },
  });

  // Sync external value changes (e.g. when modal opens a new task)
  useEffect(() => {
    if (!editor) {
      return;
    }

    const currentHtml = editor.getHTML();
    const content = editorContent(value);
    if (currentHtml !== (content || "<p></p>")) {
      editor.commands.setContent(content, { emitUpdate: false });
    }
  }, [value, editor]);

  if (!editor) {
    return null;
  }

  function handleSetLink() {
    const previous = editor!.getAttributes("link").href as string | undefined;
    const url = window.prompt("URL", previous ?? "https://");
    if (url === null) {
      return;
    }

    if (url === "") {
      editor!.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }

    editor!.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
  }

  return (
    <div className="rte-wrapper">
      <div className="rte-toolbar">
        <ToolbarButton
          title="Bold"
          onClick={() => editor.chain().focus().toggleBold().run()}
          active={editor.isActive("bold")}
        >
          <strong>B</strong>
        </ToolbarButton>
        <ToolbarButton
          title="Italic"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          active={editor.isActive("italic")}
        >
          <em>I</em>
        </ToolbarButton>
        <ToolbarButton
          title="Underline"
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          active={editor.isActive("underline")}
        >
          <span style={{ textDecoration: "underline" }}>U</span>
        </ToolbarButton>
        <ToolbarButton
          title="Strikethrough"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          active={editor.isActive("strike")}
        >
          <span style={{ textDecoration: "line-through" }}>S</span>
        </ToolbarButton>
        <span className="rte-divider" />
        <ToolbarButton
          title="Heading 1"
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          active={editor.isActive("heading", { level: 1 })}
        >
          H1
        </ToolbarButton>
        <ToolbarButton
          title="Heading 2"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          active={editor.isActive("heading", { level: 2 })}
        >
          H2
        </ToolbarButton>
        <span className="rte-divider" />
        <ToolbarButton
          title="Bullet list"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          active={editor.isActive("bulletList")}
        >
          ≡
        </ToolbarButton>
        <ToolbarButton
          title="Ordered list"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          active={editor.isActive("orderedList")}
        >
          1.
        </ToolbarButton>
        <span className="rte-divider" />
        <ToolbarButton
          title="Blockquote"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          active={editor.isActive("blockquote")}
        >
          "
        </ToolbarButton>
        <ToolbarButton
          title="Code"
          onClick={() => editor.chain().focus().toggleCode().run()}
          active={editor.isActive("code")}
        >
          {"<>"}
        </ToolbarButton>
        <ToolbarButton
          title="Link"
          onClick={handleSetLink}
          active={editor.isActive("link")}
        >
          🔗
        </ToolbarButton>
        <span className="rte-divider" />
        <ToolbarButton
          title="Undo"
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!editor.can().undo()}
        >
          ↩
        </ToolbarButton>
        <ToolbarButton
          title="Redo"
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!editor.can().redo()}
        >
          ↪
        </ToolbarButton>
      </div>
      <EditorContent editor={editor} className="rte-content" />
    </div>
  );
}

