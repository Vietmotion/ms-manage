import { UiText } from "../../core/components/UiText";
import { useEffect, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../../core/hooks/useAuth";
import { decideAccess, subscribeAccess, type AccessProfile } from "../../core/services/repositories/access.repository";
import { accessTeams, isCeo, type AccessTeam } from "../../core/types/auth";
import { subscribeEmployees } from "../../core/services/repositories/hr.repository";
import type { EmployeeRecord } from "../../core/types/domain";

export function LoginManagementPage() {
  const { user } = useAuth();
  return user && isCeo(user) ? <LoginRequests uid={user.uid} /> : <Navigate to="/forbidden" replace />;
}

function LoginRequests({ uid }: { uid: string }) {
  const [rows, setRows] = useState<AccessProfile[] | null>(null);
  const [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [employees, setEmployees] = useState<EmployeeRecord[] | null>(null);
  const [chooseProfile, setChooseProfile] = useState("");

  useEffect(() => subscribeAccess(setRows, () => setError("Không tải được danh sách tài khoản.")), []);
  useEffect(() => subscribeEmployees(uid, "admin", setEmployees, () => {
    setEmployees(null);
    setError("Không tải được hồ sơ nhân sự để liên kết.");
  }), [uid]);

  async function submit(event: FormEvent<HTMLFormElement>, profile: AccessProfile) {
    event.preventDefault();
    if (busy) return;
    const decision = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    const form = new FormData(event.currentTarget);
    const team = String(form.get("team") ?? "");
    if (decision !== "reject" && decision !== "archive" && !Object.prototype.hasOwnProperty.call(accessTeams, team)) {
      setError("Chọn phòng ban trước khi duyệt.");
      return;
    }
    if (decision === "reject" && !window.confirm(`Từ chối quyền truy cập của ${profile.email}?`)) return;
    if (decision === "archive" && !window.confirm(`Xóa ${profile.email} khỏi danh sách và thu hồi quyền truy cập?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const approval = decision !== "archive" && decision !== "reject";
      let employee: EmployeeRecord | undefined;
      if (approval) {
        const linked = employees?.filter((record) => record.userUid === profile.uid) ?? [];
        if (linked.length > 1) throw new Error("Tài khoản đang gắn với nhiều hồ sơ. Hãy kiểm tra hồ sơ nhân sự.");
        const email = profile.email.trim().toLowerCase();
        const matches = employees?.filter((record) => !record.userUid && email &&
          [record.companyEmail, record.email].some((value) => value?.trim().toLowerCase() === email)) ?? [];
        employee = linked[0] ?? employees?.find((record) => !record.userUid && record.id === form.get("employee"))
          ?? (matches.length === 1 ? matches[0] : undefined);
        if (team === "account" && !employee) {
          if (!employees) throw new Error("Hãy đợi danh sách hồ sơ nhân sự tải xong.");
          setChooseProfile(profile.uid);
          throw new Error("Chọn hồ sơ nhân sự ngay tại dòng tài khoản để bật Nghỉ phép, Giờ làm và OT.");
        }
      }
      await decideAccess(profile, decision === "archive" ? "archive" : decision === "reject" ? null : team as AccessTeam, employee?.id);
      setChooseProfile("");
      setNotice(decision === "archive" ? "Đã xóa khỏi danh sách và thu hồi quyền truy cập."
        : decision === "reject" ? "Đã từ chối quyền truy cập." : employee ? "Đã lưu quyền và liên kết hồ sơ nhân sự." : "Đã lưu quyền truy cập.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không lưu được quyền truy cập.");
    } finally {
      setBusy(false);
    }
  }

  const visible = rows?.filter((row) => filter === "all" || (row.accessStatus ?? "approved") === filter) ?? [];
  return <section className="panel stack-gap">
    <header className="ms-work-heading"><div><h2><UiText id="Login management" /></h2>
      {rows && <p className="muted">{rows.filter((row) => row.accessStatus === "pending").length} tài khoản chờ duyệt</p>}
    </div>
      <label><UiText id="Status" /> <select value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="all"><UiText id="All" /></option><option value="pending">Chờ duyệt</option>
        <option value="approved">Có quyền truy cập</option><option value="rejected">Đã từ chối</option>
      </select></label>
    </header>
    {error && <p className="error-text" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!visible.length && !error && <p className="muted">{rows ? "Không có tài khoản trong phạm vi đang xem." : "Đang tải tài khoản…"}</p>}
    {visible.length > 0 && <div className="hr-scroll"><table className="hr-table">
      <thead><tr><th scope="col">Tài khoản</th><th scope="col"><UiText id="Status" /></th><th scope="col">Phòng ban và quyền truy cập</th></tr></thead>
      <tbody>{visible.map((profile) => <tr key={profile.uid}>
        <th scope="row">{profile.displayName || profile.email}<br /><small>{profile.email}</small></th>
        <td>{profile.accessStatus === "pending" ? "Chờ duyệt" : profile.accessStatus === "rejected" ? "Đã từ chối"
          : profile.accessStatus === "approved" ? "Đã duyệt" : "Tài khoản hiện có"}</td>
        <td><form key={profile.accessTeam ?? ""} className="inline-actions" onSubmit={(event) => void submit(event, profile)}>
          <select name="team" aria-label={`Phòng ban của ${profile.email}`} defaultValue={profile.accessTeam ?? ""}>
            <option value="" disabled>Chọn phòng ban</option>
            {Object.entries(accessTeams).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          {chooseProfile === profile.uid && <select name="employee" aria-label="Hồ sơ nhân sự">
            <option value="">Chọn hồ sơ nhân sự</option>
            {employees?.filter((employee) => !employee.userUid).map((employee) =>
              <option key={employee.id} value={employee.id}>{employee.fullName} · {employee.employeeCode}</option>)}
          </select>}
          <button type="submit" value="approve" className="primary-btn" disabled={busy}>{profile.accessStatus === "approved" ? "Cập nhật" : "Duyệt"}</button>
          {profile.accessStatus !== "rejected" && <button type="submit" value="reject" className="ghost-btn" disabled={busy}>Từ chối</button>}
          <button type="submit" value="archive" className="danger-btn" disabled={busy}><UiText id="Delete" /></button>
        </form></td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}
