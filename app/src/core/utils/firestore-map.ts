import type { DocumentData, QueryDocumentSnapshot } from "firebase/firestore";

export function toIso(value: unknown): string {
  if (!value) {
    return "";
  }

  if (typeof value === "string") {
    return value;
  }

  if (
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }

  return "";
}

export function mapDoc<T extends { id: string }>(
  snapshot: QueryDocumentSnapshot<DocumentData>,
  mapper: (id: string, data: DocumentData, toIsoDate: (value: unknown) => string) => T
): T {
  return mapper(snapshot.id, snapshot.data(), toIso);
}

export function serverIsoFallback(value: string | null | undefined): string {
  return value && value.length > 0 ? value : new Date().toISOString();
}
