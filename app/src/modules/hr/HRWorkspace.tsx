import { UiText } from "../../core/components/UiText";
import { Navigate, NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../../core/hooks/useAuth";
import { canReadHr, isCeo } from "../../core/types/auth";
import { WorkspaceExportButton } from "../../core/components/WorkspaceExportButton";

const tabClass = ({ isActive }: { isActive: boolean }) => isActive ? "primary-btn" : "ghost-btn";

export function HRWorkspace() {
  const { user } = useAuth();
  if (!canReadHr(user)) return <Navigate to="/forbidden" replace />;

  return (
    <div className="stack-gap hr-page">
      {user && (
        <nav className="ms-work-tabs hr-workspace-tabs" aria-label="Quản lý nhân sự">
          <NavLink to="/hr" end className={tabClass}><UiText id="HR" /></NavLink>
          <NavLink to="/hr/leave" className={tabClass}><UiText id="Leave reviews" /></NavLink>
          {(user.role === "admin" || user.accessTeam === "admin") && <NavLink to="/hr/overtime" className={tabClass}><UiText id="Overtime reviews" /></NavLink>}
          {isCeo(user) && <WorkspaceExportButton workspace="hr" />}
        </nav>
      )}
      <Outlet />
    </div>
  );
}
