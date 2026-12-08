import { useEffect, useState } from "react";
import { expenseCategories, subscribeExpenses, type Expense } from "../../core/services/repositories/expense.repository";
import { subscribeFinance, subscribeFinanceProjects, type FinanceEntry, type FinanceProject } from "../../core/services/repositories/finance.repository";
import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { subscribeOutsourcing, type OutsourceContract } from "../../core/services/repositories/outsourcing.repository";
import { employmentDate } from "../../core/utils/employee-pay";
import { summarizeFinance } from "./finance-summary";

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

export function FinanceReportPage() {
  const [month, setMonth] = useState(() => employmentDate().slice(0, 7));
  const [jobs, setJobs] = useState<JobRecord[] | null>(null);
  const [entries, setEntries] = useState<FinanceEntry[] | null>(null);
  const [projects, setProjects] = useState<FinanceProject[] | null>(null);
  const [outsourcing, setOutsourcing] = useState<OutsourceContract[] | null>(null);
  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const stop = [
      subscribeJobs(setJobs, () => setError("Không tải được danh mục job.")),
      subscribeFinance(setEntries, () => setError("Không tải được thực thu.")),
      subscribeFinanceProjects(setProjects, () => setError("Không tải được hợp đồng dự án.")),
      subscribeOutsourcing(setOutsourcing, () => setError("Không tải được dữ liệu Outsourcing.")),
      subscribeExpenses(setExpenses, () => setError("Không tải được dữ liệu Chi phí."))
    ];
    return () => stop.forEach((unsubscribe) => unsubscribe());
  }, []);

  const report = jobs && entries && projects && outsourcing && expenses
    ? summarizeFinance(month, entries, projects, outsourcing, expenses) : null;
  const jobMap = new Map(jobs?.map((job) => [job.id, job]));

  return <div className="stack-gap">
    <section className="panel stack-gap">
      <header className="ms-work-heading"><h2>Báo cáo tài chính</h2>
        <label>Tháng báo cáo <input type="month" value={month}
          onChange={(event) => { if (event.target.value) setMonth(event.target.value); }} /></label>
      </header>
      {error ? <p className="error-text" role="alert">{error}</p> : !report ? <p role="status">Đang tải dữ liệu Finance…</p> : <>
        <dl className="ms-leave-summary">
          <div><dt>Thực thu trong tháng</dt><dd>{vnd.format(report.received)}</dd></div>
          <div><dt>Thực chi trong tháng</dt><dd>{vnd.format(report.paid)}</dd></div>
          <div><dt>Dòng tiền ròng</dt><dd>{vnd.format(report.received - report.paid)}</dd></div>
          <div><dt>Còn phải thu cuối tháng</dt><dd>{vnd.format(report.due)}</dd></div>
          <div><dt>Outsource còn phải trả cuối tháng</dt><dd>{vnd.format(report.outsourceDue)}</dd></div>
        </dl>
        <p className="muted">Thực thu và thực chi theo ngày giao dịch. Công nợ cuối tháng lấy mốc ngày reward của dự án và ngày ký hợp đồng outsource.</p>
        {report.undatedContracts > 0 && <p className="muted">{report.undatedContracts} hợp đồng dự án chưa có ngày reward, nên giá trị hợp đồng chưa được tính vào công nợ theo kỳ.</p>}
      </>}
    </section>
    {!error && report && <>
      <section className="panel stack-gap">
        <h3>Chi trong tháng</h3>
        <div className="hr-scroll"><table className="hr-table">
          <thead><tr><th scope="col">Khoản chi</th><th scope="col">Đã chi</th></tr></thead>
          <tbody>
            <tr><th scope="row">Thanh toán outsource</th><td>{vnd.format(report.outsourcePaid)}</td></tr>
            {[...report.expenseBreakdown].sort(([, a], [, b]) => b - a).map(([category, amount]) =>
              <tr key={category}><th scope="row">{expenseCategories[category]}</th><td>{vnd.format(amount)}</td></tr>)}
          </tbody>
          <tfoot><tr><th scope="row">Tổng thực chi</th><td>{vnd.format(report.paid)}</td></tr></tfoot>
        </table></div>
      </section>
      <section className="panel stack-gap">
        <h3>Thu và công nợ theo job</h3>
        {report.rows.length ? <div className="hr-scroll"><table className="hr-table">
          <thead><tr>{["Job", "Thực thu trong tháng", "Còn phải thu", "Outsource đã trả trong tháng", "Outsource còn phải trả"]
            .map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{report.rows.sort((a, b) => b.due - a.due || b.outsourceDue - a.outsourceDue).map((row) => {
            const job = jobMap.get(row.id);
            return <tr key={row.id}><th scope="row">{job ? `${job.name} · ${jobDisplayId(job)}` : jobDisplayId(row.id)}</th>
              <td>{vnd.format(row.received)}</td><td>{vnd.format(row.due)}</td>
              <td>{vnd.format(row.outsourcePaid)}</td><td>{vnd.format(row.outsourceDue)}</td></tr>;
          })}</tbody>
        </table></div> : <p className="muted">Chưa có phát sinh hoặc công nợ theo job trong kỳ này.</p>}
      </section>
    </>}
  </div>;
}
