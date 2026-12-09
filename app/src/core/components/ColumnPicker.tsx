import { UiText, useUiText } from "./UiText";
import { useEffect, useRef, useState } from "react";

export function useColumnVisibility(defaultHidden: readonly string[] = []) {
  const [hidden, setHidden] = useState<string[]>(() => [...defaultHidden]);
  return {
    isVisible: (id: string) => !hidden.includes(id),
    setVisible: (id: string, visible: boolean) => setHidden((current) =>
      visible ? current.filter((column) => column !== id) : [...current, id]),
  };
}

export function ColumnPicker({ columns, visibility }: {
  columns: readonly { id: string; label: string }[];
  visibility: ReturnType<typeof useColumnVisibility>;
}) {
  const t = useUiText();
  const picker = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function closeOnOutsideClick(event: PointerEvent) {
      const menu = picker.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) {
        menu.open = false;
      }
    }

    document.addEventListener("pointerdown", closeOnOutsideClick, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick, true);
  }, []);

  return (
    <details ref={picker} className="column-picker">
      <summary className="ghost-btn"><UiText id="Show columns" /></summary>
      <fieldset>
        <legend><UiText id="Columns in table" /></legend>
        {columns.map(({ id, label }) => (
          <label key={id}>
            <input type="checkbox" checked={visibility.isVisible(id)}
              onChange={(event) => visibility.setVisible(id, event.currentTarget.checked)} />
            {t(label)}
          </label>
        ))}
      </fieldset>
    </details>
  );
}
