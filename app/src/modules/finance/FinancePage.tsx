import { UiText } from "../../core/components/UiText";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, NavLink, Outlet } from "react-router-dom";
import { MoneyInput, parseWholeVnd } from "../../core/components/MoneyInput";
import { useAuth } from "../../core/hooks/useAuth";
import { deleteFinance, saveFinance, subscribeFinance, subscribeFinanceProjects, type FinanceEntry, type FinanceProject } from "../../core/services/repositories/finance.repository";
import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { canReadFinance, canReadFullFinance, canManageFinance, isCeo } from "../../core/types/auth";
import { WorkspaceExportButton } from "../../core/components/WorkspaceExportButton";
import { subscribeOutsourcing } from "../../core/services/repositories/outsourcing.repository";
import { employmentDate } from "../../core/utils/employee-pay";
import { FinanceProjects } from "./FinanceProjects";

export function FinanceWorkspace() {
  const { user } = useAuth();
  if (!canReadFinance(user)) return <Navigate to="/forbidden" replace />;
  const tabClass = ({ isActive }: { isActive: boolean }) => isActive ? "primary-btn" : "ghost-btn";
  return <div className="stack-gap hr-page">
    <nav className="ms-work-tabs" aria-label="Finance">
      {canReadFullFinance(user) && <NavLink to="/finance" end className={tabClass}><UiText id="Report" /></NavLink>}
      <NavLink to="/finance/projects" className={tabClass}><UiText id="Projects" /></NavLink>
      <NavLink to="/finance/outsourcing" className={tabClass}>Outsourcing</NavLink>
      <NavLink to="/finance/expenses" className={tabClass}><UiText id="Expenses" /></NavLink>
      {user?.accessTeam === "account" && <NavLink to="/finance/clients" className={tabClass}><UiText id="Client catalog" /></NavLink>}
      {isCeo(user) && <div className="finance-export-action inline-actions">
        <WorkspaceExportButton workspace="finance" />
      </div>}
    </nav>
    <Outlet />
  </div>;
}

export function FinancePage() {
  const { user } = useAuth();
  if (!user) return null;
  return <FinanceLedger key={user.uid + String(canManageFinance(user))} uid={user.uid} canEdit={canManageFinance(user)} canEditProjects={canReadFinance(user)} />;
}

type ReceiptAction = { jobId: string; entry?: FinanceEntry; remove?: boolean };

function FinanceLedger({ uid, canEdit, canEditProjects }: { uid: string; canEdit: boolean; canEditProjects: boolean }) {
  const [entries, setEntries] = useState<FinanceEntry[] | null>(null);
  const [jobs, setJobs] = useState<JobRecord[] | null>(null);
  const [projects, setProjects] = useState<FinanceProject[] | null>(null);
  const [outsourceTotals, setOutsourceTotals] = useState<Map<string, number> | null>(null);
  const [action, setAction] = useState<ReceiptAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const stopEntries = subscribeFinance(setEntries, () => setLoadError("Không tải được dữ liệu thực thu."), true);
    const stopJobs = subscribeJobs(setJobs, () => setLoadError("Không tải được danh mục job."));
    const stopProjects = subscribeFinanceProjects(setProjects, () => setLoadError("Không tải được hồ sơ hợp đồng."));
    const stopOutsourcing = subscribeOutsourcing((contracts) => {
      const totals = new Map<string, number>();
      for (const contract of contracts) totals.set(contract.jobId, (totals.get(contract.jobId) ?? 0) + contract.amount);
      setOutsourceTotals(totals);
    }, () => setLoadError("Không tải được số tiền outsource."));
    return () => { stopEntries(); stopJobs(); stopProjects(); stopOutsourcing(); };
  }, []);

  useEffect(() => {
    const element = dialog.current;
    if (action && element && !element.open) element.showModal();
  }, [action]);

  function open(next: ReceiptAction) {
    setFormError("");
    setNotice("");
    setAction(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !action || busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setFormError("");
    try {
      if (action.remove && action.entry) {
        await deleteFinance(action.entry);
        setNotice("Đã xóa khoản thực thu.");
      } else {
        const amount = parseWholeVnd(String(data.get("amount") ?? ""));
        if (amount === null || amount <= 0) throw new Error("Nhập số tiền thực thu lớn hơn 0.");
        await saveFinance({
          kind: "receipt",
          jobId: action.jobId,
          date: String(data.get("date") ?? ""),
          amount,
          note: String(data.get("note") ?? "").trim()
        }, action.entry);
        setNotice(action.entry ? "Đã cập nhật khoản thực thu." : "Đã ghi thực thu.");
      }
      dialog.current?.close();
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : "Không thể lưu khoản thực thu.");
    } finally {
      setBusy(false);
    }
  }

  const job = action && jobs?.find((item) => item.id === action.jobId);

  return <div className="stack-gap hr-page">
    {loadError && <p className="error-text" role="alert">{loadError}</p>}
    {notice && <p role="status">{notice}</p>}
    {jobs && projects && entries
      ? <FinanceProjects uid={uid} canEdit={canEditProjects} canManagePayments={canEdit} jobs={jobs} projects={new Map(projects.map((project) => [project.jobId, project]))} entries={entries}
          outsourceTotals={outsourceTotals}
          onReceipt={(jobId, entry) => open({ jobId, entry })}
          onDeleteReceipt={(entry) => open({ jobId: entry.jobId, entry, remove: true })} />
      : !loadError && <p className="muted">Đang tải bảng dự án…</p>}
    {action && <dialog {...{ closedby: "any" }} ref={dialog} className="modal-content hr-create-dialog" aria-labelledby="finance-editor"
      onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => setAction(null)}>
      <header className="modal-topbar"><h2 id="finance-editor">{action.remove ? "Xóa khoản thực thu" : action.entry ? "Sửa khoản thực thu" : "Ghi thực thu"}</h2></header>
      {job && <p>{job.name} · {jobDisplayId(job)}</p>}
      <form className="form-grid" onSubmit={submit}>
        {action.remove && action.entry ? <p>Bạn muốn xóa khoản thu {new Intl.NumberFormat("vi-VN").format(action.entry.amount)} ₫ ngày {action.entry.date.split("-").reverse().join("/")}?</p>
          : <>
            <label>Ngày nhận tiền <input name="date" type="date" defaultValue={action.entry?.date ?? employmentDate()} required /></label>
            <label>Số tiền (VND) <MoneyInput name="amount" amount={action.entry?.amount} required /></label>
            <label>Nội dung <textarea name="note" maxLength={500} rows={2} defaultValue={action.entry?.note ?? ""} /></label>
          </>}
        {formError && <p className="error-text" role="alert">{formError}</p>}
        <div className="hr-create-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => dialog.current?.close()}>Hủy</button>
          <button type="submit" className={action.remove ? "danger-btn" : "primary-btn"} disabled={busy}>
            {busy ? "Đang xử lý…" : action.remove ? "Xác nhận xóa" : "Lưu"}
          </button>
        </div>
      </form>
    </dialog>}
  </div>;
}
