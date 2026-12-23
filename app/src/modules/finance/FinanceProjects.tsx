import { SearchInput } from "../../core/components/SearchInput";
import { exactName } from "../jobs/NameSuggestions";
import { JobNameField } from "../jobs/JobNameField";
import { companyTag } from "../../core/services/repositories/company-catalog.repository";
import { ClientNameField, clientNames, findCompany, useCompanies } from "../jobs/CompanySelect";
import { UiText } from "../../core/components/UiText";
import { ColumnPicker, useColumnVisibility } from "../../core/components/ColumnPicker";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MoneyInput, parseWholeVnd } from "../../core/components/MoneyInput";
import type { FinanceEntry, FinanceProject } from "../../core/services/repositories/finance.repository";
import { deleteFinanceProject, jobDisplayId, jobPhases, saveJob, type JobPhase, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { employmentDate } from "../../core/utils/employee-pay";
import { FinanceNotes, FinanceNotesInput } from "./FinanceNotes";
import { financeSearchText } from "./finance-search";

const phases: Partial<Record<JobPhase, string>> = {
  contact: "Brief", rewarded: "Reward", in_progress: "Đang làm", acceptance: "Đang nghiệm thu", completed: "Done", canceled: "Cancel"
};

const format = new Intl.NumberFormat("vi-VN");
const money = (value: number) => `${format.format(value)} ₫`;
const showDate = (value?: string | null) => value ? value.split("-").reverse().join("/") : "—";
const projectPhase = (job: JobRecord) => job.phase ?? (job.status === "archived" ? "canceled" : "in_progress");

interface Props {
  canEdit: boolean;
  canManagePayments: boolean;
  uid: string;
  jobs: JobRecord[];
  projects: Map<string, FinanceProject>;
  entries: FinanceEntry[];
  outsourceTotals: Map<string, number> | null;
  onReceipt: (jobId: string, entry?: FinanceEntry) => void;
  onDeleteReceipt: (entry: FinanceEntry) => void;
}

export function FinanceProjects({ uid, canEdit, canManagePayments, jobs, projects, entries, outsourceTotals, onReceipt, onDeleteReceipt }: Props) {
  const [editor, setEditor] = useState<JobRecord | "new" | null>(null);
  const [finance, setFinance] = useState<FinanceProject>();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [clientFilter, setClientFilter] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const catalog = useCompanies("clients");
  const customerLabel = (job: JobRecord) => findCompany(catalog, job.customer ?? "", job.customerTag)?.company ?? job.customer ?? "";
  const names = clientNames(catalog, jobs.map(customerLabel));
  const clients = [...new Set(names.values())].sort((a, b) => a.localeCompare(b, "vi"));
  const keyword = financeSearchText(search);
  const activeProjects = jobs.filter((job) => !job.deleted);
  const visible = activeProjects.filter((job) => (!statusFilter || projectPhase(job) === statusFilter) &&
    (!clientFilter || companyTag(customerLabel(job)) === companyTag(clientFilter)) &&
    [job.name, job.code ?? "", job.id, customerLabel(job)].some((value) => financeSearchText(value).includes(keyword)));

  useEffect(() => {
    if (editor && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [editor]);

  function open(job: JobRecord | "new") {
    setError("");
    setNotice("");
    setConfirmDelete(false);
    setFinance(job === "new" ? undefined : projects.get(job.id));
    setEditor(job);
  }

  const current = editor && editor !== "new" ? editor : undefined;

  async function removeProject() {
    if (!canManagePayments || !current || !confirmDelete || busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteFinanceProject(current.id);
      setNotice("Đã xóa dự án khỏi danh sách.");
      dialog.current?.close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể xóa dự án.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !editor || busy || confirmDelete) return;
    const data = new FormData(event.currentTarget);
    const read = (key: string) => String(data.get(key) ?? "").trim();
    setError("");
    setBusy(true);
    try {
      const contractVnd = parseWholeVnd(read("contract")) ?? 0;
      const outsourceVnd = parseWholeVnd(read("outsource")) ?? finance?.outsourceVnd ?? 0;
      const receivedDate = read("receivedDate");
      const rewardDate = read("rewardDate");
      const notes = read("notes");
      if (notes.length > 2000) throw new Error("Ghi chú dự án tối đa 2.000 ký tự.");
      if (![contractVnd, outsourceVnd].every((amount) => Number.isSafeInteger(amount) && amount >= 0 && amount <= 1_000_000_000_000)) {
        throw new Error("Kiểm tra số tiền hợp đồng và outsource.");
      }
      if (rewardDate && receivedDate && rewardDate < receivedDate) throw new Error("Ngày reward phải từ ngày brief trở đi.");
      const customer = read("customer");
      const clientRecord = findCompany(catalog, customer);
      const customerName = clientRecord?.company ?? (current?.customerTag && current.customer === customer
        ? customer : names.get(companyTag(customer)) ?? customer);
      const name = read("name");
      if (jobs.some((job) => job.id !== current?.id && exactName(job.name) === exactName(name))) {
        throw new Error("Tên job đã có. Hãy mở job đã được gợi ý hoặc dùng tên khác.");
      }
      await saveJob({
        name,
        customer: customerName,
        ...(clientRecord ? { customerTag: clientRecord.id } : current?.customerTag && current.customer !== customer ? { customerTag: null } : {}),
        receivedDate,
        phase: read("phase") as JobPhase
      }, uid, current, { rewardDate: rewardDate || null, contractVnd, outsourceVnd, notes,
        ...(read("invoiceCode") ? { invoiceCode: read("invoiceCode") } : {}),
        ...(read("invoiceDate") ? { invoiceDate: read("invoiceDate") } : {}),
        vatBasisPoints: finance?.vatBasisPoints ?? 0, revision: finance?.revision ?? 0 });
      setNotice(current ? "Đã cập nhật dự án." : "Đã tạo dự án và cấp mã job.");
      dialog.current?.close();
    } catch (failure) {
      setError(failure && typeof failure === "object" && "code" in failure && failure.code === "permission-denied"
        ? "Firestore từ chối lưu dự án. Kiểm tra quyền tài khoản và quy tắc đang áp dụng."
        : failure instanceof Error ? failure.message : "Không thể lưu dự án.");
    } finally {
      setBusy(false);
    }
  }

  const columnVisibility = useColumnVisibility(["brief", "reward", "invoiceCode", "invoiceDate", "notes"]);
  const columns = [
    { id: "project", label: "Dự án" },
    { id: "jobId", label: "Mã job" },
    { id: "client", label: "Client" },
    { id: "brief", label: "Ngày brief" },
    { id: "reward", label: "Ngày reward" },
    { id: "invoiceCode", label: "Mã hóa đơn" },
    { id: "invoiceDate", label: "Ngày xuất hóa đơn" },
    { id: "phase", label: "Trạng thái" },
    { id: "contract", label: "Tổng giá trị hợp đồng" },
    { id: "receipts", label: "Thực thu" },
    { id: "outsource", label: "Outsource" },
    { id: "due", label: "Còn phải thu" },
    { id: "notes", label: "Notes" },
    { id: "actions", label: "Thao tác" },
  ].filter(({ id }) => id !== "actions" || canEdit);
  const shown = (id: string) => columnVisibility.isVisible(id) && (id !== "actions" || canEdit);

  return <section className="panel stack-gap">
    <header className="ms-work-heading"><h2><UiText id="Projects" /></h2>
      {canEdit && <button type="button" className="primary-btn" onClick={() => open("new")}>Thêm dự án</button>}
    </header>
    <div className="form-grid finance-filters">
      <label><UiText id="Search projects" /> <SearchInput value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder="Tên job, mã job hoặc client" /></label>
      <label><UiText id="Status" /> <select className="project-phase-filter" data-phase={statusFilter}
        value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
        <option value="">Tất cả trạng thái</option>
        {Object.entries(jobPhases).map(([value, label]) => <option key={value} value={value}>{phases[value as JobPhase] ?? label}</option>)}
      </select></label>
      <label><UiText id="Client" /> <select value={clientFilter} onChange={(event) => setClientFilter(event.target.value)}>
        <option value="">Tất cả client</option>
        {clients.map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <ColumnPicker columns={columns.filter(({ id }) => id !== "project")} visibility={columnVisibility} />
    </div>
    {notice && <p role="status">{notice}</p>}
    <div className="hr-scroll"><table className="hr-table">
      <thead><tr>{columns.filter(({ id }) => shown(id)).map(({ id, label }) => (
        <th key={id} scope="col">{label}</th>
      ))}</tr></thead>
      <tbody>{visible.map((job) => {
        const project = projects.get(job.id);
        const receipts = entries.filter((entry) => entry.jobId === job.id && entry.kind === "receipt").slice().reverse();
        const received = receipts.reduce((sum, entry) => sum + entry.amount, 0);
        const total = project?.contractVnd ?? null;
        const outsource = outsourceTotals?.get(job.id) ?? project?.outsourceVnd;
        const phase = projectPhase(job);
        return <tr key={job.id}>
          <th scope="row">{job.name}</th>
          {shown("jobId") && <td><code title={job.code ?? job.id}>{jobDisplayId(job)}</code></td>}
          {shown("client") && <td>{customerLabel(job) || "—"}</td>}
          {shown("brief") && <td>{showDate(job.receivedDate ?? job.createdDate)}</td>}
          {shown("reward") && <td>{showDate(project?.rewardDate)}</td>}
          {shown("invoiceCode") && <td>{project?.invoiceCode || "—"}</td>}
          {shown("invoiceDate") && <td>{showDate(project?.invoiceDate)}</td>}
          {shown("phase") && <td><span className="project-phase-badge" data-phase={phase}>{phases[phase] ?? jobPhases[phase]}</span></td>}
          {shown("contract") && <td>{total === null ? "—" : money(total)}</td>}
          {shown("receipts") && <td>{receipts.length ? <details>
            <summary>{money(received)} · {receipts.length} đợt</summary>
            <ol>{receipts.map((entry) => <li key={entry.id}>
              <p>{showDate(entry.date)} · {money(entry.amount)}{entry.note && ` · ${entry.note}`}</p>
              {canManagePayments && <div className="inline-actions">
                <button type="button" className="ghost-btn" aria-label="Sửa khoản thu" onClick={() => onReceipt(job.id, entry)}>Sửa</button>
                <button type="button" className="ghost-btn" aria-label="Xoá khoản thu" onClick={() => onDeleteReceipt(entry)}>Xoá</button>
              </div>}
            </li>)}</ol>
          </details> : money(0)}</td>}
          {shown("outsource") && <td>{outsourceTotals && outsource !== undefined ? money(outsource) : "—"}</td>}
          {shown("due") && <td>{total === null ? "—" : money(Math.max(total - received, 0))}</td>}
          {shown("notes") && <td><FinanceNotes notes={project?.notes} /></td>}
          {shown("actions") && <td><div className="inline-actions">
            <button type="button" className="ghost-btn" onClick={() => open(job)}>Sửa</button>
            {canManagePayments && <button type="button" className="ghost-btn" onClick={() => onReceipt(job.id)}>Ghi thực thu</button>}
          </div></td>}
        </tr>;
      })}</tbody>
    </table></div>
    {!visible.length && <p className="muted">{activeProjects.length ? "Không có dự án phù hợp." : "Chưa có dự án."}</p>}
    {editor && <dialog {...{ closedby: "any" }} ref={dialog} className="modal-content hr-create-dialog" aria-labelledby="finance-project-editor"
      onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => setEditor(null)}>
      <header className="modal-topbar"><h2 id="finance-project-editor">{current ? "Sửa dự án" : "Thêm dự án"}</h2></header>
      <form className="form-grid" key={current?.id ?? "new"} onSubmit={submit}>
        {current && <p>Mã job {jobDisplayId(current)}</p>}
        <JobNameField customerLabel={customerLabel} label="Tên dự án" jobs={activeProjects} current={current} busy={busy} onPick={open} />
        <ClientNameField names={names} current={current ? customerLabel(current) : ""} busy={busy} />
        <div className="ms-work-two">
          <label>Ngày brief <input type="date" name="receivedDate" defaultValue={current ? current.receivedDate ?? "" : employmentDate()} /></label>
          <label>Ngày reward <input type="date" name="rewardDate" defaultValue={finance?.rewardDate ?? ""} /></label>
        </div>
        <div className="ms-work-two">
          <label><UiText id="Invoice number" /> <input name="invoiceCode" maxLength={120} defaultValue={finance?.invoiceCode ?? ""} /></label>
          <label><UiText id="Invoice date" /> <input type="date" name="invoiceDate" defaultValue={finance?.invoiceDate ?? ""} /></label>
        </div>
        <label><UiText id="Status" /> <select name="phase" defaultValue={current?.phase ?? (current ? current.status === "archived" ? "canceled" : "in_progress" : "contact")}>
          {current?.phase === "awaiting_reward" && <option value="awaiting_reward">{jobPhases.awaiting_reward}</option>}
          {Object.entries(phases).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Tổng giá trị hợp đồng (VND, đã gồm VAT) <MoneyInput name="contract" amount={finance?.contractVnd ?? 0} required /></label>
        {current && outsourceTotals?.has(current.id)
          ? <p>Tổng outsource theo hợp đồng {money(outsourceTotals.get(current.id) ?? 0)}</p>
          : <label>Tổng outsource (VND) <MoneyInput name="outsource" amount={finance?.outsourceVnd ?? 0} required /></label>}
        <FinanceNotesInput notes={finance?.notes} />
        {confirmDelete && current && <p role="status">Xóa <strong>{current.name}</strong> khỏi danh sách dự án và doanh thu? Các khoản thực thu và outsource đã ghi vẫn được giữ để đối chiếu.</p>}
        {error && <p className="error-text" role="alert">{error}</p>}
        {confirmDelete ? <div className="hr-create-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => { setConfirmDelete(false); setError(""); }}>Quay lại</button>
          <button type="button" className="danger-btn" disabled={busy} onClick={() => void removeProject()}>{busy ? "Đang xóa…" : "Xác nhận xóa"}</button>
        </div> : <div className="hr-create-actions">
          {current && canManagePayments && <button type="button" className="danger-btn" disabled={busy} onClick={() => { setError(""); setConfirmDelete(true); }}>Xóa dự án</button>}
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => dialog.current?.close()}>Hủy</button>
          <button type="submit" className="primary-btn" disabled={busy}>{busy ? "Đang lưu…" : "Lưu dự án"}</button>
        </div>}
      </form>
    </dialog>}
  </section>;
}
