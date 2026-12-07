import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import type { EmployeeRecord, LeaveRequestRecord } from "../../core/types/domain";
import {
  createEmployee,
  deleteEmployee,
  subscribeEmployees,
  subscribeLeaveRequests,
  updateLeaveRequestStatus
} from "../../core/services/repositories/hr.repository";

import { EmployeeDirectory } from "./EmployeeDirectory";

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

  const [leaveFilter, setLeaveFilter] = useState<"all" | LeaveRequestRecord["status"]>("all");

  const canCreateEmployee = useMemo(() => {
    return user?.role === "admin" || user?.role === "hr";
  }, [user?.role]);

  const filteredLeaves = useMemo(() => {
    if (leaveFilter === "all") {
      return leaveRequests;
    }
    return leaveRequests.filter((request) => request.status === leaveFilter);
  }, [leaveFilter, leaveRequests]);

  useEffect(() => {
    if (!user) {
      return;
    }

    const unsubscribe = subscribeEmployees(
      user.uid,
      user.role,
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
      user.role,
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
    if (!user || !canCreateEmployee || creating) return;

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
    try {
      await deleteEmployee(id);
    } catch (err) {
      console.error(err);
      setError("Failed to delete employee.");
    }
  }

  async function onChangeLeaveStatus(id: string, status: LeaveRequestRecord["status"]) {
    if (!user) {
      return;
    }
    try {
      await updateLeaveRequestStatus(id, status, user.uid);
    } catch (err) {
      console.error(err);
      setError("Failed to update leave request status.");
    }
  }

  return (
    <div className="stack-gap hr-page">
      <EmployeeDirectory key={user?.uid} uid={user?.uid ?? ""} canEdit={canCreateEmployee} canLink={user?.role === "admin"}
        employees={employees} leaves={leaveRequests} leaveReady={leaveReady} loading={loading} onDelete={onDeleteEmployee} onAdd={openCreateEmployee} addNotice={createNotice} />
      {error && <p className="error-text" role="alert">{error}</p>}


      {canCreateEmployee && (
        <dialog ref={createDialog} className="modal-content hr-create-dialog" aria-labelledby="hr-create-title"
          onCancel={(event) => { if (creating) event.preventDefault(); }}
          onClose={(event) => event.currentTarget.querySelector("form")?.reset()}>
          <header className="modal-topbar">
            <h2 id="hr-create-title">Thêm nhân sự</h2>
            <button type="button" className="modal-close-btn" aria-label="Đóng form thêm nhân sự" disabled={creating}
              onClick={() => createDialog.current?.close()}>×</button>
          </header>
          <form className="form-grid" onSubmit={onCreateEmployee}>
            <label>Họ và tên <input name="fullName" autoComplete="off" required /></label>
            <label>Email
              <input name="email" inputMode="email" autoCapitalize="none" spellCheck={false}
                placeholder="email@company.vn | email@gmail.com" required />
            </label>
            <label>Chức danh
              <select name="jobTitle" defaultValue="" required>
                <option value="">Chọn chức danh</option>
                {employeeJobTitles.map((title) => <option key={title}>{title}</option>)}
              </select>
            </label>
            {createError && <p className="error-text" role="alert">{createError}</p>}
            <div className="hr-create-actions">
              <button type="button" className="ghost-btn" disabled={creating} onClick={() => createDialog.current?.close()}>Hủy</button>
              <button type="submit" className="primary-btn" disabled={creating}>{creating ? "Đang lưu…" : "Tạo hồ sơ"}</button>
            </div>
          </form>
        </dialog>
      )}

      <div className="panel">
        <h3>Đơn xin nghỉ ({leaveRequests.length})</h3>
        <select
          value={leaveFilter}
          onChange={(event) =>
            setLeaveFilter(event.target.value as "all" | LeaveRequestRecord["status"])
          }
        >
          <option value="all">All statuses</option>
          <option value="pending">pending</option>
          <option value="approved">approved</option>
          <option value="rejected">rejected</option>
        </select>
        <div className="list-grid">
          {filteredLeaves.map((request) => (
            <article key={request.id} className="list-item">
              <h4>{employees.find((employee) => employee.id === request.employeeId)?.fullName ?? "Hồ sơ nhân sự"} · {request.leaveType}</h4>
              <p>{request.reason}</p>
              <p className="muted">
                {request.status} | {request.startDate.slice(0, 10)} to {request.endDate.slice(0, 10)}
              </p>
              {request.status === "pending" && user && (user.role === "admin" || user.role === "hr" || user.role === "manager") ? (
                <div className="inline-actions">
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => void onChangeLeaveStatus(request.id, "approved")}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => void onChangeLeaveStatus(request.id, "rejected")}
                  >
                    Reject
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}









