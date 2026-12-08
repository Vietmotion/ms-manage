import { useEffect, useState } from "react";
import { subscribeExpenses, type Expense } from "../../core/services/repositories/expense.repository";
import { subscribeFinance, subscribeFinanceProjects, type FinanceEntry, type FinanceProject } from "../../core/services/repositories/finance.repository";
import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { paymentSlots, subscribeOutsourcing, type OutsourceContract } from "../../core/services/repositories/outsourcing.repository";
import { employmentDate } from "../../core/utils/employee-pay";
import { summarizeFinance } from "./finance-summary";

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

const percent = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
const expenseGroups: { name: string; categories: Expense["category"][] }[] = [
  { name: "Lương", categories: ["payroll"] },
  { name: "Văn phòng và điện nước", categories: ["office", "utilities"] },
  { name: "Phần mềm", categories: ["software"] },
  { name: "Bảo hiểm xã hội", categories: ["social_insurance"] },
  { name: "Thuế", categories: ["taxes"] },
  { name: "Chi phí phát sinh khác", categories: ["equipment", "petty_cash", "onset", "gifts"] },
];

function Metric({ label, value, highlight = false }: { label: string; value: number; highlight?: boolean }) {
  return <div className={highlight ? "finance-metric-highlight" : undefined}>
    <dt>{label}</dt><dd className={value < 0 ? "finance-negative" : undefined}>{vnd.format(value)}</dd>
  </div>;
}

