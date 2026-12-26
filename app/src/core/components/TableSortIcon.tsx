export function TableSortIcon({ direction }: { direction?: 1 | -1 }) {
  return <span className="tasks-sort-icon" aria-hidden="true">
    <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor"
      strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 2v8" />
      {direction !== -1 && <path d="m3.75 4.25 2.25-2.25 2.25 2.25" />}
      {direction !== 1 && <path d="m3.75 7.75 2.25 2.25 2.25-2.25" />}
    </svg>
  </span>;
}
