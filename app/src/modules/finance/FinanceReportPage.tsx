import { companyDisplayName, companyTag } from "../../core/services/repositories/company-catalog.repository";
import { findCompany, useCompanies } from "../jobs/CompanySelect";
import { UiText, useUiText } from "../../core/components/UiText";
import { useAuth } from "../../core/hooks/useAuth";
import { hrQueryRole } from "../../core/types/auth";
import type { EmployeeRecord } from "../../core/types/domain";
import { subscribeEmployees } from "../../core/services/repositories/hr.repository";
import { subscribeEmployeeCompensation, type EmployeeCompensation } from "../../core/services/repositories/employee-profiles.repository";
import { subscribeDailyWorkTotals, subscribeOvertime, type OvertimeRequest } from "../../core/services/repositories/employee-work.repository";
import type { DailyWorkTotal } from "../../core/utils/employee-work";
import { monthlyPayroll } from "../../core/utils/payroll";
import { Fragment, useEffect, useState } from "react";
import { expenseCategories, subscribeExpenses, type Expense } from "../../core/services/repositories/expense.repository";
import { subscribeFinance, subscribeFinanceProjects, type FinanceEntry, type FinanceProject } from "../../core/services/repositories/finance.repository";
import { jobDisplayId, subscribeJobs, type JobRecord } from "../../core/services/repositories/jobs.repository";
import { paymentSlots, subscribeOutsourcing, type OutsourceContract } from "../../core/services/repositories/outsourcing.repository";
import { employmentDate } from "../../core/utils/employee-pay";
import { contractRecognitionDate, isRecognizedJob, summarizeFinance } from "./finance-summary";

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

const percent = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
const expenseTypes = Object.keys(expenseCategories) as Expense["category"][];

const customerColors = ["#3b82d6", "#288b76", "#9b72cf", "#c97a38", "#cb5d78", "#6c8a3d", "#8391a8"];

function CustomerRevenueChart({ customers, total }: {
  customers: { name: string; revenue: number }[];
  total: number;
}) {
  const remainder = customers.slice(6).reduce((sum, customer) => sum + customer.revenue, 0);
  const segments = customers.slice(0, 6).map((customer) => ({ ...customer, key: customer.name }));
  if (remainder) segments.push({ name: "Khách hàng khác", key: "", revenue: remainder });

  let position = 0;
  const slices = segments.map((segment, index) => {
    const start = position;
    const share = segment.revenue / total;
    position += share * 100;
    const end = index === segments.length - 1 ? 100 : position;
    const color = customerColors[index];
    return { ...segment, color, share, stop: `${color} ${start}% ${end}%` };
  });

  return <div className="finance-customer-chart">
    <div className="finance-customer-donut" aria-hidden="true"
      style={{ backgroundImage: `conic-gradient(${slices.map(({ stop }) => stop).join(", ")})` }} />
    <ul aria-label="Tỷ trọng doanh thu từng khách hàng">
      {slices.map(({ key, name, share, color }) => <li key={key}>
        <span className="finance-customer-swatch" style={{ backgroundColor: color }} aria-hidden="true" />
        <span>{name}</span><strong>{percent.format(share)}</strong>
      </li>)}
    </ul>
  </div>;
}

function Metric({ label, value, highlight = false }: { label: string; value: number; highlight?: boolean }) {
  return <div className={highlight ? "finance-metric-highlight" : undefined}>
    <dt>{label}</dt><dd className={value < 0 ? "finance-negative" : undefined}>{vnd.format(value)}</dd>
  </div>;
}

