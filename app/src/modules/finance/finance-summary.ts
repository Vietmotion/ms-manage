import type { Expense } from "../../core/services/repositories/expense.repository";
import type { FinanceEntry, FinanceProject } from "../../core/services/repositories/finance.repository";
import { paymentSlots, type OutsourceContract } from "../../core/services/repositories/outsourcing.repository";

export function summarizeFinance(
  month: string, entries: FinanceEntry[], projects: FinanceProject[], outsourcing: OutsourceContract[], expenses: Expense[]
) {
  const inMonth = (date: string) => date.slice(0, 7) === month;
  const throughMonth = (date: string) => date.slice(0, 7) <= month;
  const jobs = new Map<string, { received: number; due: number; outsourcePaid: number; outsourceDue: number }>();
  function job(id: string) {
    let row = jobs.get(id);
    if (!row) {
      row = { received: 0, due: 0, outsourcePaid: 0, outsourceDue: 0 };
      jobs.set(id, row);
    }
    return row;
  }

  const contracts = new Set<string>();
  let undatedContracts = 0;
  for (const project of projects) {
    if (!project.contractVnd) continue;
    if (project.rewardDate) {
      contracts.add(project.jobId);
      if (throughMonth(project.rewardDate)) job(project.jobId).due += project.contractVnd;
    } else {
      undatedContracts += 1;
    }
  }
  for (const entry of entries) {
    if (!throughMonth(entry.date)) continue;
    if (entry.kind === "receipt") {
      const row = job(entry.jobId);
      row.due -= entry.amount;
      if (inMonth(entry.date)) row.received += entry.amount;
    } else if (entry.kind === "charge" && !contracts.has(entry.jobId)) {
      job(entry.jobId).due += entry.amount;
    }
  }
  for (const contract of outsourcing) {
    let paidThroughMonth = 0;
    for (const slot of paymentSlots) {
      const payment = contract[slot];
      if (!payment || !throughMonth(payment.date)) continue;
      paidThroughMonth += payment.amount;
      if (inMonth(payment.date)) job(contract.jobId).outsourcePaid += payment.amount;
    }
    if (throughMonth(contract.signedDate)) job(contract.jobId).outsourceDue += Math.max(0, contract.amount - paidThroughMonth);
  }
  const expenseBreakdown = new Map<Expense["category"], number>();
  for (const expense of expenses) {
    if (inMonth(expense.date)) expenseBreakdown.set(expense.category, (expenseBreakdown.get(expense.category) ?? 0) + expense.amount);
  }
  const rows = [...jobs].map(([id, row]) => ({ ...row, id, due: Math.max(0, row.due) }))
    .filter((row) => row.received || row.due || row.outsourcePaid || row.outsourceDue);
  const totals = rows.reduce((sum, row) => ({
    received: sum.received + row.received,
    due: sum.due + row.due,
    outsourcePaid: sum.outsourcePaid + row.outsourcePaid,
    outsourceDue: sum.outsourceDue + row.outsourceDue
  }), { received: 0, due: 0, outsourcePaid: 0, outsourceDue: 0 });
  const otherPaid = [...expenseBreakdown.values()].reduce((sum, amount) => sum + amount, 0);
  return { rows, ...totals, otherPaid, paid: totals.outsourcePaid + otherPaid, expenseBreakdown, undatedContracts };
}
