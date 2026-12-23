import { SearchInput } from "../../core/components/SearchInput";
import { findCompany, useCompanies } from "../jobs/CompanySelect";
import { NameSuggestions } from "../jobs/NameSuggestions";
import { companyDisplayName } from "../../core/services/repositories/company-catalog.repository";
import { UiText, useUiText } from "../../core/components/UiText";
import { ColumnPicker, useColumnVisibility } from "../../core/components/ColumnPicker";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import { canManageFinance, canReadFinance } from "../../core/types/auth";
import { MoneyInput, parseWholeVnd } from "../../core/components/MoneyInput";
import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { deleteOutsource, outsourcePaid, paymentSlots, saveOutsource, subscribeOutsourcing, type OutsourceContract } from "../../core/services/repositories/outsourcing.repository";
import { employmentDate } from "../../core/utils/employee-pay";
import { FinanceNotes, FinanceNotesInput } from "./FinanceNotes";
import { financeSearchText } from "./finance-search";

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const displayDate = (date: string) => date.split("-").reverse().join("/");
type Editor = "new" | { contract: OutsourceContract; remove: boolean };

export function OutsourcingPage() {
  const t = useUiText();
  const { user } = useAuth();
  const canEdit = canManageFinance(user);
  const canCreate = canReadFinance(user);
  const catalog = useCompanies("partners");
  const supplierLabel = (contract: OutsourceContract) => {
    const partner = findCompany(catalog, contract.supplier, contract.supplierTag);
    return partner ? companyDisplayName(partner) : contract.supplier;
  };
  const [contracts, setContracts] = useState<OutsourceContract[] | null>(null);
  const [jobs, setJobs] = useState<JobRecord[] | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [jobFilter, setJobFilter] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const stopContracts = subscribeOutsourcing(setContracts, () => setLoadError("Không tải được hợp đồng outsource."));
    const stopJobs = subscribeJobs(setJobs, () => setLoadError("Không tải được danh mục job."));
    return () => { stopContracts(); stopJobs(); };
  }, []);

  useEffect(() => {
    if (editor && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [editor]);

  const current = editor && editor !== "new" ? editor.contract : undefined;
  const removing = editor !== null && editor !== "new" && editor.remove;

  function open(action: Editor) {
    setFormError("");
    setNotice("");
    setEditor(action);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !(editor === "new" ? canCreate : canEdit) || busy) return;
    const form = new FormData(event.currentTarget);
    const read = (key: string) => String(form.get(key) ?? "").trim();
    setBusy(true);
    setFormError("");
    try {
      if (removing && current) {
        await deleteOutsource(current);
        setNotice("Đã xóa khoản outsource.");
      } else {
        function readPayment(slot: typeof paymentSlots[number]) {
          const amount = parseWholeVnd(read(slot));
          const date = read(slot + "Date");
          return amount === null && !date ? null : { amount: amount ?? 0, date };
        }
        const supplierId = read("supplierTag");
        const partner = catalog.find((record) => record.id === supplierId);
        const supplier = partner ? companyDisplayName(partner) : read("supplier");
        await saveOutsource({
          jobId: read("jobId"), supplier,
          ...(supplierId ? { supplierTag: supplierId } : {}),
          signedDate: read("signedDate"), notes: read("notes"),
          amount: parseWholeVnd(read("amount")) ?? 0,
          payment1: readPayment("payment1"), payment2: readPayment("payment2"), payment3: readPayment("payment3")
        }, current);
        setNotice(current ? "Đã lưu thay đổi." : "Đã thêm khoản outsource.");
      }
      dialog.current?.close();
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : "Không thể lưu khoản outsource.");
    } finally {
      setBusy(false);
    }
  }

  const jobMap = new Map(jobs?.map((job) => [job.id, job]));
  const jobLabel = (id: string) => {
    const job = jobMap.get(id);
    return job ? `${job.name} · ${jobDisplayId(job)}` : "Job không còn khả dụng";
  };
  const keyword = financeSearchText(search);
  const visible = contracts?.filter((contract) => {
    const paid = outsourcePaid(contract);
    const status = paid === 0 ? "unpaid" : paid < contract.amount ? "partial" : "paid";
    return (!jobFilter || contract.jobId === jobFilter) && (!paymentFilter || status === paymentFilter) &&
      [jobLabel(contract.jobId), contract.jobId, supplierLabel(contract)].some((value) => financeSearchText(value).includes(keyword));
  }) ?? [];

  const columnVisibility = useColumnVisibility();
  const columns = [
    { id: "job", label: "Job" },
    { id: "supplier", label: "Đơn vị outsource" },
    { id: "signed", label: "Ngày ký hợp đồng" },
    { id: "amount", label: "Số tiền outsource" },
    { id: "payment1", label: "Đợt 1" },
    { id: "payment2", label: "Đợt 2" },
    { id: "payment3", label: "Đợt 3" },
    { id: "due", label: "Còn phải trả" },
    { id: "notes", label: "Notes" },
    { id: "actions", label: "Thao tác" },
  ].filter(({ id }) => id !== "actions" || canEdit);
  const shown = (id: string) => columnVisibility.isVisible(id) && (id !== "actions" || canEdit);

  return <section className="panel stack-gap">
    <header className="ms-work-heading"><h2>Outsourcing</h2>
      {canCreate && <button type="button" className="primary-btn" disabled={!jobs?.length || !contracts || busy}
        onClick={() => open("new")}>Thêm khoản outsource</button>}
    </header>
    <div className="form-grid finance-filters">
      <label><UiText id="Search outsource contracts" /> <SearchInput value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder="Tên job, mã job hoặc đơn vị outsource" /></label>
      <label>Job <select value={jobFilter} onChange={(event) => setJobFilter(event.target.value)}>
        <option value="">Tất cả job</option>
        {jobs?.map((job) => <option key={job.id} value={job.id}>{jobLabel(job.id)}</option>)}
      </select></label>
      <label>Thanh toán <select value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)}>
        <option value="">Tất cả trạng thái</option>
        <option value="unpaid">Chưa thanh toán</option>
        <option value="partial">Đã thanh toán một phần</option>
        <option value="paid">Đã thanh toán đủ</option>
      </select></label>
      <ColumnPicker columns={columns.filter(({ id }) => id !== "job")} visibility={columnVisibility} />
    </div>
    <p className="muted">Nhập số tiền sau VAT hoặc sau PIT, theo số tiền thực tế phải trả.</p>
    {loadError && <p className="error-text" role="alert">{loadError}</p>}
    {notice && <p role="status">{notice}</p>}
    {visible.length ? <div className="hr-scroll"><table className="hr-table">
      <thead><tr>{columns.filter(({ id }) => shown(id)).map(({ id, label }) => (
        <th key={id} scope="col">{t(label)}</th>
      ))}</tr></thead>
      <tbody>{visible.map((contract) => <tr key={contract.id}>
        <th scope="row">{jobLabel(contract.jobId)}</th>
        {shown("supplier") && <td>{supplierLabel(contract)}</td>}{shown("signed") && <td>{displayDate(contract.signedDate)}</td>}
        {shown("amount") && <td>{vnd.format(contract.amount)}</td>}
        {paymentSlots.filter(shown).map((slot) => {
          const payment = contract[slot];
          return <td key={slot}>{payment ? <>{vnd.format(payment.amount)}<br /><small>{displayDate(payment.date)}</small></> : "—"}</td>;
        })}
        {shown("due") && <td>{vnd.format(contract.amount - outsourcePaid(contract))}</td>}
        {shown("notes") && <td><FinanceNotes notes={contract.notes} /></td>}
        {shown("actions") && <td><div className="inline-actions">
          <button type="button" className="ghost-btn" onClick={() => open({ contract, remove: false })}>Sửa</button>
          <button type="button" className="ghost-btn" onClick={() => open({ contract, remove: true })}>Xoá</button>
        </div></td>}
      </tr>)}</tbody>
    </table></div> : !loadError && <p className="muted">{contracts?.length ? "Không có khoản outsource phù hợp."
      : contracts ? "Chưa có khoản outsource." : "Đang tải hợp đồng outsource…"}</p>}
    {editor && <dialog {...{ closedby: "any" }} ref={dialog} className="modal-content hr-create-dialog outsourcing-dialog" aria-labelledby="outsourcing-editor"
      onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => setEditor(null)}>
      <header className="modal-topbar"><h2 id="outsourcing-editor">{removing ? "Xoá khoản outsource" : current ? "Sửa khoản outsource" : "Thêm khoản outsource"}</h2></header>
      <form className="form-grid" onSubmit={submit}>
        {removing && current ? <p>{jobLabel(current.jobId)} · {supplierLabel(current)} · {vnd.format(current.amount)}</p> : <>
          <label>Job <select name="jobId" defaultValue={current?.jobId ?? ""} required>
            <option value="" disabled>Chọn job</option>{jobs?.map((job) => <option key={job.id} value={job.id}>{jobLabel(job.id)}</option>)}
          </select></label>
          <NameSuggestions name="supplier" label="Đơn vị outsource" initial={current ? supplierLabel(current) : ""}
            selectionField="supplierTag" initialSelection={current?.supplierTag} busy={busy} required useName
            candidates={catalog.map((record) => ({
              id: record.id, name: companyDisplayName(record), context: record.company ? record.contact : undefined
            }))} />
          <div className="ms-work-two">
            <label>Ngày ký hợp đồng <input type="date" name="signedDate" defaultValue={current?.signedDate ?? employmentDate()} required /></label>
            <label>Số tiền sau VAT/PIT <MoneyInput name="amount" amount={current?.amount} required /></label>
          </div>
          {paymentSlots.map((slot, index) => <div key={slot} className="ms-work-two">
            <label>Đợt {index + 1} · Số tiền <MoneyInput name={slot} amount={current?.[slot]?.amount} /></label>
            <label>Đợt {index + 1} · Ngày thanh toán <input type="date" name={slot + "Date"} defaultValue={current?.[slot]?.date} /></label>
          </div>)}
          <FinanceNotesInput notes={current?.notes} />
        </>}
        {formError && <p className="error-text" role="alert">{formError}</p>}
        <div className="hr-create-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => dialog.current?.close()}>Hủy</button>
          <button type="submit" className={removing ? "danger-btn" : "primary-btn"} disabled={busy}>{busy ? "Đang xử lý…" : removing ? "Xác nhận xoá" : "Lưu"}</button>
        </div>
      </form>
    </dialog>}
  </section>;
}
