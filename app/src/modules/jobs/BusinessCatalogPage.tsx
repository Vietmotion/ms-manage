import { SearchInput } from "../../core/components/SearchInput";
import { NameSuggestions } from "./NameSuggestions";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { ColumnPicker, useColumnVisibility } from "../../core/components/ColumnPicker";
import { UiText, useUiText } from "../../core/components/UiText";
import { useAuth } from "../../core/hooks/useAuth";
import { companyDisplayName, companyTag, confirmClientAlias, saveCompany, subscribeCompanies, type CompanyCatalog, type CompanyFields, type CompanyRecord } from "../../core/services/repositories/company-catalog.repository";
import { subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { findCompany } from "./CompanySelect";
import { canReadFinance, isCeo } from "../../core/types/auth";
import { financeSearchText } from "../finance/finance-search";

export function BusinessCatalogPage({ catalog }: { catalog: CompanyCatalog }) {
  const { user } = useAuth();
  if (catalog === "partners" && !canReadFinance(user)) return <Navigate to="/forbidden" replace />;
  return <CatalogList key={catalog} catalog={catalog} canCreate={canReadFinance(user)} canEdit={isCeo(user)} />;
}

function CatalogList({ catalog, canCreate, canEdit }: { catalog: CompanyCatalog; canCreate: boolean; canEdit: boolean }) {
  const [records, setRecords] = useState<CompanyRecord[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [editor, setEditor] = useState<CompanyRecord | "new" | null>(null);
  const [sourceName, setSourceName] = useState("");
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [queueError, setQueueError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const t = useUiText();
  const isClients = catalog === "clients";
  const visibility = useColumnVisibility(isClients ? [] : ["bankName", "bankAccount", "bankBranch", "identityNumber"]);
  const current = editor === "new" ? undefined : editor ?? undefined;
  const columns: { id: Exclude<keyof CompanyFields, "company">; label: string }[] = [
    { id: "contact", label: "Tên người liên hệ" },
    { id: "phone", label: "Số điện thoại" },
    { id: "email", label: "Email" },
  ];
  if (isClients) columns.push({ id: "highlight", label: "Job highlight" }, { id: "referral", label: "Người giới thiệu" });
  else columns.push({ id: "bankName", label: "Tên ngân hàng" }, { id: "bankAccount", label: "Số tài khoản" },
    { id: "bankBranch", label: "Chi nhánh" }, { id: "identityNumber", label: "Số CCCD" });
  const visible = columns.filter(({ id }) => visibility.isVisible(id));
  const companies = [...(records ?? [])].sort((a, b) => companyDisplayName(a).localeCompare(companyDisplayName(b), "vi"));
  const keyword = financeSearchText(search);
  const rows = companies.filter((record) => (!companyFilter || companyFilter === record.id) &&
    [record.company, ...columns.map(({ id }) => record[id])].some((value) => financeSearchText(value ?? "").includes(keyword)));
  const pendingNames = new Map<string, { name: string; count: number }>();
  for (const job of jobs) {
    const name = job.customer?.trim();
    if (!name || job.deleted || findCompany(companies, name, job.customerTag)) continue;
    const key = companyTag(name);
    const entry = pendingNames.get(key) ?? { name, count: 0 };
    entry.count++;
    pendingNames.set(key, entry);
  }

  useEffect(() => {
    if (isClients && canEdit) return subscribeJobs(setJobs, () => setQueueError("Không tải được tên khách hàng từ dự án."));
  }, [isClients, canEdit]);

  useEffect(() => subscribeCompanies(catalog, setRecords, (failure) => {
    setLoadError(failure.code === "permission-denied"
      ? "Firestore chưa cấp quyền cho danh mục này. Kiểm tra quy tắc đã triển khai và quyền tài khoản."
      : "Không tải được danh mục. Hãy tải lại trang rồi thử lại.");
  }), [catalog]);
  useEffect(() => { if (editor && !dialog.current?.open) dialog.current?.showModal(); }, [editor]);

  function open(record: CompanyRecord | "new", name = "") {
    setError("");
    setSourceName(name);
    setEditor(record);
  }

  async function mergeName(event: FormEvent<HTMLFormElement>, name: string) {
    event.preventDefault();
    if (busy || !canEdit) return;
    const id = String(new FormData(event.currentTarget).get("clientId") ?? "");
    if (!id) return;
    setBusy(true);
    setQueueError("");
    try {
      await confirmClientAlias(name, id);
    } catch (failure) {
      setQueueError(failure instanceof Error ? failure.message : "Không xác nhận được tên trùng.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !(current ? canEdit : canCreate) || busy || loadError) return;
    const form = new FormData(event.currentTarget);
    const read = (name: string) => String(form.get(name) ?? "").trim();
    setBusy(true);
    setError("");
    try {
      await saveCompany(catalog, {
        company: read("company"),
        contact: read("contact"), phone: read("phone"), email: read("email"),
        highlight: read("highlight"), referral: read("referral"),
        ...(!isClients ? { bankName: read("bankName"), bankAccount: read("bankAccount"),
          bankBranch: read("bankBranch"), identityNumber: read("identityNumber") } : {}),
      }, current, sourceName || undefined);
      dialog.current?.close();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "";
      if (message.startsWith("Công ty đã có") || message.startsWith("Kiểm tra tên công ty")) {
        setError(message);
      } else if (typeof failure === "object" && failure !== null && "code" in failure && failure.code === "permission-denied") {
        setError("Firebase từ chối lưu. Hãy kiểm tra quyền tài khoản và phiên bản quy tắc danh mục trên Firebase.");
      } else {
        setError("Không lưu được hồ sơ. Hãy tải lại trang rồi thử lại.");
      }
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel stack-gap">
    <header className="ms-work-heading">
      <h2><UiText id={isClients ? "Client catalog" : "Partner catalog"} /></h2>
      {canCreate && <button type="button" className="primary-btn" disabled={records === null || Boolean(loadError)} onClick={() => open("new")}>
        {isClients ? "Thêm khách hàng" : "Thêm đối tác"}
      </button>}
    </header>
    {isClients && canEdit && !loadError && <>
      {queueError && <p className="error-text" role="alert">{queueError}</p>}
      {records && pendingNames.size > 0 && <details className="dashboard-history">
        <summary>Tên khách hàng cần chuẩn hóa · {pendingNames.size}</summary>
        <ul className="ms-work-records">
          {[...pendingNames].sort(([, left], [, right]) => left.name.localeCompare(right.name, "vi")).map(([key, item]) =>
            <li key={key}>
              <div className="ms-work-heading"><strong>{item.name}</strong><span>{item.count} dự án</span></div>
              <form className="inline-actions" onSubmit={(event) => void mergeName(event, item.name)}>
                <button type="button" className="ghost-btn" disabled={busy} onClick={() => open("new", item.name)}>Chốt tên chuẩn</button>
                {companies.length > 0 && <>
                  <select aria-label={`Khách hàng chuẩn cho ${item.name}`} name="clientId" defaultValue="" required disabled={busy}>
                    <option value="">Chọn khách hàng chuẩn</option>
                    {companies.map((company) => <option key={company.id} value={company.id}>{company.company}</option>)}
                  </select>
                  <button type="submit" className="primary-btn" disabled={busy}>Xác nhận trùng</button>
                </>}
              </form>
            </li>)}
        </ul>
      </details>}
    </>}
    <div className="form-grid finance-filters">
      <label><UiText id={isClients ? "Search clients" : "Search partners"} />
        <SearchInput value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      <label>{isClients ? "Công ty" : "Đối tác"} <select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}>
        <option value="">{t("All")}</option>
        {companies.map((record) => <option key={record.id} value={record.id}>{companyDisplayName(record)}</option>)}
      </select></label>
      <ColumnPicker columns={columns} visibility={visibility} />
    </div>
    {loadError ? <p className="error-text" role="alert">{loadError}</p>
      : records === null ? <p role="status">{t("Loading catalog…")}</p>
      : rows.length === 0 ? <p className="muted">{t("No matching entries")}</p>
      : <div className="hr-scroll"><table className="hr-table">
        <thead><tr><th scope="col">Công ty</th>
          {visible.map(({ id, label }) => <th key={id} scope="col">{label}</th>)}
          {canEdit && <th scope="col"><UiText id="Actions" /></th>}
        </tr></thead>
        <tbody>{rows.map((record) => <tr key={record.id}>
          <th scope="row"><span className="hr-status">{record.company || "—"}</span></th>
          {visible.map(({ id }) => <td key={id}>{record[id] || "—"}</td>)}
          {canEdit && <td><button type="button" className="ghost-btn" onClick={() => open(record)}><UiText id="Edit" /></button></td>}
        </tr>)}</tbody>
      </table></div>}
    {editor && <dialog {...{ closedby: "any" }} ref={dialog} className="modal-content hr-create-dialog" aria-labelledby="company-editor"
      onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => setEditor(null)}>
      <h2 id="company-editor">{current ? (isClients ? "Chỉnh sửa công ty" : "Chỉnh sửa đối tác") : isClients ? "Thêm khách hàng" : "Thêm đối tác"}</h2>
      <form className="form-grid" key={current?.id ?? "new"} onSubmit={submit}>
        <NameSuggestions name="company" label={isClients ? "Công ty" : "Công ty (tùy chọn)"} required={isClients}
            initial={current?.company ?? sourceName} currentId={current?.id} busy={busy}
            candidates={companies.filter((record) => record.company).map((record) => ({ id: record.id, name: record.company, context: record.contact }))}
            onPick={(id) => {
              const record = companies.find((item) => item.id === id);
              if (record && canEdit) open(record);
              else if (record) setError("Công ty đã có trong danh mục. Hãy chọn tên này trên bảng nhập liệu.");
            }} />
        {columns.map(({ id, label }) => <label key={id}>{label}
          <input name={id} type={id === "email" ? "email" : id === "phone" ? "tel" : "text"}
            inputMode={id === "bankAccount" || id === "identityNumber" ? "numeric" : undefined}
            maxLength={500} defaultValue={current?.[id]} />
        </label>)}
        {(error || loadError) && <p className="error-text" role="alert">{error || loadError}</p>}
        <div className="hr-create-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => dialog.current?.close()}><UiText id="Cancel" /></button>
          <button className="primary-btn" disabled={busy || Boolean(loadError)}><UiText id="Save" /></button>
        </div>
      </form>
    </dialog>}
  </section>;
}
