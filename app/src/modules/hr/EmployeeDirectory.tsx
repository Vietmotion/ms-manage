import { SearchInput } from "../../core/components/SearchInput";
import { UiText } from "../../core/components/UiText";
import { ColumnPicker, useColumnVisibility } from "../../core/components/ColumnPicker";
import { requiredWorkMinutes, standardWorkdays } from "../../core/utils/employee-work";
import { MoneyInput } from "../../core/components/MoneyInput";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { EmployeeRecord, EmploymentStatus, LeaveRequestRecord } from "../../core/types/domain";
import {
  saveEmployeeChanges, subscribeEmployeeCompensation, type EmployeeChange, type EmployeeCompensation, type OfficialEmployeeProfile
} from "../../core/services/repositories/employee-profiles.repository";
import { employeeDate, monthlySalary } from "./employee-csv";

import { normalizeEmployeeEmails } from "./employee-email";

import { employeePay, employeeStartDate, employmentDate, employmentStatusLabels } from "../../core/utils/employee-pay";

import { buildEmployeeCode, isChiefExecutive, isShortEmployeeCode, nextEmployeeCodeNumber } from "../../core/utils/employee-code";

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
const contractFields = ["contractDate"] as const;
const payrollFields = ["sourcePeriod"] as const;
const editableKeys = [...personalFields, ...contractFields, ...payrollFields, "endDate"] as const;

