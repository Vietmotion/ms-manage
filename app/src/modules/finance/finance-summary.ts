import type { Expense } from "../../core/services/repositories/expense.repository";
import type { FinanceEntry, FinanceProject } from "../../core/services/repositories/finance.repository";
import type { JobRecord } from "../../core/services/repositories/jobs.repository";
import { paymentSlots, type OutsourceContract } from "../../core/services/repositories/outsourcing.repository";

export function isRecognizedJob(job?: JobRecord) {
  return job?.status === "active" && ["rewarded", "in_progress", "acceptance", "completed"].includes(job.phase ?? "in_progress");
}

export function contractRecognitionDate(project: FinanceProject, job?: JobRecord) {
  return project.rewardDate || project.invoiceDate || job?.receivedDate || job?.createdDate;
}

export function summarizeFinance(
  period: string, entries: FinanceEntry[], projects: FinanceProject[], outsourcing: OutsourceContract[], expenses: Expense[],
  jobRecords: ReadonlyMap<string, JobRecord>
) {
  const inPeriod = (date: string) => date.slice(0, period.length) === period;
  const throughPeriod = (date: string) => date.slice(0, period.length) <= period;
  const jobs = new Map<string, { revenue: number; received: number; due: number; outsourcePaid: number; outsourceDue: number }>();
  function job(id: string) {
    let row = jobs.get(id);
    if (!row) {
      row = { revenue: 0, received: 0, due: 0, outsourcePaid: 0, outsourceDue: 0 };
      jobs.set(id, row);
    }
    return row;
  }

  const contracts = new Set(projects.filter((project) => project.contractVnd > 0).map((project) => project.jobId));
  const undatedContracts: FinanceProject[] = [];
  for (const project of projects) {
    const record = jobRecords.get(project.jobId);
    if (!project.contractVnd || !isRecognizedJob(record)) continue;
    const date = contractRecognitionDate(project, record);
    if (date) {
      if (throughPeriod(date)) {
        const row = job(project.jobId);
        row.due += project.contractVnd;
        if (inPeriod(date)) row.revenue += project.contractVnd;
      }
    } else {
      undatedContracts.push(project);
    }
  }
  for (const entry of entries) {
    if (!throughPeriod(entry.date)) continue;
    if (entry.kind === "receipt") {
      const row = job(entry.jobId);
      row.due -= entry.amount;
      if (inPeriod(entry.date)) row.received += entry.amount;
    } else if (entry.kind === "charge" && !contracts.has(entry.jobId)) {
      job(entry.jobId).due += entry.amount;
    }
  }
  const suppliers = new Map<string, { name: string; contracts: number; due: number }>();
  let outsourceCommitted = 0;
  for (const contract of outsourcing) {
    let paidThroughPeriod = 0;
    for (const slot of paymentSlots) {
      const payment = contract[slot];
      if (!payment || !throughPeriod(payment.date)) continue;
      paidThroughPeriod += payment.amount;
      if (inPeriod(payment.date)) job(contract.jobId).outsourcePaid += payment.amount;
    }
    if (inPeriod(contract.signedDate)) outsourceCommitted += contract.amount;
    if (!throughPeriod(contract.signedDate)) continue;
    const due = Math.max(0, contract.amount - paidThroughPeriod);
    job(contract.jobId).outsourceDue += due;
    if (due > 0) {
      const name = contract.supplier?.trim().replace(/\s+/g, " ").normalize("NFC") || "Chưa có đơn vị";
      const key = name.toLocaleLowerCase("vi");
      const supplier = suppliers.get(key) ?? { name, contracts: 0, due: 0 };
      supplier.contracts += 1;
      supplier.due += due;
      suppliers.set(key, supplier);
    }
  }
  const expenseBreakdown = new Map<Expense["category"], number>();
  for (const expense of expenses) {
    if (inPeriod(expense.date)) expenseBreakdown.set(expense.category, (expenseBreakdown.get(expense.category) ?? 0) + expense.amount);
  }
  const rows = [...jobs].map(([id, row]) => ({ ...row, id, due: Math.max(0, row.due) }))
    .filter((row) => row.revenue || row.received || row.due || row.outsourcePaid || row.outsourceDue);
  const totals = rows.reduce((sum, row) => ({
    revenue: sum.revenue + row.revenue,
    received: sum.received + row.received,
    due: sum.due + row.due,
    outsourcePaid: sum.outsourcePaid + row.outsourcePaid,
    outsourceDue: sum.outsourceDue + row.outsourceDue
  }), { revenue: 0, received: 0, due: 0, outsourcePaid: 0, outsourceDue: 0 });
  const otherPaid = [...expenseBreakdown.values()].reduce((sum, amount) => sum + amount, 0);
  return {
    rows, ...totals, otherPaid, paid: totals.outsourcePaid + otherPaid, expenseBreakdown, undatedContracts,
    outsourceCommitted, estimatedProfit: totals.revenue - outsourceCommitted - otherPaid,
    suppliers: [...suppliers.values()].sort((a, b) => b.due - a.due || a.name.localeCompare(b.name, "vi"))
  };
}
