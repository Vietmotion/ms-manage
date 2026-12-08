import { useState } from "react";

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
  return (
      <details className="column-picker">
      <summary className="ghost-btn">Hiển thị cột</summary>
      <fieldset>
        <legend>Các cột trong bảng</legend>
        {columns.map(({ id, label }) => (
          <label key={id}>
            <input type="checkbox" checked={visibility.isVisible(id)}
              onChange={(event) => visibility.setVisible(id, event.currentTarget.checked)} />
            {label}
          </label>
        ))}
      </fieldset>
    </details>
  );
}
