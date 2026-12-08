import { Navigate, NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../../core/hooks/useAuth";
import { canReadHr } from "../../core/types/auth";

const tabClass = ({ isActive }: { isActive: boolean }) => isActive ? "primary-btn" : "ghost-btn";

export function HRWorkspace() {
  const { user } = useAuth();
  if (!canReadHr(user)) return <Navigate to="/forbidden" replace />;

  return (
    <div className="stack-gap hr-page">
      {user && (
        <nav className="ms-work-tabs hr-workspace-tabs" aria-label="Quản lý nhân sự">
          <NavLink to="/hr" end className={tabClass}>Nhân sự</NavLink>
          <NavLink to="/hr/leave" className={tabClass}>Duyệt phép</NavLink>
          {(user.role === "admin" || user.accessTeam === "admin") && <NavLink to="/hr/overtime" className={tabClass}>Duyệt OT</NavLink>}
        </nav>
      )}
      <Outlet />
    </div>
  );
}
