import { UiText } from "../../core/components/UiText";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { canManageEmployees, hrQueryRole } from "../../core/types/auth";
import { useAuth } from "../../core/hooks/useAuth";
import type { EmployeeRecord, LeaveRequestRecord } from "../../core/types/domain";
import {
  createEmployee,
  deleteEmployee,
  subscribeEmployees,
  subscribeLeaveRequests
} from "../../core/services/repositories/hr.repository";

import { EmployeeDirectory } from "./EmployeeDirectory";

import { employeeDate } from "./employee-csv";
import { normalizeEmployeeEmails } from "./employee-email";

import { employeeJobTitles } from "./employee-job-title";


export function HRPage() {
  const { user } = useAuth();
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestRecord[]>([]);
  const [leaveReady, setLeaveReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const createDialog = useRef<HTMLDialogElement>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);

  const canEditEmployees = canManageEmployees(user);

  useEffect(() => {
    if (!user) {
      return;
    }

    const unsubscribe = subscribeEmployees(
      user.uid,
      hrQueryRole(user),
      (records) => {
        setEmployees(records);
        setLoading(false);
      },
      (err) => {
        console.error(err);
        setError("Could not load employee records.");
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [user]);

  useEffect(() => {
    if (!user) {
      return;
    }

    const unsubscribe = subscribeLeaveRequests(
      user.uid,
      hrQueryRole(user),
      employees,
      (records) => {
        setLeaveRequests(records);
        setLeaveReady(true);
      },
      (err) => {
        console.error(err);
        setLeaveReady(false);
        setError("Could not load leave requests.");
      }
    );

    return unsubscribe;
  }, [employees, user]);

  function openCreateEmployee() {
    setCreateError(null);
    setCreateNotice(null);
    createDialog.current?.showModal();
  }

  async function onCreateEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !canEditEmployees || creating) return;

    const form = event.currentTarget;
    const data = new FormData(form);
    const fullName = String(data.get("fullName") ?? "").trim();
    const jobTitle = employeeJobTitles.find((title) => title === data.get("jobTitle"));
    if (!fullName || !jobTitle) {
      setCreateError("Nhập họ tên và chọn chức danh.");
      return;
    }

    setCreateError(null);
    setCreating(true);
    try {
      await createEmployee({
        fullName,
        startDate: employeeDate(String(data.get("startDate") ?? "")) || null,
        email: normalizeEmployeeEmails(String(data.get("email") ?? "")),
        jobTitle,
        managerUid: user.uid,
        createdByUid: user.uid
      });
      createDialog.current?.close();
      setCreateNotice("Đã thêm hồ sơ nhân sự.");
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "Không thể tạo hồ sơ nhân sự.");
    } finally {
      setCreating(false);
    }
  }

  async function onDeleteEmployee(id: string) {
    if (!canEditEmployees) return;
    try {
      await deleteEmployee(id);
    } catch (err) {
      console.error(err);
      setError("Failed to delete employee.");
    }
  }

  return (
    <div className="stack-gap hr-page">
      <EmployeeDirectory key={user?.uid} uid={user?.uid ?? ""} canEdit={canEditEmployees} canViewPay={canEditEmployees} canLink={user?.role === "admin"}
        employees={employees} leaves={leaveRequests} leaveReady={leaveReady} loading={loading} onDelete={onDeleteEmployee} onAdd={openCreateEmployee} addNotice={createNotice} />
      {error && <p className="error-text" role="alert">{error}</p>}


      {canEditEmployees && (
        <dialog {...{ closedby: "any" }} ref={createDialog} className="modal-content hr-create-dialog" aria-labelledby="hr-create-title"
          onCancel={(event) => { if (creating) event.preventDefault(); }}
          onClose={(event) => event.currentTarget.querySelector("form")?.reset()}>
          <header className="modal-topbar">
            <h2 id="hr-create-title"><UiText id="Add employee" /></h2>
            <button type="button" className="modal-close-btn" aria-label="Đóng form thêm nhân sự" disabled={creating}
              onClick={() => createDialog.current?.close()}>×</button>
          </header>
          <form className="form-grid" onSubmit={onCreateEmployee}>
            <label><UiText id="Full name" /> <input name="fullName" autoComplete="off" required /></label>
            <label>Email
              <input name="email" inputMode="email" autoCapitalize="none" spellCheck={false}
                placeholder="email@company.vn | email@gmail.com" required />
            </label>
            <label><UiText id="Job title" />
              <select name="jobTitle" translate="no" defaultValue="" required>
                <option value="">Chọn chức danh</option>
                {employeeJobTitles.map((title) => <option key={title} value={title}>{title}</option>)}
              </select>
            </label>
            <label><UiText id="Start date" /> <input name="startDate" type="date" /></label>
            {createError && <p className="error-text" role="alert">{createError}</p>}
            <div className="hr-create-actions">
              <button type="button" className="ghost-btn" disabled={creating} onClick={() => createDialog.current?.close()}>Hủy</button>
              <button type="submit" className="primary-btn" disabled={creating}>{creating ? "Đang lưu…" : "Tạo hồ sơ"}</button>
            </div>
          </form>
        </dialog>
      )}

    </div>
  );
}
