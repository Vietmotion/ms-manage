import { UiText } from "../../core/components/UiText";
import { useState, type FormEvent } from "react";
import type { EmployeeRecord, LeaveRequestRecord } from "../../core/types/domain";
import { employmentDate } from "../../core/utils/employee-pay";
import { annualLeaveSummary } from "../../core/utils/employee-work";
import { linkEmployeeAccount } from "../../core/services/repositories/hr.repository";

export function EmployeeWorkSettings({ employee, canLink, leaves }: {
  employee: EmployeeRecord;
  canLink: boolean;
  leaves: LeaveRequestRecord[] | null;
}) {
  const year = employmentDate().slice(0, 4);
  const balance = leaves && annualLeaveSummary(leaves.filter((leave) => leave.employeeId === employee.id), year);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>, action: (data: FormData) => Promise<void>, message: string) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action(new FormData(event.currentTarget));
      setNotice(message);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể lưu cài đặt.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="hr-profile-section stack-gap">
    <h3>Tài khoản và phép năm</h3>
    <p className="muted">{employee.userUid ? "Đã liên kết tài khoản Mighty Stone." : "Hồ sơ chưa liên kết với tài khoản Mighty Stone."}</p>
    {canLink && !employee.userUid && <form className="form-grid" onSubmit={(event) => void save(event,
      (data) => linkEmployeeAccount(employee.id, String(data.get("email") ?? "")), "Đã liên kết tài khoản.")}>
      <label>Email Google dùng để đăng nhập <input name="email" type="email" required /></label>
      <button className="ghost-btn" disabled={busy}>Liên kết tài khoản</button>
    </form>}
    {balance && <p><UiText id="Annual leave" /> {year}: <strong>{balance.remaining} / {balance.allowance} ngày còn lại</strong>
      {" · "}{balance.used} ngày đã dùng{" · "}{balance.pending} ngày chờ duyệt</p>}
    {error && <p className="error-text" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}

