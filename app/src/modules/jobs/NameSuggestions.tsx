import { useState, type ReactNode } from "react";

export interface NameCandidate {
  id: string;
  name: string;
  context?: string;
}

export function exactName(value: string) {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
}

function searchableName(value: string) {
  return exactName(value).normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
}

function editDistance(left: string, right: string) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    const next = [row];
    for (let column = 1; column <= right.length; column++) {
      next[column] = Math.min(next[column - 1] + 1, previous[column] + 1,
        previous[column - 1] + Number(left[row - 1] !== right[column - 1]));
    }
    previous = next;
  }
  return previous[right.length];
}

export function suggestNames(input: string, candidates: NameCandidate[], currentId?: string) {
  const normalized = exactName(input);
  if (!normalized) return [];
  const query = searchableName(input);
  return candidates.flatMap<NameCandidate & { exact: boolean; score: number }>((candidate) => {
    if (candidate.id === currentId) return [];
    const exact = exactName(candidate.name) === normalized;
    if (exact) return [{ ...candidate, exact, score: -1 }];
    if (query.length < 3) return [];
    const name = searchableName(candidate.name);
    const maxDistance = query.length < 7 ? 1 : 2;
    const contains = name.startsWith(query) ||
      (name.length >= 4 && query.startsWith(name) && /[\s./-]/.test(query[name.length] ?? ""));
    if (contains) return [{ ...candidate, exact, score: maxDistance + 1 }];
    if (Math.abs(name.length - query.length) > maxDistance) return [];
    const score = editDistance(query, name);
    return score <= maxDistance ? [{ ...candidate, exact, score }] : [];
  }).sort((a, b) => a.score - b.score || a.name.localeCompare(b.name, "vi")).slice(0, 5);
}

export function NameSuggestions({ name, label, initial = "", candidates, currentId, busy, onPick, useName = false, required = !useName, pickLabel = "Mở hồ sơ", selectionField, initialSelection = "" }: {
  name: string;
  label: ReactNode;
  initial?: string;
  candidates: NameCandidate[];
  currentId?: string;
  busy: boolean;
  onPick?: (id: string) => void;
  useName?: boolean;
  required?: boolean;
  pickLabel?: string;
  selectionField?: string;
  initialSelection?: string;
}) {
  const [value, setValue] = useState(initial);
  const [chosenName, setChosenName] = useState(initial);
  const [selectedId, setSelectedId] = useState(initialSelection);
  const matches = useName && value === chosenName ? [] : suggestNames(value, candidates, currentId);
  return <div className="name-suggestions">
    <label>{label} <input name={name} required={required} maxLength={120} value={value}
      onChange={(event) => {
        setValue(event.target.value);
        if (selectionField) {
          setSelectedId("");
          setChosenName("");
        }
      }} /></label>
    {selectionField && <input type="hidden" name={selectionField} value={selectedId} />}
    {matches.length > 0 && <>
      <p className="muted" role="status">{matches.some((match) => match.exact)
        ? "Tên này đã có trong danh sách."
        : useName ? "Có tên gần giống. Bạn có muốn dùng tên đã có?" : "Có tên gần giống. Bạn có muốn dùng hồ sơ đã có?"}</p>
      <ul>
        {matches.map((match) => <li key={match.id}>
          <div><strong>{match.name}</strong>{match.context && <small>{match.context}</small>}</div>
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => {
            if (useName) {
              setValue(match.name);
              setChosenName(match.name);
              setSelectedId(match.id);
            } else onPick?.(match.id);
          }}>{useName ? "Dùng tên này" : pickLabel}</button>
        </li>)}
      </ul>
    </>}
  </div>;
}
