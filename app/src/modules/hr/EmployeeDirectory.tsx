import { ColumnPicker, useColumnVisibility } from "../../core/components/ColumnPicker";
import { requiredWorkMinutes, standardWorkdays } from "../../core/utils/employee-work";
import { MoneyInput } from "../../core/components/MoneyInput";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { EmployeeRecord, EmploymentStatus, LeaveRequestRecord } from "../../core/types/domain";
import {
  saveEmployeeChanges, subscribeEmployeeCompensation, type EmployeeChange, type EmployeeCompensation, type OfficialEmployeeProfile
} from "../../core/services/repositories/employee-profiles.repository";
import { employeeDate, monthlySalary, parseEmployeeCsv } from "./employee-csv";

import { normalizeEmployeeEmails, shareEmployeeEmail } from "./employee-email";

import { employeePay, employmentDate, employmentStatusLabels, probationEndDate } from "../../core/utils/employee-pay";

import { buildEmployeeCode, isChiefExecutive, isShortEmployeeCode, nextEmployeeCodeNumber, normalizeEmployeeCode } from "../../core/utils/employee-code";

import { employeeJobTitles, matchEmployeeJobTitle, type EmployeeJobTitle } from "./employee-job-title";

import { EmployeeWorkSettings } from "./EmployeeWorkSettings";

const officialLabels: Record<keyof OfficialEmployeeProfile, string> = {
  sourcePeriod: "Kỳ dữ liệu", birthDate: "Ngày sinh", identityNumber: "CCCD",
  socialInsuranceNumber: "Mã BHXH", taxCode: "Mã số thuế", probationDate: "Ngày thử việc",
  contractDate: "Ngày ký HĐLĐ", insuranceBook: "Sổ BHXH", unlabeledPayVnd: "Khoản lương không có tiêu đề",
  dailyPayVnd: "Lương ngày", hourlyPayVnd: "Lương giờ", endDate: "Ngày kết thúc",
  remarks: "Ghi chú", notes: "Note", overtimeNote: "Cách tính OT"
};
const personalFields = ["birthDate", "identityNumber", "taxCode", "socialInsuranceNumber", "insuranceBook"] as const;
const contractFields = ["contractDate", "endDate"] as const;
const payrollFields = ["sourcePeriod", "unlabeledPayVnd"] as const;
const editableKeys = [...personalFields, ...contractFields, ...payrollFields, "probationDate"] as const;

function combinedNote(profile?: OfficialEmployeeProfile) {
  return [...new Set([profile?.notes?.trim(), profile?.remarks?.trim()].filter(Boolean))].join("\n\n");
}
const officialMoney = new Set<keyof OfficialEmployeeProfile>(["unlabeledPayVnd", "dailyPayVnd", "hourlyPayVnd"]);
const officialDates = new Set<keyof OfficialEmployeeProfile>(["birthDate", "probationDate", "contractDate", "endDate"]);
const normalizeName = (name: string) => name.trim().normalize("NFC").replace(/\s+/g, " ").toLowerCase();

const vnd = new Intl.NumberFormat("vi-VN");
function tenure(startDate: string | null, end: string) {
  if (!startDate) return "—";
  const [year, month, day] = startDate.slice(0, 10).split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  const months = Math.max(0, (endYear - year) * 12 + endMonth - month - Number(endDay < day));
  return months >= 12 ? `${Math.floor(months / 12)} năm ${months % 12} tháng` : `${months} tháng`;
}

function approvedDays(requests: LeaveRequestRecord[], month: string) {
  const days = new Map<string, Set<number>>();
  if (!/^\d{4}-\d{2}$/.test(month)) return days;
  const first = new Date(month + "-01T00:00:00Z");
  const next = new Date(first);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const dayMs = 86_400_000;
  for (const request of requests) {
    if (request.status !== "approved") continue;
    const start = Math.max(+first, Date.parse(request.startDate.slice(0, 10)));
    const end = Math.min(+next - dayMs, Date.parse(request.endDate.slice(0, 10)));
    if (start > end || !Number.isFinite(start + end)) continue;
    const employeeDays = days.get(request.employeeId) ?? new Set<number>();
    for (let date = start; date <= end; date += dayMs) employeeDays.add(date);
    days.set(request.employeeId, employeeDays);
  }
  return days;
}

