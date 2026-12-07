import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../../core/hooks/useAuth";

const tabClass = ({ isActive }: { isActive: boolean }) => isActive ? "primary-btn" : "ghost-btn";

export function HRWorkspace() {
  const { user } = useAuth();

  return (
    <div className="stack-gap hr-page">
      {user?.role === "admin" && (
        <nav className="ms-work-tabs hr-workspace-tabs" aria-label="Quản lý nhân sự">
          <NavLink to="/hr" end className={tabClass}>Nhân sự</NavLink>
          <NavLink to="/hr/overtime" className={tabClass}>Duyệt OT</NavLink>
        </nav>
      )}
      <Outlet />
    </div>
  );
}