function combinedNote(profile?: OfficialEmployeeProfile) {
  return [...new Set([profile?.notes?.trim(), profile?.remarks?.trim()].filter(Boolean))].join("\n\n");
}
const officialDates = new Set<keyof OfficialEmployeeProfile>(["birthDate", "probationDate", "contractDate", "endDate"]);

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
  return <span translate="no" className={`hr-job-title hr-job-title-${color}`}>{jobTitle || title}</span>;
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
    <dialog {...{ closedby: "any" }} ref={dialog} className="hr-editor-dialog" aria-labelledby="hr-editor-title"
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
  const startDate = employeeStartDate(employee, official?.probationDate);
  const pay = employeePay(employee, compensation?.monthlySalaryVnd, official?.probationDate, currentDate);

  function fieldsFor(keys: (keyof OfficialEmployeeProfile)[]): [string, ReactNode][] {
    return keys.flatMap((key) => {
      const value = official?.[key];
      if (value == null || value === "") return [];
      return [[officialLabels[key], officialDates.has(key) ? dateLabel(String(value)) : value]];
    });
  }
  const note = combinedNote(official);
  const workdays = standardWorkdays(currentDate.slice(0, 7));
  const dailyPay = compensation?.monthlySalaryVnd != null && workdays
    ? compensation.monthlySalaryVnd / workdays
    : undefined;

  return (
    <dialog {...{ closedby: "any" }} ref={dialog} className="hr-profile" aria-labelledby="hr-profile-title"
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="hr-profile-content">
        <header className="hr-profile-header">
          <div>
            <p className="muted">{employee.employeeCode} · {employmentStatusLabels[pay.status]}</p>
            <h2 id="hr-profile-title">{employee.fullName}</h2>
          </div>
          <div className="hr-profile-actions">
            {action}
            <form method="dialog">
              <button type="submit" className="ghost-btn" aria-label="Đóng hồ sơ"><UiText id="Close" /></button>
            </form>
          </div>
        </header>
        <div className="hr-profile-grid">
          <ProfileSection title="Công việc và hợp đồng" fields={[
            ["Chức danh", <JobTitleBadge title={employee.jobTitle} />],
            ["Ngày vào làm", dateLabel(startDate)],
            ["Thâm niên", tenure(startDate, official?.endDate || currentDate)],
            ...(daysOff === undefined ? [] : [["Ngày nghỉ đã duyệt trong tháng", daysOff] as [string, number]]),
            ...fieldsFor(pay.status === "resigned" ? ["contractDate", "endDate"] : ["contractDate"]),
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
  const columnVisibility = useColumnVisibility(["code", "net", "applied", "leave"]);
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("name");
  const [currentDate, setCurrentDate] = useState(employmentDate);
  const [month, setMonth] = useState(() => employmentDate().slice(0, 7));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<EmploymentStatus>("official");
  const [edited, setEdited] = useState<{ profile: EmployeeRecord; salary: number | null; compensation?: EmployeeCompensation; canEditPrivateFields: boolean } | null>(null);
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
      setError("Không tải được dữ liệu lương. Bạn vẫn có thể chỉnh sửa thông tin cơ bản.");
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
    if (sort === "tenure") return (employeeStartDate(a, compensation[a.id]?.officialProfile?.probationDate) ?? "\uffff").localeCompare(employeeStartDate(b, compensation[b.id]?.officialProfile?.probationDate) ?? "\uffff");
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

  async function save(changes: EmployeeChange[], success: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await saveEmployeeChanges(changes, uid);
      setEdited(null);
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
        <input name={key} type={officialDates.has(key) ? "date" : key === "sourcePeriod" ? "month" : "text"}
              defaultValue={value ?? ""} />
      </label>
    );
  }

  function openEditor(profile: EmployeeRecord) {
    if (!canEdit || busy) return;
    setError("");
    setNotice("");
    setEditStatus(payByEmployee[profile.id].status);
    setEdited({
      profile,
      salary: salaryReady ? compensation[profile.id]?.monthlySalaryVnd ?? null : null,
      compensation: salaryReady ? compensation[profile.id] : undefined,
      canEditPrivateFields: salaryReady
    });
  }

  function saveEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edited) return;
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    try {
      const fullName = value("fullName");
      if (!fullName) throw new Error("Full name is required.");
      const jobTitle = employeeJobTitles.find((title) => title === value("jobTitle"));
      if (!jobTitle) throw new Error("Chọn chức danh trong danh mục.");
      const rawEmail = value("email");
      const email = rawEmail === edited.profile.email.trim() ? edited.profile.email : normalizeEmployeeEmails(rawEmail);
      const salary = edited.canEditPrivateFields ? monthlySalary(value("salary")) : edited.salary;
      const details = edited.compensation?.officialProfile;
      const displayedStatus = payByEmployee[edited.profile.id].status;
      const nextStatus = editStatus === displayedStatus ? edited.profile.status : editStatus;
      const startDate = employeeDate(value("startDate")) || null;
      const previousStart = employeeStartDate(edited.profile, details?.probationDate);
      const hadProbation = Boolean(edited.profile.probationStartDate || details?.probationDate) ||
        edited.profile.status === "probation" || edited.profile.status === "active";
      if (nextStatus === "probation" && !startDate &&
          (nextStatus !== edited.profile.status || previousStart !== startDate)) {
        throw new Error("Nhập ngày vào làm để tính 2 tháng thử việc.");
      }
      const endDate = employeeDate(value("endDate"));
      if (editStatus === "resigned" && startDate && endDate && endDate < startDate) {
        throw new Error("Ngày kết thúc phải từ ngày vào làm trở đi.");
      }
      const officialProfile: OfficialEmployeeProfile = Object.fromEntries(editableKeys.filter((key) => edited.canEditPrivateFields && form.has(key)).flatMap((key) => {
        const input = value(key);
        const next = officialDates.has(key) ? employeeDate(input) : input;
        return (details?.[key] ?? "") === (next ?? "") ? [] : [[key, next]];
      }));
      const changedToResigned = nextStatus === "resigned" &&
        edited.profile.status !== "resigned" && edited.profile.status !== "inactive";
      if (changedToResigned && !edited.canEditPrivateFields) {
        throw new Error("Mở lại hồ sơ sau khi dữ liệu lương tải xong để ghi ngày nghỉ việc.");
      }
      if (changedToResigned && !endDate) {
        if (startDate && currentDate < startDate) throw new Error("Ngày kết thúc phải từ ngày vào làm trở đi.");
        officialProfile.endDate = currentDate;
      }
      if (editStatus !== "resigned" && edited.canEditPrivateFields && details?.endDate) officialProfile.endDate = "";
      if (edited.canEditPrivateFields && details?.probationDate && !startDate) officialProfile.probationDate = "";
      const note = value("notes");
      if (edited.canEditPrivateFields && note !== combinedNote(details)) {
        officialProfile.notes = note;
        if (details?.remarks) officialProfile.remarks = "";
      }
      void save([{
        current: edited.profile,
        currentSalary: edited.salary,
        officialProfile: officialProfile && Object.keys(officialProfile).length ? officialProfile : undefined,
        compensationRevision: edited.compensation?.revision,
        salary: salary === edited.salary ? undefined : salary,
        salaryEffectiveDate: employeeDate(value("salaryEffectiveDate")),
        fields: {
          employeeCode: edited.profile.employeeCode, fullName, email,
          companyEmail: value("companyEmail"),
          phone: value("phone") || null, jobTitle,
          startDate,
          probationStartDate: hadProbation || nextStatus === "probation" ? startDate : null,
          status: nextStatus
        }
      }], "Đã lưu hồ sơ nhân sự.");
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  const columns: { id: string; label: string; numeric?: boolean; cell: (row: EmployeeRecord) => ReactNode }[] = [
    { id: "phone", label: "Số điện thoại", cell: (row) => row.phone || "—" },
    { id: "code", label: "Mã nhân viên", cell: (row) => <span className="hr-code">{row.employeeCode}</span> },
    { id: "title", label: "Chức danh", cell: (row) => <JobTitleBadge title={row.jobTitle} /> },
    { id: "status", label: "Trạng thái", cell: (row) => (
      <span className={`hr-status hr-status-${payByEmployee[row.id].status}`}>{employmentStatusLabels[payByEmployee[row.id].status]}</span>
    ) },
    { id: "start", label: "Ngày vào làm", cell: (row) => dateLabel(employeeStartDate(row, compensation[row.id]?.officialProfile?.probationDate)) },
    { id: "tenure", label: "Thâm niên", cell: (row) => (
      payByEmployee[row.id].status !== "resigned" ? tenure(employeeStartDate(row, compensation[row.id]?.officialProfile?.probationDate), currentDate) : "—"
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
        <h2><UiText id="Employees" /></h2>
        {canEdit && (
          <div className="hr-directory-actions">
            {hasLegacyCodes &&
            <button type="button" className="ghost-btn" disabled={loading || busy || !!selected}
              onClick={updateEmployeeCodes}>Cập nhật mã nhân viên</button>}

            <button type="button" className="primary-btn" disabled={loading || busy || hasLegacyCodes}
              onClick={onAdd}><UiText id="Add employee" /></button>
          </div>
        )}
      </div>
      {addNotice && <p role="status">{addNotice}</p>}
      {notice && !selected && <p role="status">{notice}</p>}
      {!selected && !edited && error && <p className="error-text" role="alert">{error}</p>}
      <div className="inline-actions hr-filters">
        <label><UiText id="Search employee" /> <SearchInput placeholder="Tên, mã hoặc chức danh" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label><UiText id="Status" /> <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value=""><UiText id="All" /></option>
          {Object.entries(employmentStatusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        {canViewPay && <label><UiText id="Leave month" /> <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>}
        <label><UiText id="Sort" /> <select value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="name">Họ tên A–Z</option>
          {canViewPay && <option value="salary">Lương áp dụng cao trước</option>}
          <option value="tenure">Ngày vào làm sớm trước</option>
          {canViewPay && leaveReady && <option value="leave">Nghỉ nhiều ngày trước</option>}
        </select></label>
        <ColumnPicker columns={columns} visibility={columnVisibility} />
      </div>
      <div className="hr-table-shell hr-scroll" role="region" aria-label="Bảng danh sách nhân sự" tabIndex={0}>
        <table className="hr-table hr-directory-table" style={{ minWidth: (visibleColumns.length + (canEdit ? 2 : 1)) * 100 }}>
          <thead><tr>
            <th scope="col"><UiText id="Full name" /></th>
            {visibleColumns.map(({ id, label, numeric }) => (
              <th key={id} scope="col" className={numeric ? "hr-number" : undefined}>{label}</th>
            ))}
            {canEdit && <th scope="col"><UiText id="Actions" /></th>}
          </tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td className="hr-empty" colSpan={visibleColumns.length + (canEdit ? 2 : 1)}>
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
                {canEdit && <td><button type="button" className="ghost-btn" aria-haspopup="dialog"
                  aria-label={`Chỉnh sửa hồ sơ ${row.fullName}`} disabled={busy} onClick={() => openEditor(row)}>Chỉnh sửa</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="hr-table-footer muted">
        <span>{rows.length} / {employees.length} nhân viên</span>
        {canViewPay && columnVisibility.isVisible("leave") && <span>Ngày nghỉ tính theo ngày lịch trong các đơn đã duyệt.</span>}
      </div>
      {selected && <EmployeeProfile key={selected.id} employee={selected} compensation={compensation[selected.id]}
        canViewCompensation={canViewPay && salaryReady} daysOff={canViewPay && month && leaveReady ? days.get(selected.id)?.size ?? 0 : undefined}
        currentDate={currentDate}
        onClose={closeProfile}
        action={canEdit && <button type="button" className="primary-btn" disabled={busy}
          onClick={() => openEditor(selected)}>Chỉnh sửa hồ sơ</button>}>
        {!edited && error && <p className="error-text" role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {canEdit && !edited && <EmployeeWorkSettings employee={selected} canLink={canLink} leaves={leaveReady ? leaves : null} />}
      </EmployeeProfile>}
      {edited && canEdit && (
        <EmployeeEditorDialog key={edited.profile.id} onCancel={() => { if (!busy) setEdited(null); }}>
          <form className="hr-profile-editor" onSubmit={saveEditor}>
            <header className="modal-topbar">
              <h3 id="hr-editor-title"><UiText id="Edit employee" /></h3>
              <button type="button" className="modal-close-btn" aria-label="Đóng chỉnh sửa hồ sơ"
                disabled={busy} onClick={() => setEdited(null)}>×</button>
            </header>
            {error && <p className="error-text" role="alert">{error}</p>}
            <fieldset className="hr-editor-section">
              <legend><UiText id="Personal information and contact" /></legend>
              <div className="form-grid hr-editor-fields">
                <label><UiText id="Full name" /> <input name="fullName" defaultValue={edited.profile.fullName} required /></label>
                <label>Email cá nhân <input name="email" inputMode="email" autoCapitalize="none" spellCheck={false}
                  defaultValue={edited.profile.email} /></label>
                <label>Email công ty <input name="companyEmail" type="email" autoCapitalize="none" spellCheck={false}
                  defaultValue={edited.profile.companyEmail} /></label>
                <label>Điện thoại <input name="phone" type="tel" defaultValue={edited.profile.phone ?? ""} /></label>
              </div>
            </fieldset>
            <fieldset className="hr-editor-section">
              <legend><UiText id="Work and contract" /></legend>
              <div className="form-grid hr-editor-fields">
                <label><UiText id="Job title" />
                  <select name="jobTitle" translate="no" defaultValue={matchEmployeeJobTitle(edited.profile.jobTitle)} required>
                    <option value="" disabled>Chọn chức danh</option>
                    {employeeJobTitles.map((title) => <option key={title} value={title}>{title}</option>)}
                  </select>
                </label>
                <label><UiText id="Status" /> <select name="status" value={editStatus} onChange={(event) => setEditStatus(event.target.value as EmploymentStatus)}>
                  {Object.entries(employmentStatusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select></label>
                <label><UiText id="Start date" /> <input name="startDate" type="date" defaultValue={employeeStartDate(edited.profile, edited.compensation?.officialProfile?.probationDate) ?? ""} /></label>
                {edited.canEditPrivateFields && contractFields.map(renderOfficialField)}
                {edited.canEditPrivateFields && editStatus === "resigned" && renderOfficialField("endDate")}
              </div>
            </fieldset>
            {edited.canEditPrivateFields ? <>
              <fieldset className="hr-editor-section">
                <legend><UiText id="Personal records and insurance" /></legend>
                <div className="form-grid hr-editor-fields">{personalFields.map(renderOfficialField)}</div>
              </fieldset>
              <fieldset className="hr-editor-section">
                <legend><UiText id="Compensation" /></legend>
                <div className="form-grid hr-editor-fields">
                  <label>Lương net chính thức (VND) <MoneyInput name="salary" amount={edited.salary} /></label>
                  <label>Áp dụng mức lương mới từ <input name="salaryEffectiveDate" type="date" defaultValue={currentDate} max={currentDate} /></label>
                  {payrollFields.map(renderOfficialField)}
                </div>
              </fieldset>
              <div className="form-grid">
                <label>Note <textarea className="auto-grow-notes" name="notes" rows={3}
                  defaultValue={combinedNote(edited.compensation?.officialProfile)} /></label>
              </div>
            </> : <p className="muted">Dữ liệu lương và hồ sơ riêng chưa tải. Bạn có thể lưu thông tin cơ bản.</p>}
            <div className="inline-actions">
              <button className="primary-btn" disabled={busy}><UiText id="Save changes" /></button>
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
    </section>
  );
}















