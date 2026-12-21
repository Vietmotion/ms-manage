import { useState } from "react";
import { collection, doc, getDocFromServer, getDocsFromServer, Timestamp } from "firebase/firestore";
import { db } from "../../firebase/config";

const exportCollections = {
  hr: ["employees", "employeeCompensation", "leaveRequests", "workLogs", "workDayTotals", "overtimeRequests"],
  finance: ["jobs", "jobSettings", "jobNames", "financeProjects", "financeEntries", "financeExpenses",
    "outsourceContracts", "clientCatalog", "partnerCatalog", "companyNameClaims/clientCatalog/names", "companyNameClaims/partnerCatalog/names"]
} as const;

function firestoreValue(value: unknown): Record<string, unknown> {
  if (value === null) return { nullValue: null };
  if (value instanceof Timestamp) {
    const seconds = new Date(value.seconds * 1000).toISOString().slice(0, 19);
    const nanos = String(value.nanoseconds).padStart(9, "0");
    return { timestampValue: `${seconds}.${nanos}Z` };
  }
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (Number.isSafeInteger(value)) return { integerValue: String(value) };
    if (Number.isFinite(value)) return { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return { mapValue: { fields: firestoreFields(value as Record<string, unknown>) } };
  }
  throw new Error("Có kiểu dữ liệu chưa hỗ trợ xuất.");
}

function firestoreFields(data: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, firestoreValue(value)]));
}

export function WorkspaceExportButton({ workspace }: { workspace: keyof typeof exportCollections }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const collections = await Promise.all(exportCollections[workspace].map(async (path) => {
        if (path === "jobSettings") {
          const counter = await getDocFromServer(doc(db, "jobSettings", "codes"));
          return { path, documents: counter.exists() ? [{ id: counter.id, fields: firestoreFields(counter.data()) }] : [] };
        }
        const snapshot = await getDocsFromServer(collection(db, path));
        return { path, documents: snapshot.docs.map((record) => ({
          id: record.id, fields: firestoreFields(record.data())
        })) };
      }));
      const exportedAt = new Date().toISOString();
      const backup = { version: 1, workspace, projectId: db.app.options.projectId, exportedAt, collections };
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `mighty-${workspace}-${exportedAt.replace(/[:.]/g, "-")}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Không xuất được dữ liệu. Hãy kiểm tra kết nối và thử lại.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="workspace-export-action inline-actions">
    <button type="button" className="ghost-btn" disabled={busy} onClick={() => void download()}>
      {busy ? "Đang xuất…" : "Export"}
    </button>
    {error && <span role="alert" className="error-text">{error}</span>}
  </div>;
}