export function FinanceReportPage() {
  const [groupByYear, setGroupByYear] = useState(false);
  const [year, setYear] = useState(() => employmentDate().slice(0, 4));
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
    ? summarizeFinance(groupByYear ? year : month, entries, projects, outsourcing, expenses) : null;
  const jobMap = new Map(jobs?.map((job) => [job.id, job]));

  const availableYears = [...new Set([
    year, month.slice(0, 4), employmentDate().slice(0, 4),
    ...(entries ?? []).map((entry) => entry.date.slice(0, 4)),
    ...(projects ?? []).map((project) => project.rewardDate?.slice(0, 4)),
    ...(outsourcing ?? []).flatMap((contract) => [
      contract.signedDate.slice(0, 4),
      ...paymentSlots.map((slot) => contract[slot]?.date.slice(0, 4))
    ]),
    ...(expenses ?? []).map((expense) => expense.date.slice(0, 4))
  ].filter((value): value is string => Boolean(value)))].sort().reverse();

  const trendYear = groupByYear ? year : month.slice(0, 4);
  const months = entries && projects && outsourcing && expenses ? Array.from({ length: 12 }, (_, index) => {
    const period = trendYear + "-" + String(index + 1).padStart(2, "0");
    const { revenue, estimatedProfit, received } = summarizeFinance(period, entries, projects, outsourcing, expenses);
    return { period, monthNumber: index + 1, revenue, estimatedProfit, received };
  }) : [];
  const scale = Math.max(1, ...months.flatMap(({ revenue, estimatedProfit }) => [Math.abs(revenue), Math.abs(estimatedProfit)]));
  const customerTotals = new Map<string, { name: string; revenue: number }>();
  for (const row of report?.rows ?? []) {
    if (!row.revenue) continue;
    const name = jobMap.get(row.id)?.customer?.trim().replace(/\s+/g, " ").normalize("NFC") || "Chưa có khách hàng";
    const key = name.toLocaleLowerCase("vi");
    const customer = customerTotals.get(key) ?? { name, revenue: 0 };
    customer.revenue += row.revenue;
    customerTotals.set(key, customer);
  }
  const customers = [...customerTotals.values()].sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name, "vi"));

  return <div className="stack-gap">
    <section className="panel stack-gap">
      <header className="ms-work-heading"><h2>Báo cáo tài chính</h2>
        <div className="hr-filters finance-period-filters">
          <label>Xem theo <select value={groupByYear ? "year" : "month"}
            onChange={(event) => setGroupByYear(event.target.value === "year")}>
            <option value="month">Tháng</option>
            <option value="year">Năm</option>
          </select></label>
          {groupByYear ? <label>Năm báo cáo <select value={year} onChange={(event) => setYear(event.target.value)}>
            {availableYears.map((option) => <option key={option}>{option}</option>)}
          </select></label> : <label>Tháng báo cáo <input type="month" value={month}
            onChange={(event) => {
              const selectedMonth = event.target.value;
              if (!selectedMonth) return;
              setMonth(selectedMonth);
              setYear(selectedMonth.slice(0, 4));
            }} /></label>}
        </div>
      </header>
      {error ? <p className="error-text" role="alert">{error}</p> : !report ? <p role="status">Đang tải dữ liệu Finance…</p> : <>
        <dl className="finance-metrics">
          <Metric label="Tổng doanh thu" value={report.revenue} highlight />
          <Metric label="Thực thu (thực nhận)" value={report.received} />
          <Metric label="Thực chi" value={report.paid} />
          <Metric label="Dòng tiền ròng" value={report.received - report.paid} highlight />
          <Metric label="Lợi nhuận ước tính" value={report.estimatedProfit} highlight />
          <Metric label="Còn phải thu" value={report.due} />
          <Metric label="Outsource còn phải trả" value={report.outsourceDue} />
        </dl>
        <details className="finance-report-method">
          <summary>Cách tính các chỉ số</summary>
          <ul>
            <li>Doanh thu lấy theo giá trị hợp đồng đã gồm VAT và ngày reward.</li>
            <li>Thực thu (thực nhận) là tiền khách đã trả. Thực chi gồm chi phí đã ghi và các đợt thanh toán outsource, theo ngày giao dịch.</li>
            <li>Lợi nhuận ước tính = doanh thu − chi phí đã ghi − giá trị hợp đồng outsource ký trong kỳ.</li>
            <li>Còn phải thu và outsource còn phải trả là số dư tính đến hết kỳ đang xem.</li>
          </ul>
        </details>
        {report.undatedContracts > 0 && <p className="muted">{report.undatedContracts} hợp đồng dự án chưa có ngày reward, nên giá trị hợp đồng chưa được tính vào doanh thu và công nợ theo kỳ.</p>}
      </>}
    </section>
    {!error && report && <>
      <section className="panel stack-gap finance-report-section">
        <h3>Doanh thu và lợi nhuận theo tháng · {trendYear}</h3>
        <div className="hr-scroll"><table className="hr-table finance-trend">
          <thead><tr><th scope="col">Tháng</th><th scope="col">Doanh thu</th><th scope="col">Thực thu</th><th scope="col">Lợi nhuận ước tính</th></tr></thead>
          <tbody>{months.map((item) => (
            <tr key={item.period} className={!groupByYear && item.period === month ? "finance-selected-month" : undefined}>
              <th scope="row">Tháng {item.monthNumber}</th>
              <td><span>{vnd.format(item.revenue)}</span><div className="finance-trend-track" aria-hidden="true">
                <span style={{ width: item.revenue / scale * 100 + "%" }} />
              </div></td>
              <td>{vnd.format(item.received)}</td>
              <td><span className={item.estimatedProfit < 0 ? "finance-negative" : undefined}>{vnd.format(item.estimatedProfit)}</span>
                <div className="finance-trend-track" aria-hidden="true">
                  <span className={item.estimatedProfit < 0 ? "finance-loss-bar" : "finance-profit-bar"}
                    style={{ width: Math.abs(item.estimatedProfit) / scale * 100 + "%" }} />
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
      <div className="finance-report-grid">
        <section className="panel stack-gap finance-report-section">
          <h3>Doanh thu theo khách hàng</h3>
          {customers.length ? <div className="hr-scroll"><table className="hr-table">
            <thead><tr><th scope="col">Khách hàng</th><th scope="col">Doanh thu</th><th scope="col">Tỷ trọng</th></tr></thead>
            <tbody>{customers.map((customer) => <tr key={customer.name}>
              <th scope="row">{customer.name}</th><td>{vnd.format(customer.revenue)}</td>
              <td>{percent.format(customer.revenue / report.revenue)}</td>
            </tr>)}</tbody>
          </table></div> : <p className="muted">Chưa có doanh thu trong kỳ.</p>}
        </section>
        <section className="panel stack-gap finance-report-section">
          <h3>Chi phí theo nhóm</h3>
          <div className="hr-scroll"><table className="hr-table">
            <thead><tr><th scope="col">Khoản chi</th><th scope="col">Đã chi</th></tr></thead>
            <tbody>{expenseGroups.map(({ name, categories }) => <tr key={name}>
              <th scope="row">{name}</th>
              <td>{vnd.format(categories.reduce((sum, category) => sum + (report.expenseBreakdown.get(category) ?? 0), 0))}</td>
            </tr>)}</tbody>
            <tfoot><tr><th scope="row">Tổng chi phí</th><td>{vnd.format(report.otherPaid)}</td></tr></tfoot>
          </table></div>
        </section>
      </div>
      <section className="panel stack-gap finance-report-section">
        <h3>Outsourcing</h3>
        <dl className="finance-metrics">
          <Metric label="Giá trị hợp đồng ký trong kỳ" value={report.outsourceCommitted} />
          <Metric label="Đã thanh toán trong kỳ" value={report.outsourcePaid} />
          <Metric label="Còn phải trả" value={report.outsourceDue} />
        </dl>
        {report.suppliers.length ? <div className="hr-scroll"><table className="hr-table">
          <thead><tr><th scope="col">Đơn vị outsource</th><th scope="col">Hợp đồng còn phải trả</th><th scope="col" aria-sort="descending">Còn phải trả</th></tr></thead>
          <tbody>{report.suppliers.map((supplier) => <tr key={supplier.name}>
            <th scope="row">{supplier.name}</th><td>{supplier.contracts}</td><td>{vnd.format(supplier.due)}</td>
          </tr>)}</tbody>
        </table></div> : <p className="muted">Chưa có số dư phải trả cho đơn vị outsource trong kỳ.</p>}
      </section>
      <section className="panel stack-gap">
        <h3>Doanh thu và công nợ theo job</h3>
        {report.rows.length ? <div className="hr-scroll"><table className="hr-table">
          <thead><tr>{["Job", "Doanh thu", "Thực thu", "Còn phải thu", "Outsource đã trả", "Outsource còn phải trả"]
            .map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{report.rows.sort((a, b) => b.due - a.due || b.outsourceDue - a.outsourceDue).map((row) => {
            const job = jobMap.get(row.id);
            return <tr key={row.id}><th scope="row">{job ? `${job.name} · ${jobDisplayId(job)}` : jobDisplayId(row.id)}</th>
              <td>{vnd.format(row.revenue)}</td><td>{vnd.format(row.received)}</td><td>{vnd.format(row.due)}</td>
              <td>{vnd.format(row.outsourcePaid)}</td><td>{vnd.format(row.outsourceDue)}</td></tr>;
          })}</tbody>
        </table></div> : <p className="muted">Chưa có phát sinh hoặc công nợ theo job trong kỳ này.</p>}
      </section>
      <section className="panel stack-gap finance-report-section">
        <h3>Khoản vay</h3><p className="muted">Sẽ hiển thị khi có dữ liệu từ tab Khoản vay.</p>
      </section>
    </>}
  </div>;
}
