import { SearchInput } from "../../core/components/SearchInput";
import { UiText, useUiText } from "../../core/components/UiText";
import { ColumnPicker, useColumnVisibility } from "../../core/components/ColumnPicker";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import { canManageFinance, canReadFinance } from "../../core/types/auth";
import { MoneyInput, parseWholeVnd } from "../../core/components/MoneyInput";
import { deleteExpense, expenseCategories, expenseMethods, saveExpense, subscribeExpenses, type Expense } from "../../core/services/repositories/expense.repository";
import { employmentDate } from "../../core/utils/employee-pay";
import { FinanceNotes, FinanceNotesInput } from "./FinanceNotes";
import { financeSearchText } from "./finance-search";
import { ApprovedOvertimeExpenses } from "./ApprovedOvertimeExpenses";

type Editor = "new" | { expense: Expense; remove: boolean };

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const categories = Object.entries(expenseCategories);
const methods = Object.entries(expenseMethods);

export function ExpensesPage() {
  const t = useUiText();
  const { user } = useAuth();
  const canEdit = canManageFinance(user);
  const canAdd = canReadFinance(user);
  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState("");
  const [category, setCategory] = useState("");
  const [method, setMethod] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!canEdit) return;
    return subscribeExpenses(setExpenses, () => setLoadError("Không tải được danh sách khoản chi."));
  }, [canEdit]);

  useEffect(() => {
    if (editor && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [editor]);

  const current = editor && editor !== "new" ? editor.expense : undefined;
  const removing = editor !== null && editor !== "new" && editor.remove;

  function open(action: Editor) {
    setFormError("");
    setNotice("");
    setEditor(action);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy || (editor === "new" ? !canAdd : !canEdit)) return;
    const form = new FormData(event.currentTarget);
    const read = (key: string) => String(form.get(key) ?? "").trim();
    setFormError("");
    setBusy(true);
    try {
      if (removing && current) {
        await deleteExpense(current);
        setNotice("Đã xoá khoản chi.");
      } else {
        await saveExpense({
          date: read("date"), name: read("name"), amount: parseWholeVnd(read("amount")) ?? 0,
          category: read("category") as Expense["category"], method: read("method") as Expense["method"],
          notes: read("notes")
        }, current);
        setNotice(current ? "Đã cập nhật khoản chi." : "Đã thêm khoản chi.");
      }
      dialog.current?.close();
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : "Không thể lưu khoản chi.");
    } finally {
      setBusy(false);
    }
  }

  const keyword = financeSearchText(search);
  const visible = expenses?.filter((expense) =>
    (!month || expense.date.startsWith(month + "-")) &&
    (!category || expense.category === category) &&
    (!method || expense.method === method) &&
    [expense.name, expense.notes].some((value) => financeSearchText(value).includes(keyword))) ?? [];

  const columnVisibility = useColumnVisibility();
  const columns = [
    { id: "date", label: "Ngày" },
    { id: "expense", label: "Tên khoản chi" },
    { id: "category", label: "Loại chi" },
    { id: "method", label: "Hình thức chi" },
    { id: "amount", label: "Số tiền" },
    { id: "notes", label: "Notes" },
    { id: "actions", label: "Thao tác" },
  ].filter(({ id }) => id !== "actions" || canEdit);
  const shown = (id: string) => columnVisibility.isVisible(id) && (id !== "actions" || canEdit);

  return <section className="panel stack-gap">
    <header className="ms-work-heading"><h2><UiText id="Expenses" /></h2>
      {canAdd && <button type="button" className="primary-btn" disabled={(canEdit && !expenses) || busy} onClick={() => open("new")}>Thêm khoản chi</button>}
    </header>
    {notice && <p role="status">{notice}</p>}
    {canEdit && <>
      <div className="form-grid finance-filters">
        <label><UiText id="Search expenses" /> <SearchInput placeholder="Tên khoản chi hoặc notes" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label><UiText id="Month" /> <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
        <label><UiText id="Expense type" /> <select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Tất cả loại chi</option>
          {categories.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
        </select></label>
        <label><UiText id="Payment method" /> <select value={method} onChange={(event) => setMethod(event.target.value)}>
          <option value="">Tất cả hình thức</option>
          {methods.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
        </select></label>
        <ColumnPicker columns={columns.filter(({ id }) => id !== "expense")} visibility={columnVisibility} />
      </div>
      {loadError && <p className="error-text" role="alert">{loadError}</p>}
      {visible.length ? <div className="hr-scroll"><table className="hr-table">
        <thead><tr>{columns.filter(({ id }) => shown(id)).map(({ id, label }) => (
          <th key={id} scope="col">{t(label)}</th>
        ))}</tr></thead>
        <tbody>{visible.map((expense) => <tr key={expense.id}>
          {shown("date") && <td>{expense.date.split("-").reverse().join("/")}</td>}
          <th scope="row">{expense.name}</th>
          {shown("category") && <td>{expenseCategories[expense.category]}</td>}
          {shown("method") && <td>{expenseMethods[expense.method]}</td>}
          {shown("amount") && <td>{vnd.format(expense.amount)}</td>}
          {shown("notes") && <td><FinanceNotes notes={expense.notes} /></td>}
          {shown("actions") && <td><div className="inline-actions">
            <button type="button" className="ghost-btn" onClick={() => open({ expense, remove: false })}>Sửa</button>
            <button type="button" className="ghost-btn" onClick={() => open({ expense, remove: true })}>Xoá</button>
          </div></td>}
        </tr>)}</tbody>
      </table></div> : !loadError && <p className="muted">{expenses?.length ? "Không có khoản chi phù hợp."
        : expenses ? "Chưa có khoản chi." : "Đang tải khoản chi…"}</p>}
      {user && <ApprovedOvertimeExpenses key={user.uid} uid={user.uid} month={month} search={search} />}
    </>}
    {editor && <dialog {...{ closedby: "any" }} ref={dialog} className="modal-content hr-create-dialog" aria-labelledby="expense-editor"
      onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => setEditor(null)}>
      <header className="modal-topbar"><h2 id="expense-editor">{removing ? "Xoá khoản chi" : current ? "Sửa khoản chi" : "Thêm khoản chi"}</h2></header>
      <form className="form-grid" onSubmit={submit}>
        {removing && current ? <p>{current.name} · {vnd.format(current.amount)}</p> : <>
          <label><UiText id="Expense name" /> <input name="name" defaultValue={current?.name} maxLength={120} required /></label>
          <div className="ms-work-two">
            <label>Ngày chi <input name="date" type="date" defaultValue={current?.date ?? employmentDate()} required /></label>
            <label>Số tiền (VND) <MoneyInput name="amount" amount={current?.amount} required /></label>
          </div>
          <div className="ms-work-two">
            <label><UiText id="Expense type" /> <select name="category" defaultValue={current?.category ?? ""} required>
              <option value="" disabled>Chọn loại chi</option>
              {categories.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
            </select></label>
            <label><UiText id="Payment method" /> <select name="method" defaultValue={current?.method ?? ""} required>
              <option value="" disabled>Chọn hình thức chi</option>
              {methods.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
            </select></label>
          </div>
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
