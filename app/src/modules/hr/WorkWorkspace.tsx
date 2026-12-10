import { UiText } from "../../core/components/UiText";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../../core/hooks/useAuth";
import { canReadFinance, isCeo } from "../../core/types/auth";

const tabClass = ({ isActive }: { isActive: boolean }) => isActive ? "primary-btn" : "ghost-btn";

export function WorkWorkspace() {
  const { user } = useAuth();
  return <div className="stack-gap hr-page">
    <nav className="ms-work-tabs hr-workspace-tabs" aria-label="Công việc và danh mục job">
      <NavLink to="/my-work" end className={tabClass}><UiText id="My Dashboard" /></NavLink>
      <NavLink to="/my-work/jobs" className={tabClass}><UiText id="Job catalog" /></NavLink>
      {user?.accessTeam !== "account" && <NavLink to="/my-work/clients" className={tabClass}><UiText id="Client catalog" /></NavLink>}
      {canReadFinance(user) && <NavLink to="/my-work/partners" className={tabClass}><UiText id="Partner catalog" /></NavLink>}
      {isCeo(user) && <NavLink to="/my-work/access" className={tabClass}><UiText id="Login management" /></NavLink>}
    </nav>
    <Outlet />
  </div>;
}

