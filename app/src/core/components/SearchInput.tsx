import type { ComponentPropsWithoutRef } from "react";

export function SearchInput(props: Omit<ComponentPropsWithoutRef<"input">, "type">) {
  return <span className="search-input">
    <span className="search-input-icon" aria-hidden="true" />
    <input type="search" {...props} />
  </span>;
}
