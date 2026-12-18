import { SearchInput } from "../../core/components/SearchInput";
import { companyTag } from "../../core/services/repositories/company-catalog.repository";
import { exactName } from "./NameSuggestions";
import { JobNameField } from "./JobNameField";
import { ClientNameField, clientNames, findCompany, useCompanies } from "./CompanySelect";
import { UiText } from "../../core/components/UiText";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import { assignJobCode, jobCeoEmail, jobDisplayId, jobPhases, saveJob, subscribeJobs, type JobPhase, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { canReadFinance } from "../../core/types/auth";
import { subscribeMyEmployee } from "../../core/services/repositories/hr.repository";

import { employmentDate } from "../../core/utils/employee-pay";

function displayPhase(job: JobRecord): JobPhase | "" {
  return job.phase ?? (job.status === "active" ? "in_progress" : "");
}

export function JobsPage() {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<JobRecord[] | null>(null);
  const [account, setAccount] = useState(false);
  const [editing, setEditing] = useState<JobRecord | "new" | null>(null);
  const catalog = useCompanies("clients");
  const customerLabel = (job: JobRecord) => findCompany(catalog, job.customer ?? "", job.customerTag)?.company ?? job.customer ?? "";
  const names = clientNames(catalog, (jobs ?? []).map(customerLabel));
  const [search, setSearch] = useState("");
  const [phaseFilter, setPhaseFilter] = useState("");
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const jobDialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const isCeo = user?.role === "admin" && user.email.toLowerCase() === jobCeoEmail;
  const canManage = canReadFinance(user) || (!user?.accessTeam && account);

  useEffect(() => subscribeJobs(setJobs, () => setError("Không tải được danh mục job.")), []);
  useEffect(() => {
    setAccount(false);
    if (!user || isCeo || user.accessTeam) return;
    return subscribeMyEmployee(user.uid, (profiles) => {
      const title = profiles[0]?.jobTitle?.trim().toLowerCase() ?? "";
      setAccount(profiles.length === 1 && /^(?:(?:junior|senior) )?account(?: executive)?$/.test(title));
    }, () => setAccount(false));
  }, [user, isCeo]);

  useEffect(() => {
    const dialog = jobDialog.current;
    if (editing && canManage && dialog && !dialog.open) dialog.showModal();
  }, [editing, canManage]);

  function openEditor(job: JobRecord | "new") {
    setFormError("");
    setNotice("");
    setEditing(job);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !canManage || !editing || busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setFormError("");
    setNotice("");
    try {
      const customer = String(data.get("customer") ?? "");
      const clientRecord = findCompany(catalog, customer);
      const name = String(data.get("name") ?? "");
      const current = editing === "new" ? undefined : editing;
      if (jobs?.some((job) => job.id !== current?.id && exactName(job.name) === exactName(name))) {
        throw new Error("Tên job đã có. Hãy mở job đã được gợi ý hoặc dùng tên khác.");
      }
      await saveJob({
        name,
        receivedDate: String(data.get("receivedDate") ?? ""),
        customer: names.get(companyTag(customer)) ?? customer,
        ...(clientRecord ? { customerTag: clientRecord.id } : editing !== "new" && editing.customerTag && editing.customer !== customer ? { customerTag: null } : {}),
        phase: String(data.get("phase") ?? "") as JobPhase
      }, user.uid, current);
      setNotice(editing === "new" ? "Đã tạo job." : "Đã cập nhật job.");
      jobDialog.current?.close();
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : "Không thể lưu job.");
    } finally {
      setBusy(false);
    }
  }

  async function assignMissingCodes() {
    if (!canManage || !jobs || busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    let count = 0;
    try {
      for (const job of jobs.filter((job) => !job.code)) {
        if (await assignJobCode(job.id)) count += 1;
      }
      setNotice(`Đã cấp mã ngắn cho ${count} job.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể cấp mã job.");
    } finally {
      setBusy(false);
    }
  }

  const keyword = search.trim().toLowerCase();
  const visible = jobs?.filter((job) => !job.deleted && (!phaseFilter || phaseFilter === displayPhase(job)) &&
    [job.name, job.id, job.code ?? "", customerLabel(job)].some((value) => value.toLowerCase().includes(keyword))) ?? [];
  return <section className="panel stack-gap hr-page">
    <div className="ms-work-heading">
      <h2><UiText id="Job catalog" /></h2>
      {canManage && jobs?.some((job) => !job.code) && <button type="button" className="ghost-btn"
        disabled={busy} onClick={() => void assignMissingCodes()}>Cấp mã ngắn cho job cũ</button>}
      {canManage && <button className="primary-btn" type="button" disabled={busy} onClick={() => openEditor("new")}>Tạo job</button>}
    </div>
    <div className="ms-work-two form-grid">
      <label>Tìm tên, mã job hoặc khách hàng <SearchInput value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label>Lọc trạng thái <select value={phaseFilter} onChange={(event) => setPhaseFilter(event.target.value)}>
        <option value=""><UiText id="All" /></option>
        {Object.entries(jobPhases).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error && <p className="error-text" role="alert">{error}</p>}
    {canManage && <dialog {...{ closedby: "any" }} ref={jobDialog} className="modal-content hr-create-dialog" aria-labelledby="job-editor-title"
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onClose={() => setEditing(null)}>
      <header className="modal-topbar">
        <h2 id="job-editor-title">{editing === "new" ? "Tạo job" : "Chỉnh sửa job"}</h2>
        <button type="button" className="modal-close-btn" aria-label="Đóng form job" disabled={busy}
          onClick={() => jobDialog.current?.close()}>×</button>
      </header>
      {editing && <form className="form-grid" key={editing === "new" ? "new" : editing.id} onSubmit={submit}>
        {editing !== "new" && <p>Mã job: <strong>{jobDisplayId(editing)}</strong></p>}
        <div className="ms-work-two">
          <label>Ngày nhận job <input type="date" name="receivedDate" defaultValue={editing === "new" ? employmentDate() : editing.receivedDate ?? ""} /></label>
          <ClientNameField names={names} current={editing === "new" ? "" : customerLabel(editing)} busy={busy} />
        </div>
        <JobNameField customerLabel={customerLabel} label="Tên job" jobs={(jobs ?? []).filter((job) => !job.deleted)} current={editing === "new" ? undefined : editing} busy={busy} onPick={openEditor} />
        <label><UiText id="Status" /> <select name="phase" defaultValue={editing === "new" ? "contact" : displayPhase(editing)} required>
          <option value="" disabled>Chọn trạng thái</option>
          {Object.entries(jobPhases).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        {formError && <p className="error-text" role="alert">{formError}</p>}
        <div className="hr-create-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => jobDialog.current?.close()}>Hủy</button>
          <button type="submit" className="primary-btn" disabled={busy}>{busy ? "Đang lưu…" : "Lưu job"}</button>
        </div>
      </form>}
    </dialog>}
    <div className="hr-scroll"><table className="hr-table">
      <thead><tr><th scope="col">Ngày nhận job</th><th scope="col"><UiText id="Client" /></th><th scope="col">Tên job</th><th scope="col">Mã job</th><th scope="col"><UiText id="Status" /></th>{canManage && <th scope="col"><UiText id="Actions" /></th>}</tr></thead>
      <tbody>{visible.map((job) => <tr key={job.id}>
        <td>{job.receivedDate?.split("-").reverse().join("/") || "—"}</td>
        <td>{customerLabel(job) || "—"}</td><th scope="row">{job.name}</th><td><code title={job.code ?? job.id}>{jobDisplayId(job)}</code></td><td><span className="hr-status">{job.phase ? jobPhases[job.phase] : job.status === "active" ? jobPhases.in_progress : "Đã lưu trữ"}</span></td>
        {canManage && <td><button type="button" className="ghost-btn" disabled={busy} onClick={() => openEditor(job)}>Chỉnh sửa</button></td>}
      </tr>)}</tbody>
    </table></div>
    {!visible.length && <p className="muted">{jobs === null ? "Đang tải…" : "Không có job phù hợp."}</p>}
  </section>;
}