const dateLabel = (value?: string | null) => value?.slice(0, 10).split("-").reverse().join("/") || "—";
const payLabel = (amount?: number | null) => amount == null ? "—" : `${vnd.format(amount)} ₫`;
const jobTitleColors: Record<EmployeeJobTitle, string> = {
  CEO: "violet",
  Admin: "blue",
  "Account Executive": "amber",
  "Illustrator / Designer": "teal",
  "Motion / Editor": "rose"
};

function JobTitleBadge({ title }: { title: string }) {
  const jobTitle = matchEmployeeJobTitle(title);
  if (!title) return <>—</>;
  const color = jobTitle ? jobTitleColors[jobTitle] : "neutral";
  return <span className={`hr-job-title hr-job-title-${color}`}>{jobTitle || title}</span>;
}

function ProfileSection({ title, fields }: { title: string; fields: [string, ReactNode][] }) {
  return (
    <section className="hr-profile-section">
      <h3>{title}</h3>
      <dl>{fields.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value ?? "—"}</dd></div>
      ))}</dl>
    </section>
  );
}

function EmployeeEditorDialog({ children, onCancel }: { children: ReactNode; onCancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} className="hr-editor-dialog" aria-labelledby="hr-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}>
      {children}
    </dialog>
  );
}

function EmployeeProfile({
  employee, compensation, canViewCompensation, daysOff, currentDate, onClose, action, children
}: {
  employee: EmployeeRecord;
  compensation?: EmployeeCompensation;
  canViewCompensation: boolean;
  daysOff?: number;
  currentDate: string;
  onClose: () => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const official = canViewCompensation ? compensation?.officialProfile : undefined;
  const pay = employeePay(employee, compensation?.monthlySalaryVnd, official?.probationDate, currentDate);

  function fieldsFor(keys: (keyof OfficialEmployeeProfile)[]): [string, ReactNode][] {
    return keys.flatMap((key) => {
      const value = official?.[key];
      if (value == null || value === "") return [];
      return [[officialLabels[key], officialMoney.has(key) ? payLabel(Number(value)) :
        officialDates.has(key) ? dateLabel(String(value)) : value]];
    });
  }
  const note = combinedNote(official);
  const workdays = standardWorkdays(currentDate.slice(0, 7));
  const dailyPay = compensation?.monthlySalaryVnd != null && workdays
    ? compensation.monthlySalaryVnd / workdays
    : undefined;

  return (
    <dialog ref={dialog} className="hr-profile" aria-labelledby="hr-profile-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === dialog.current) onClose(); }}>
      <div className="hr-profile-content">
        <header className="hr-profile-header">
          <div>
            <p className="muted">{employee.employeeCode} · {employmentStatusLabels[pay.status]}</p>
            <h2 id="hr-profile-title">{employee.fullName}</h2>
          </div>
          <div className="hr-profile-actions">
            {action}
            <button type="button" className="ghost-btn" aria-label="Đóng hồ sơ" onClick={onClose}>Đóng</button>
          </div>
        </header>
        <div className="hr-profile-grid">
          <ProfileSection title="Công việc và hợp đồng" fields={[
            ["Chức danh", <JobTitleBadge title={employee.jobTitle} />],
            ["Ngày vào làm", dateLabel(employee.startDate)],
            ["Thâm niên", tenure(employee.startDate, official?.endDate || currentDate)],
            ...(daysOff === undefined ? [] : [["Ngày nghỉ đã duyệt trong tháng", daysOff] as [string, number]]),
            ...((employee.probationStartDate || official?.probationDate) ? [
              ["Ngày bắt đầu thử việc", dateLabel(employee.probationStartDate || official?.probationDate)] as [string, string]
            ] : []),
            ...fieldsFor(["contractDate", "endDate"]),
            ...(pay.probationEnds ? [["Chính thức từ", dateLabel(pay.probationEnds)] as [string, string]] : [])
          ]} />
          <ProfileSection title="Liên hệ và hồ sơ cá nhân" fields={[
            ["Email cá nhân", employee.email || "—"], ["Email công ty", employee.companyEmail || "—"],
            ["Điện thoại", employee.phone || "—"],
            ...fieldsFor(["birthDate", "identityNumber", "taxCode", "socialInsuranceNumber", "insuranceBook"])
          ]} />
          {canViewCompensation && <ProfileSection title="Lương và kỳ dữ liệu" fields={[
            ["Lương net chính thức", payLabel(compensation?.monthlySalaryVnd)],
            ["Lương net áp dụng", payLabel(pay.netSalaryVnd)],
            ["Mức áp dụng", pay.status === "resigned" ? "0% · Không cộng vào chi phí" :
              pay.status === "probation" ? "85% · Thử việc 2 tháng" : "100% · Chính thức"],
            ["Lương ngày", payLabel(dailyPay === undefined ? undefined : Math.round(dailyPay))],
            ["Lương giờ", payLabel(dailyPay === undefined ? undefined : Math.round(dailyPay / (requiredWorkMinutes / 60)))],
            ...fieldsFor([...payrollFields])
          ]} />}
          {note && <div className="hr-profile-notes"><ProfileSection title="Ghi chú" fields={[["Note", <span className="hr-note-text">{note}</span>]]} /></div>}
        </div>
        {children}
      </div>
    </dialog>
  );
}

interface Props {
  employees: EmployeeRecord[];
  leaves: LeaveRequestRecord[];
  leaveReady: boolean;
  canEdit: boolean;
  canViewPay: boolean;
  canLink: boolean;
  uid: string;
  loading: boolean;
  onDelete: (id: string) => Promise<void>;
  onAdd: () => void;
  addNotice: string | null;
}

export function EmployeeDirectory({ employees, leaves, leaveReady, canEdit, canViewPay, canLink, uid, loading, onDelete, onAdd, addNotice }: Props) {
  const [compensation, setCompensation] = useState<Record<string, EmployeeCompensation>>({});
  const [salaryReady, setSalaryReady] = useState(false);
  const [search, setSearch] = useState("");
  const columnVisibility = useColumnVisibility();
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("name");
  const [currentDate, setCurrentDate] = useState(employmentDate);
  const [month, setMonth] = useState(() => employmentDate().slice(0, 7));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [edited, setEdited] = useState<{ profile: EmployeeRecord; salary: number | null; compensation?: EmployeeCompensation } | null>(null);
  const [preview, setPreview] = useState<{ changes: EmployeeChange[]; errors: string[]; warnings: string[]; ignored: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!canViewPay) return;
    return subscribeEmployeeCompensation((records) => {
      setCompensation(records);
      setSalaryReady(true);
    }, () => {
      setSalaryReady(false);
      setError("Could not load employee salaries.");
    });
  }, [canViewPay, uid]);

  useEffect(() => {
    const clock = window.setInterval(() => setCurrentDate(employmentDate()), 60_000);
    return () => window.clearInterval(clock);
  }, []);

  const days = approvedDays(leaves, month);
  const payByEmployee = Object.fromEntries(employees.map((employee) => {
    const record = compensation[employee.id];
    return [employee.id, employeePay(employee, record?.monthlySalaryVnd, record?.officialProfile?.probationDate, currentDate)];
  }));
  const rows = employees.filter((row) => {
    const keyword = search.trim().toLowerCase();
    return (!status || payByEmployee[row.id].status === status) &&
      [row.employeeCode, ...(row.employeeCodeAliases ?? []), row.fullName, row.email, row.jobTitle, matchEmployeeJobTitle(row.jobTitle)].some((value) => value.toLowerCase().includes(keyword));
  }).sort((a, b) => {
    if (sort === "salary" && canViewPay) return (payByEmployee[b.id].netSalaryVnd ?? -1) - (payByEmployee[a.id].netSalaryVnd ?? -1);
    if (sort === "tenure") return (a.startDate ?? "\uffff").localeCompare(b.startDate ?? "\uffff");
    if (sort === "leave" && canViewPay && leaveReady) return (days.get(b.id)?.size ?? 0) - (days.get(a.id)?.size ?? 0);
    return a.fullName.localeCompare(b.fullName, "vi");
  });

  const hasLegacyCodes = employees.some((employee) => !isShortEmployeeCode(employee.employeeCode));
  const selected = employees.find((employee) => employee.id === selectedId);

  function closeProfile() {
    setSelectedId(null);
    setEdited(null);
  }

  function updateEmployeeCodes() {
    let nextSequence = nextEmployeeCodeNumber(employees.map((employee) => employee.employeeCode));
    const changes = employees.filter((employee) => !isShortEmployeeCode(employee.employeeCode))
      .sort((first, second) => Number(isChiefExecutive(second.jobTitle)) - Number(isChiefExecutive(first.jobTitle)) ||
        first.fullName.localeCompare(second.fullName, "vi") || first.id.localeCompare(second.id))
      .map((current) => ({
        current,
        fields: {
          fullName: current.fullName,
          employeeCode: buildEmployeeCode(nextSequence++, current.fullName),
          employeeCodeAliases: [...new Set([...(current.employeeCodeAliases ?? []), current.employeeCode].filter(Boolean))]
        }
      }));
    void save(changes, `Đã cập nhật ${changes.length} mã nhân viên.`);
  }

  async function readFile(file: File) {
    setBusy(true);
    setError("");
    setNotice("");
    setPreview(null);
    try {
      if (file.size > 2_000_000) throw new Error("Choose a CSV file smaller than 2 MB.");
      const { employees: imported, errors, warnings, ignored } = parseEmployeeCsv(await file.text(), file.name);
      const targets = new Set<string>();
      let nextSequence = nextEmployeeCodeNumber(employees.map((employee) => employee.employeeCode));
      const changes = imported.flatMap(({ fields, salary, officialProfile }) => {
        const matches = employees.filter((row) => {
          const incoming = normalizeEmployeeCode(fields.employeeCode);
          if ([row.employeeCode, ...(row.employeeCodeAliases ?? [])].some((code) => normalizeEmployeeCode(code) === incoming)) return true;
          if (!officialProfile) return false;
          const existingId = compensation[row.id]?.officialProfile?.identityNumber;
          if (existingId && officialProfile.identityNumber) return existingId === officialProfile.identityNumber;
          if (fields.email && row.email) return shareEmployeeEmail(fields.email, row.email);
          return normalizeName(fields.fullName) === normalizeName(row.fullName);
        });
        if (matches.length > 1) {
          errors.push(`Employee code ${fields.employeeCode} matches multiple existing profiles.`);
          return [];
        }
        const current = matches[0];
        const currentSalary = current ? compensation[current.id]?.monthlySalaryVnd ?? null : null;
        if (current) {
          if (targets.has(current.id)) {
            errors.push(`Multiple rows match employee code ${current.employeeCode}.`);
            return [];
          }
          targets.add(current.id);
          fields.employeeCode = current.employeeCode;
          if (officialProfile && fields.status === "probation" && current.status !== "active") {
            delete fields.status;
          }
        }
        if (!current) {
          const sourceCode = normalizeEmployeeCode(fields.employeeCode);
          fields.employeeCode = buildEmployeeCode(nextSequence++, fields.fullName);
          if (sourceCode !== fields.employeeCode) fields.employeeCodeAliases = [sourceCode];
        }
        const existing = current ? compensation[current.id] : undefined;
        if (officialProfile && existing?.officialProfile?.sourcePeriod && officialProfile.sourcePeriod &&
            officialProfile.sourcePeriod < existing.officialProfile.sourcePeriod) {
          errors.push(`Employee code ${fields.employeeCode} already has a newer HR record.`);
          return [];
        }
        const privateChanges = officialProfile && Object.fromEntries(Object.entries(officialProfile)
          .filter(([key, value]) => existing?.officialProfile?.[key as keyof OfficialEmployeeProfile] !== value));
        const details = privateChanges && Object.keys(privateChanges).length ? privateChanges : undefined;
        if (current && !details && (salary === undefined || salary === currentSalary) &&
          Object.entries(fields).every(([key, value]) => current[key as keyof EmployeeRecord] === value)) return [];
        return [{ current, fields, salary, currentSalary, officialProfile: details, compensationRevision: existing?.revision }];
      });
      setPreview({ changes, errors, warnings, ignored });
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save(changes: EmployeeChange[], success: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await saveEmployeeChanges(changes, uid);
      setEdited(null);
      setPreview(null);
      setNotice(success);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function renderOfficialField(key: keyof OfficialEmployeeProfile) {
    const value = edited?.compensation?.officialProfile?.[key];
    return (
      <label key={key}>{officialLabels[key]}
        {key === "unlabeledPayVnd" ? <MoneyInput name={key} amount={value as number | undefined} />
          : <input name={key} type={officialDates.has(key) ? "date" : key === "sourcePeriod" ? "month" : "text"}
              defaultValue={value ?? ""} />}
      </label>
    );
  }

  function saveEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edited) return;
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    try {
      const fullName = value("fullName");
      if (!fullName) throw new Error("Full name is required.");
      const rawEmail = value("email");
      const email = rawEmail === edited.profile.email.trim() ? edited.profile.email : normalizeEmployeeEmails(rawEmail);
      const salary = monthlySalary(value("salary"));
      const details = edited.compensation?.officialProfile;
      const nextStatus = value("status") as EmploymentStatus;
      const startDate = employeeDate(value("startDate")) || null;
      const probationDate = employeeDate(value("probationDate"));
      if (nextStatus === "probation" && !probationEndDate(probationDate || startDate)) {
        throw new Error("Nhập ngày bắt đầu thử việc hoặc ngày vào làm để tính đủ 2 tháng thử việc.");
      }
      const officialProfile: OfficialEmployeeProfile = Object.fromEntries(editableKeys.flatMap((key) => {
        const input = value(key);
        const next = officialMoney.has(key) ? monthlySalary(input) :
          officialDates.has(key) ? employeeDate(input) : input;
        return (details?.[key] ?? "") === (next ?? "") ? [] : [[key, next]];
      }));
      const note = value("notes");
      if (note !== combinedNote(details)) {
        officialProfile.notes = note;
        if (details?.remarks) officialProfile.remarks = "";
      }
      void save([{
        current: edited.profile,
        currentSalary: edited.salary,
        officialProfile: officialProfile && Object.keys(officialProfile).length ? officialProfile : undefined,
        compensationRevision: edited.compensation?.revision,
        salary: salary === edited.salary ? undefined : salary,
        fields: {
          employeeCode: edited.profile.employeeCode, fullName, email,
          companyEmail: value("companyEmail"),
          phone: value("phone") || null, jobTitle: value("jobTitle"),
          startDate,
          probationStartDate: probationDate || null,
          status: nextStatus
        }
      }], "Employee saved.");
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  const columns: { id: string; label: string; numeric?: boolean; cell: (row: EmployeeRecord) => ReactNode }[] = [
    { id: "code", label: "Mã nhân viên", cell: (row) => <span className="hr-code">{row.employeeCode}</span> },
    { id: "title", label: "Chức danh", cell: (row) => <JobTitleBadge title={row.jobTitle} /> },
    { id: "status", label: "Trạng thái", cell: (row) => (
      <span className={`hr-status hr-status-${payByEmployee[row.id].status}`}>{employmentStatusLabels[payByEmployee[row.id].status]}</span>
    ) },
    { id: "start", label: "Ngày vào làm", cell: (row) => dateLabel(row.startDate) },
    { id: "tenure", label: "Thâm niên", cell: (row) => (
      payByEmployee[row.id].status !== "resigned" ? tenure(row.startDate, currentDate) : "—"
    ) },
  ];
  if (canViewPay) columns.push(
    { id: "net", label: "Net chính thức", numeric: true, cell: (row) => (
      salaryReady ? payLabel(compensation[row.id]?.monthlySalaryVnd) : "—"
    ) },
    { id: "applied", label: "Net áp dụng", numeric: true, cell: (row) => (
      salaryReady ? payLabel(payByEmployee[row.id].netSalaryVnd) : "—"
    ) },
    { id: "leave", label: "Ngày nghỉ đã duyệt", numeric: true, cell: (row) => (
      month && leaveReady ? days.get(row.id)?.size ?? 0 : "—"
    ) },
  );
  const visibleColumns = columns.filter(({ id }) => columnVisibility.isVisible(id));

  return (
    <section className="panel stack-gap hr-directory">
      <div className="hr-directory-toolbar">
        <h2>Danh sách nhân sự</h2>
        {canEdit && (
          <div className="hr-directory-import">
            {hasLegacyCodes &&
            <button type="button" className="ghost-btn" disabled={loading || busy || !!preview || !!selected}
              onClick={updateEmployeeCodes}>Cập nhật mã nhân viên</button>}
          <label>Nhập CSV nhân sự <input type="file" accept=".csv,text/csv" disabled={loading || !salaryReady || busy || hasLegacyCodes}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void readFile(file);
              }} /></label>

            <button type="button" className="primary-btn" disabled={loading || busy || hasLegacyCodes}
              onClick={onAdd}>Thêm nhân sự</button>
          </div>
        )}
      </div>
      {addNotice && <p role="status">{addNotice}</p>}
      {notice && !selected && <p role="status">{notice}</p>}
      {!selected && error && <p className="error-text" role="alert">{error}</p>}
      {preview && canEdit && (
        <div className="stack-gap">
          <h3>Xem trước dữ liệu nhập</h3>
          <p>{preview.changes.filter((change) => !change.current).length} new · {preview.changes.filter((change) => change.current).length} updates</p>
          {preview.warnings.length > 0 && <ul>{preview.warnings.map((message) => <li key={message}>{message}</li>)}</ul>}
          {preview.ignored.length > 0 && <p>Unused columns: {preview.ignored.join(", ")}</p>}
          {preview.errors.length > 0 && <ul className="error-text">{preview.errors.map((message) => <li key={message}>{message}</li>)}</ul>}
          <div className="hr-scroll">
            <table className="hr-table">
              <thead><tr><th>Code</th><th>Name</th><th>Changes</th></tr></thead>
              <tbody>{preview.changes.map(({ current, fields, salary, currentSalary, officialProfile }) => (
                <tr key={fields.employeeCode}>
                  <td>{fields.employeeCode}</td><td>{fields.fullName}</td>
                  <td>{Object.entries(fields).filter(([key, value]) => key !== "employeeCode" && key !== "employeeCodeAliases" && key !== "fullName" &&
                    current?.[key as keyof EmployeeRecord] !== value).map(([key, value]) => (
                      <div key={key}>{key}: {String(current?.[key as keyof EmployeeRecord] || "—")} → {String(value)}</div>
                    ))}
                    {current && current.fullName !== fields.fullName && <div>Name: {current.fullName} → {fields.fullName}</div>}
                    {officialProfile && <div>{Object.keys(officialProfile).map((key) => officialLabels[key as keyof OfficialEmployeeProfile]).join(", ")}</div>}
                    {salary != null && salary !== currentSalary &&
                      <div>Monthly salary: {currentSalary == null ? "—" : vnd.format(currentSalary)} → {vnd.format(salary)} VND</div>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="inline-actions">
            <button type="button" className="primary-btn" disabled={busy || !salaryReady || !!preview.errors.length || !preview.changes.length}
              onClick={() => void save(preview.changes, `Saved ${preview.changes.length} employee records.`)}>Xác nhận nhập</button>
            <button type="button" disabled={busy} onClick={() => setPreview(null)}>Hủy nhập</button>
          </div>
        </div>
      )}
      <div className="inline-actions hr-filters">
        <label>Tìm nhân viên <input placeholder="Tên, mã hoặc chức danh" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label>Trạng thái <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">Tất cả</option>
          {Object.entries(employmentStatusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        {canViewPay && <label>Tháng xem ngày nghỉ <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>}
        <label>Sắp xếp <select value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="name">Họ tên A–Z</option>
          {canViewPay && <option value="salary">Lương áp dụng cao trước</option>}
          <option value="tenure">Ngày vào làm sớm trước</option>
          {canViewPay && leaveReady && <option value="leave">Nghỉ nhiều ngày trước</option>}
        </select></label>
        <ColumnPicker columns={columns} visibility={columnVisibility} />
      </div>
      <div className="hr-table-shell hr-scroll" role="region" aria-label="Bảng danh sách nhân sự" tabIndex={0}>
        <table className="hr-table hr-directory-table" style={{ minWidth: (visibleColumns.length + 1) * 100 }}>
          <thead><tr>
            <th scope="col">Họ và tên</th>
            {visibleColumns.map(({ id, label, numeric }) => (
              <th key={id} scope="col" className={numeric ? "hr-number" : undefined}>{label}</th>
            ))}
          </tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td className="hr-empty" colSpan={visibleColumns.length + 1}>
              {loading ? "Đang tải danh sách…" : employees.length ? "Không có nhân viên phù hợp với bộ lọc." : "Chưa có hồ sơ nhân viên."}
            </td></tr>}
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row"><button type="button" className="hr-name" aria-haspopup="dialog"
                  onClick={() => { setError(""); setSelectedId(row.id); }}>
                  {row.fullName}
                </button></th>
                {visibleColumns.map(({ id, numeric, cell }) => (
                  <td key={id} className={numeric ? "hr-number" : undefined}>{cell(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="hr-table-footer muted">
        <span>{rows.length} / {employees.length} nhân viên</span>
        {canViewPay && <span>Ngày nghỉ tính theo ngày lịch trong các đơn đã duyệt.</span>}
      </div>
      {selected && <EmployeeProfile key={selected.id} employee={selected} compensation={compensation[selected.id]}
        canViewCompensation={canViewPay && salaryReady} daysOff={canViewPay && month && leaveReady ? days.get(selected.id)?.size ?? 0 : undefined}
        currentDate={currentDate}
        onClose={closeProfile}
        action={canEdit && <button type="button" className="primary-btn" disabled={busy || !salaryReady} onClick={() => {
          setError("");
          setNotice("");
          setEdited({ profile: selected, salary: compensation[selected.id]?.monthlySalaryVnd ?? null, compensation: compensation[selected.id] });
        }}>Chỉnh sửa hồ sơ</button>}>
        {!edited && error && <p className="error-text" role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {edited && canEdit && (
          <EmployeeEditorDialog key={edited.profile.id} onCancel={() => { if (!busy) setEdited(null); }}>
            <form className="hr-profile-editor" onSubmit={saveEditor}>
              <h3 id="hr-editor-title">Chỉnh sửa hồ sơ</h3>
              {error && <p className="error-text" role="alert">{error}</p>}
              <fieldset className="hr-editor-section">
                <legend>Thông tin cơ bản và liên hệ</legend>
                <div className="form-grid hr-editor-fields">
                  <label>Họ và tên <input name="fullName" defaultValue={edited.profile.fullName} required /></label>
                  <label>Email cá nhân <input name="email" inputMode="email" autoCapitalize="none" spellCheck={false}
                    defaultValue={edited.profile.email} /></label>
                  <label>Email công ty <input name="companyEmail" type="email" autoCapitalize="none" spellCheck={false}
                    defaultValue={edited.profile.companyEmail} /></label>
                  <label>Điện thoại <input name="phone" type="tel" defaultValue={edited.profile.phone ?? ""} /></label>
                </div>
              </fieldset>
              <fieldset className="hr-editor-section">
                <legend>Công việc và hợp đồng</legend>
                <div className="form-grid hr-editor-fields">
                  <label>Chức danh
                    <select name="jobTitle" defaultValue={matchEmployeeJobTitle(edited.profile.jobTitle)} required>
                      <option value="">Chọn chức danh</option>
                      {employeeJobTitles.map((title) => <option key={title}>{title}</option>)}
                    </select>
                  </label>
                  <label>Trạng thái <select name="status" defaultValue={edited.profile.status === "probation"
                    ? "probation" : payByEmployee[edited.profile.id].status}>
                    {Object.entries(employmentStatusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select></label>
                  <label>Ngày vào làm <input name="startDate" type="date" defaultValue={edited.profile.startDate?.slice(0, 10)} /></label>
                  <label>Ngày bắt đầu thử việc <input name="probationDate" type="date" defaultValue={edited.profile.probationStartDate || edited.compensation?.officialProfile?.probationDate || ""} /></label>
                  {contractFields.map(renderOfficialField)}
                </div>
              </fieldset>
              <fieldset className="hr-editor-section">
                <legend>Hồ sơ cá nhân và bảo hiểm</legend>
                <div className="form-grid hr-editor-fields">{personalFields.map(renderOfficialField)}</div>
              </fieldset>
              <fieldset className="hr-editor-section">
                <legend>Thông tin lương</legend>
                <div className="form-grid hr-editor-fields">
                  <label>Lương net chính thức (VND) <MoneyInput name="salary" amount={edited.salary} /></label>
                  {payrollFields.map(renderOfficialField)}
                </div>
              </fieldset>
              <div className="form-grid">
                <label>Note <textarea className="auto-grow-notes" name="notes" rows={3}
                  defaultValue={combinedNote(edited.compensation?.officialProfile)} /></label>
              </div>
              <div className="inline-actions">
                <button className="primary-btn" disabled={busy || !salaryReady}>Lưu thay đổi</button>
                <button type="button" className="ghost-btn" disabled={busy} onClick={() => setEdited(null)}>Hủy chỉnh sửa</button>
                <button type="button" className="danger-btn" disabled={busy} onClick={() => {
                  if (window.confirm(`Delete the profile for ${edited.profile.fullName}?`)) {
                    void onDelete(edited.profile.id);
                    closeProfile();
                  }
                }}>Xóa hồ sơ</button>
              </div>
            </form>
          </EmployeeEditorDialog>
        )}
        {canEdit && !edited && <EmployeeWorkSettings employee={selected} canLink={canLink} leaves={leaveReady ? leaves : null} />}
      </EmployeeProfile>}
    </section>
  );
}















