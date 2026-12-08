import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import { isCeo } from "../../core/types/auth";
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
  const { user } = useAuth();
  const canEdit = isCeo(user);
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
    if (!canEdit || !editor || busy) return;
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
        await saveOutsource({
          jobId: read("jobId"), supplier: read("supplier"), signedDate: read("signedDate"), notes: read("notes"),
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
      [jobLabel(contract.jobId), contract.jobId, contract.supplier].some((value) => financeSearchText(value).includes(keyword));
  }) ?? [];

  return <section className="panel stack-gap">
    <header className="ms-work-heading"><h2>Outsourcing</h2>
      {canEdit && <button type="button" className="primary-btn" disabled={!jobs?.length || !contracts || busy}
        onClick={() => open("new")}>Thêm khoản outsource</button>}
    </header>
    <div className="form-grid finance-filters">
      <label>Tìm khoản outsource <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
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
    </div>
    <p className="muted">Nhập số tiền sau VAT hoặc sau PIT, theo số tiền thực tế phải trả.</p>
    {loadError && <p className="error-text" role="alert">{loadError}</p>}
    {notice && <p role="status">{notice}</p>}
    {visible.length ? <div className="hr-scroll"><table className="hr-table">
      <thead><tr>{["Job", "Đơn vị outsource", "Ngày ký hợp đồng", "Số tiền outsource", "Đợt 1", "Đợt 2", "Đợt 3", "Còn phải trả", "Notes", "Thao tác"].map((label) =>
        <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{visible.map((contract) => <tr key={contract.id}>
        <th scope="row">{jobLabel(contract.jobId)}</th><td>{contract.supplier}</td><td>{displayDate(contract.signedDate)}</td>
        <td>{vnd.format(contract.amount)}</td>
        {paymentSlots.map((slot) => {
          const payment = contract[slot];
          return <td key={slot}>{payment ? <>{vnd.format(payment.amount)}<br /><small>{displayDate(payment.date)}</small></> : "—"}</td>;
        })}
        <td>{vnd.format(contract.amount - outsourcePaid(contract))}</td>
        <td><FinanceNotes notes={contract.notes} /></td>
        <td>{canEdit && <div className="inline-actions">
          <button type="button" className="ghost-btn" onClick={() => open({ contract, remove: false })}>Sửa</button>
          <button type="button" className="ghost-btn" onClick={() => open({ contract, remove: true })}>Xoá</button>
        </div>}</td>
      </tr>)}</tbody>
    </table></div> : !loadError && <p className="muted">{contracts?.length ? "Không có khoản outsource phù hợp."
      : contracts ? "Chưa có khoản outsource." : "Đang tải hợp đồng outsource…"}</p>}
    {editor && <dialog ref={dialog} className="modal-content hr-create-dialog" aria-labelledby="outsourcing-editor"
      onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => setEditor(null)}>
      <header className="modal-topbar"><h2 id="outsourcing-editor">{removing ? "Xoá khoản outsource" : current ? "Sửa khoản outsource" : "Thêm khoản outsource"}</h2></header>
      <form className="form-grid" onSubmit={submit}>
        {removing && current ? <p>{jobLabel(current.jobId)} · {current.supplier} · {vnd.format(current.amount)}</p> : <>
          <label>Job <select name="jobId" defaultValue={current?.jobId ?? ""} required>
            <option value="" disabled>Chọn job</option>{jobs?.map((job) => <option key={job.id} value={job.id}>{jobLabel(job.id)}</option>)}
          </select></label>
          <label>Đơn vị outsource <input name="supplier" defaultValue={current?.supplier} maxLength={120} required /></label>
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