export function FinanceReportPage() {
  const t = useUiText();
  const { user } = useAuth();
  const clientCatalog = useCompanies("clients");
  const partnerCatalog = useCompanies("partners");
  const [employees, setEmployees] = useState<EmployeeRecord[] | null>(null);
  const [compensation, setCompensation] = useState<Record<string, EmployeeCompensation> | null>(null);
  const [overtime, setOvertime] = useState<OvertimeRequest[] | null>(null);
  const [workTotals, setWorkTotals] = useState<DailyWorkTotal[] | null>(null);
  const [payrollError, setPayrollError] = useState(false);
  const [showPayrollDetails, setShowPayrollDetails] = useState(false);
  const [groupByYear, setGroupByYear] = useState(false);
  const [year, setYear] = useState(() => employmentDate().slice(0, 4));
  const [month, setMonth] = useState(() => employmentDate().slice(0, 7));
  const [jobs, setJobs] = useState<JobRecord[] | null>(null);
  const [entries, setEntries] = useState<FinanceEntry[] | null>(null);
  const [projects, setProjects] = useState<FinanceProject[] | null>(null);
  const [outsourceRecords, setOutsourcing] = useState<OutsourceContract[] | null>(null);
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

  useEffect(() => {
    if (!user) return;
    const failed = () => setPayrollError(true);
    const stop = [
      subscribeEmployees(user.uid, hrQueryRole(user), setEmployees, failed),
      subscribeEmployeeCompensation(setCompensation, failed),
      subscribeOvertime(null, setOvertime, failed),
      subscribeDailyWorkTotals(null, setWorkTotals, failed)
    ];
    return () => stop.forEach((unsubscribe) => unsubscribe());
  }, [user]);

  const outsourcing = outsourceRecords?.map((contract) => {
    const partner = findCompany(partnerCatalog, contract.supplier, contract.supplierTag);
    return { ...contract, supplier: partner ? companyDisplayName(partner) : contract.supplier };
  });
  const jobMap = new Map(jobs?.map((job) => [job.id, job]));
  const report = jobs && entries && projects && outsourcing && expenses
    ? summarizeFinance(groupByYear ? year : month, entries, projects, outsourcing, expenses, jobMap) : null;

  const availableYears = [...new Set([
    year, month.slice(0, 4), employmentDate().slice(0, 4),
    ...(entries ?? []).map((entry) => entry.date.slice(0, 4)),
    ...(projects ?? []).flatMap((project) => {
      const job = jobMap.get(project.jobId);
      return isRecognizedJob(job) ? [contractRecognitionDate(project, job)?.slice(0, 4)] : [];
    }),
    ...(outsourcing ?? []).flatMap((contract) => [
      contract.signedDate.slice(0, 4),
      ...paymentSlots.map((slot) => contract[slot]?.date.slice(0, 4))
    ]),
    ...(expenses ?? []).map((expense) => expense.date.slice(0, 4))
  ].filter((value): value is string => Boolean(value)))].sort().reverse();

  const trendYear = groupByYear ? year : month.slice(0, 4);
  const today = employmentDate();
  const payrollReady = employees && compensation && overtime && workTotals && !payrollError;
  const months = jobs && entries && projects && outsourcing && expenses ? Array.from({ length: 12 }, (_, index) => {
    const period = trendYear + "-" + String(index + 1).padStart(2, "0");
    const summary = summarizeFinance(period, entries, projects, outsourcing, expenses, jobMap);
    const payroll = payrollReady
      ? monthlyPayroll(period, today, employees, compensation, overtime, workTotals)
      : { base: 0, overtime: 0, incompleteEmployees: 0, incompleteOvertime: 0 };
    const recorded = summary.expenseBreakdown.get("payroll") ?? 0;
    const bonus = summary.expenseBreakdown.get("payroll_bonus") ?? 0;
    const payrollAdjustment = Math.max(0, payroll.base + payroll.overtime - recorded);
    return { period, monthNumber: index + 1, revenue: summary.revenue, received: summary.received,
      estimatedProfit: summary.estimatedProfit - payrollAdjustment, payroll, payrollAdjustment, bonus };
  }) : [];
  const payrollSummary = months.filter((item) => groupByYear || item.period === month).reduce((sum, item) => ({
    base: sum.base + item.payroll.base,
    overtime: sum.overtime + item.payroll.overtime,
    bonus: sum.bonus + item.bonus,
    adjustment: sum.adjustment + item.payrollAdjustment,
    incompleteEmployees: sum.incompleteEmployees + item.payroll.incompleteEmployees,
    incompleteOvertime: sum.incompleteOvertime + item.payroll.incompleteOvertime
  }), { base: 0, overtime: 0, bonus: 0, adjustment: 0, incompleteEmployees: 0, incompleteOvertime: 0 });
  const [inspectedPeriod, setInspectedPeriod] = useState("");
  const inspectedMonth = months.find((item) => item.period === inspectedPeriod) ??
    months.find((item) => item.period === (!groupByYear ? month : employmentDate().slice(0, 7))) ??
    [...months].reverse().find((item) => item.revenue || item.received || item.estimatedProfit) ?? months[0];
  const series = [
    { key: "revenue", label: "Doanh thu" },
    { key: "received", label: "Thực thu" },
    { key: "estimatedProfit", label: "Lợi nhuận ước tính" }
  ] as const;
  const amounts = months.flatMap((item) => series.map(({ key }) => item[key]));
  const maximum = Math.max(1, ...amounts);
  const minimum = Math.min(0, ...amounts);
  const range = maximum - minimum;
  const zero = -minimum / range * 100;
  const customerTotals = new Map<string, { name: string; revenue: number }>();
  for (const row of report?.rows ?? []) {
    if (!row.revenue) continue;
    const job = jobMap.get(row.id);
    const customerName = job?.customer?.trim() ?? "";
    const match = findCompany(clientCatalog, customerName, job?.customerTag);
    const name = match?.company ?? (customerName || "Chưa có khách hàng");
    const key = match?.id ?? companyTag(name);
    const customer = customerTotals.get(key) ?? { name, revenue: 0 };
    customer.revenue += row.revenue;
    customerTotals.set(key, customer);
  }
  const customers = [...customerTotals.values()].sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name, "vi"));

  return <div className="stack-gap">
    <section className="panel stack-gap">
      <header className="ms-work-heading"><h2><UiText id="Financial report" /></h2>
        <div className="hr-filters finance-period-filters">
          <label><UiText id="View by" /> <select value={groupByYear ? "year" : "month"}
            onChange={(event) => { setInspectedPeriod(""); setGroupByYear(event.target.value === "year"); }}>
            <option value="month"><UiText id="Month" /></option>
            <option value="year"><UiText id="Year" /></option>
          </select></label>
          {groupByYear ? <label><UiText id="Report year" /> <select value={year} onChange={(event) => { setInspectedPeriod(""); setYear(event.target.value); }}>
            {availableYears.map((option) => <option key={option}>{option}</option>)}
          </select></label> : <label><UiText id="Report month" /> <input type="month" value={month}
            onChange={(event) => {
              const selectedMonth = event.target.value;
              if (!selectedMonth) return;
              setInspectedPeriod("");
              setMonth(selectedMonth);
              setYear(selectedMonth.slice(0, 4));
            }} /></label>}
        </div>
      </header>
      {error ? <p className="error-text" role="alert">{error}</p> : !report ? <p role="status">Đang tải dữ liệu Finance…</p> : <>
        <dl className="finance-metrics">
          <Metric label={t("Tổng doanh thu")} value={report.revenue} highlight />
          <Metric label={t("Thực thu (thực nhận)")} value={report.received} />
          <Metric label={t("Thực chi")} value={report.paid} />
          <Metric label={t("Dòng tiền ròng")} value={report.received - report.paid} highlight />
          <Metric label={t("Lợi nhuận ước tính")} value={report.estimatedProfit - payrollSummary.adjustment} highlight />
          <Metric label={t("Còn phải thu")} value={report.due} />
          <Metric label={t("Outsource còn phải trả")} value={report.outsourceDue} />
        </dl>
        {(!payrollReady || payrollSummary.incompleteEmployees > 0 || payrollSummary.incompleteOvertime > 0) &&
          <p className="muted" role="status">{payrollError ? "Không tải đủ dữ liệu lương. Báo cáo đang dùng các khoản chi đã ghi." :
            !payrollReady ? "Đang đối chiếu lương và OT…" :
            `Lương ước tính còn thiếu dữ liệu ở ${payrollSummary.incompleteEmployees} hồ sơ theo tháng và ${payrollSummary.incompleteOvertime} phiếu OT.`}</p>}
        <details className="finance-report-method">
          <summary><UiText id="How totals are calculated" /></summary>
          <ul>
            <li>Doanh thu gồm giá trị hợp đồng đã gồm VAT của job đã reward, đang làm, đang nghiệm thu hoặc đã xong. Kỳ ghi nhận lấy ngày đầu tiên có dữ liệu theo thứ tự ngày reward, ngày xuất hóa đơn, ngày brief và ngày tạo job.</li>
            <li>Thực thu (thực nhận) là tiền khách đã trả. Thực chi gồm chi phí đã ghi và các đợt thanh toán outsource, theo ngày giao dịch.</li>
            <li>Lợi nhuận ước tính = doanh thu − chi phí ước tính − giá trị hợp đồng outsource ký trong kỳ.</li>
            <li>Còn phải thu và outsource còn phải trả là số dư tính đến hết kỳ đang xem.</li>
          </ul>
        </details>
        {report.undatedContracts.length > 0 && <details className="finance-report-method">
          <summary>{report.undatedContracts.length} hợp đồng cần bổ sung ngày reward hoặc ngày xuất hóa đơn · {vnd.format(report.undatedContracts.reduce((total, project) => total + project.contractVnd, 0))}</summary>
          <p>Các giá trị dưới đây đang chờ xác định kỳ doanh thu và công nợ.</p>
          <ul>{report.undatedContracts.map((project) => <li key={project.jobId}>
            {jobMap.get(project.jobId)?.name ?? project.jobId} · {vnd.format(project.contractVnd)}
          </li>)}</ul>
        </details>}
      </>}
    </section>
    {!error && report && <>
      <section className="panel stack-gap finance-report-section">
        <h3>Doanh thu và lợi nhuận theo tháng · {trendYear}</h3>
        <ul className="finance-chart-legend">
          {series.map(({ key, label }) => <li key={key}><span className={`finance-chart-${key}`} />{t(label)}</li>)}
        </ul>
        <div className="hr-scroll">
          <div className="finance-chart" role="group" aria-label={`Các chỉ số theo tháng năm ${trendYear}`}>
            {months.map((item) => (
              <button key={item.period} type="button" className="finance-chart-month"
                aria-label={`Tháng ${item.monthNumber}. ${series.map(({ key, label }) => label + " " + vnd.format(item[key])).join(". ")}`}
                aria-pressed={item.period === inspectedMonth?.period} onClick={() => setInspectedPeriod(item.period)}>
                <span className="finance-chart-plot" aria-hidden="true">
                  <span className="finance-chart-zero" style={{ bottom: zero + "%" }} />
                  {series.map(({ key }) => (
                    <span className="finance-chart-slot" key={key}>
                      <span className={`finance-chart-bar finance-chart-${key}${key === "estimatedProfit" && item[key] < 0 ? " finance-chart-loss" : ""}`} style={{
                        bottom: (zero + Math.min(0, item[key]) / range * 100) + "%",
                        height: Math.abs(item[key]) / range * 100 + "%"
                      }} />
                    </span>
                  ))}
                </span>
                <span>T{item.monthNumber}</span>
              </button>
            ))}
          </div>
        </div>
        {inspectedMonth && <p className="finance-chart-values">
          <strong><UiText id="Month" /> {inspectedMonth.monthNumber}</strong>
          {series.map(({ key, label }) => <span key={key}>{t(label)} <strong>{vnd.format(inspectedMonth[key])}</strong></span>)}
        </p>}
        <details className="finance-report-method">
          <summary><UiText id="View 12-month data" /></summary>
          <div className="hr-scroll"><table className="hr-table">
            <thead><tr><th scope="col"><UiText id="Month" /></th>
              {series.map(({ key, label }) => <th scope="col" key={key}>{t(label)}</th>)}
            </tr></thead>
            <tbody>{months.map((item) => <tr key={item.period}>
              <th scope="row"><UiText id="Month" /> {item.monthNumber}</th>
              {series.map(({ key }) => <td key={key} className={item[key] < 0 ? "finance-negative" : undefined}>
                {vnd.format(item[key])}
              </td>)}
            </tr>)}</tbody>
          </table></div>
        </details>
      </section>
      <div className="finance-report-grid">
        <section className="panel stack-gap finance-report-section">
          <h3><UiText id="Revenue by client" /></h3>
          {customers.length ? <>
            <CustomerRevenueChart customers={customers} total={report.revenue} />
            <details className="finance-report-method">
              <summary><UiText id="View customer details" /></summary>
              <div className="hr-scroll"><table className="hr-table">
                <thead><tr><th scope="col"><UiText id="Client" /></th><th scope="col"><UiText id="Revenue" /></th><th scope="col">Tỷ trọng</th></tr></thead>
                <tbody>{customers.map((customer) => <tr key={customer.name}>
                  <th scope="row">{customer.name}</th><td>{vnd.format(customer.revenue)}</td>
                  <td>{percent.format(customer.revenue / report.revenue)}</td>
                </tr>)}</tbody>
              </table></div>
            </details>
          </> : <p className="muted">Chưa có doanh thu trong kỳ.</p>}
        </section>
        <section className="panel stack-gap finance-report-section">
          <h3><UiText id="Expense breakdown" /></h3>
          <div className="hr-scroll"><table className="hr-table">
            <thead><tr><th scope="col"><UiText id="Expense type" /></th><th scope="col"><UiText id="Estimated cost" /></th><th scope="col"><UiText id="Paid" /></th></tr></thead>
            <tbody>{expenseTypes.filter((category) => category !== "payroll_bonus").map((category) => {
              const paid = report.expenseBreakdown.get(category) ?? 0;
              if (category !== "payroll") return <tr key={category}>
                <th scope="row">{t(expenseCategories[category])}</th><td>{vnd.format(paid)}</td><td>{vnd.format(paid)}</td>
              </tr>;

              return <Fragment key={category}>
                <tr>
                  <th scope="row">
                    <button type="button" className="finance-payroll-toggle" aria-expanded={showPayrollDetails}
                      onClick={() => setShowPayrollDetails((visible) => !visible)}>
                      <span aria-hidden="true">{showPayrollDetails ? "▾" : "▸"}</span> Lương
                    </button>
                  </th>
                  <td>{vnd.format(paid + payrollSummary.bonus + payrollSummary.adjustment)}</td>
                  <td>{vnd.format(paid + payrollSummary.bonus)}</td>
                </tr>
                {showPayrollDetails && <>
                  <tr className="finance-payroll-detail">
                    <th scope="row">Lương cơ bản</th><td>{payrollReady ? vnd.format(payrollSummary.base) : "—"}</td><td>—</td>
                  </tr>
                  <tr className="finance-payroll-detail">
                    <th scope="row">OT đã duyệt và đối chiếu</th><td>{payrollReady ? vnd.format(payrollSummary.overtime) : "—"}</td><td>—</td>
                  </tr>
                  <tr className="finance-payroll-detail">
                    <th scope="row">Thưởng đã ghi</th><td>{vnd.format(payrollSummary.bonus)}</td><td>{vnd.format(payrollSummary.bonus)}</td>
                  </tr>
                </>}
              </Fragment>;
            })}</tbody>
            <tfoot><tr><th scope="row"><UiText id="Total expenses" /></th>
              <td>{vnd.format(report.otherPaid + payrollSummary.adjustment)}</td><td>{vnd.format(report.otherPaid)}</td>
            </tr></tfoot>
          </table></div>
          <p className="muted">Mỗi tháng, chi phí lương lấy mức cao hơn giữa lương cơ bản cộng OT và tiền lương đã thanh toán, sau đó cộng thưởng.</p>
        </section>
      </div>
      <section className="panel stack-gap finance-report-section">
        <h3>Outsourcing</h3>
        <dl className="finance-metrics">
          <Metric label={t("Giá trị hợp đồng ký trong kỳ")} value={report.outsourceCommitted} />
          <Metric label={t("Đã thanh toán trong kỳ")} value={report.outsourcePaid} />
          <Metric label={t("Còn phải trả")} value={report.outsourceDue} />
        </dl>
        {report.suppliers.length ? <div className="hr-scroll"><table className="hr-table">
          <thead><tr><th scope="col">Đơn vị outsource</th><th scope="col">Hợp đồng còn phải trả</th><th scope="col" aria-sort="descending">Còn phải trả</th></tr></thead>
          <tbody>{report.suppliers.map((supplier) => <tr key={supplier.name}>
            <th scope="row">{supplier.name}</th><td>{supplier.contracts}</td><td>{vnd.format(supplier.due)}</td>
          </tr>)}</tbody>
        </table></div> : <p className="muted">Chưa có số dư phải trả cho đơn vị outsource trong kỳ.</p>}
      </section>
      <section className="panel stack-gap">
        <h3><UiText id="Revenue and receivables by job" /></h3>
        {report.rows.length ? <div className="hr-scroll"><table className="hr-table">
          <thead><tr>{["Job", "Doanh thu", "Thực thu", "Còn phải thu", "Outsource đã trả", "Outsource còn phải trả"]
            .map((label) => <th key={t(label)} scope="col">{t(label)}</th>)}</tr></thead>
          <tbody>{report.rows.sort((a, b) => b.due - a.due || b.outsourceDue - a.outsourceDue).map((row) => {
            const job = jobMap.get(row.id);
            return <tr key={row.id}><th scope="row">{job ? `${job.name} · ${jobDisplayId(job)}` : jobDisplayId(row.id)}</th>
              <td>{vnd.format(row.revenue)}</td><td>{vnd.format(row.received)}</td><td>{vnd.format(row.due)}</td>
              <td>{vnd.format(row.outsourcePaid)}</td><td>{vnd.format(row.outsourceDue)}</td></tr>;
          })}</tbody>
        </table></div> : <p className="muted">Chưa có phát sinh hoặc công nợ theo job trong kỳ này.</p>}
      </section>
      <section className="panel stack-gap finance-report-section">
        <h3><UiText id="Loans" /></h3><p className="muted">Sẽ hiển thị khi có dữ liệu từ tab Khoản vay.</p>
      </section>
    </>}
  </div>;
}
