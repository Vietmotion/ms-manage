import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../../core/hooks/useAuth";
import { isCeo } from "../../core/types/auth";

const tabClass = ({ isActive }: { isActive: boolean }) => isActive ? "primary-btn" : "ghost-btn";

export function WorkWorkspace() {
  const { user } = useAuth();
  return <div className="stack-gap hr-page">
    <nav className="ms-work-tabs hr-workspace-tabs" aria-label="Công việc và danh mục job">
      <NavLink to="/my-work" end className={tabClass}>Dashboard của tôi</NavLink>
      <NavLink to="/my-work/jobs" className={tabClass}>Danh mục job</NavLink>
      {isCeo(user) && <NavLink to="/my-work/access" className={tabClass}>Quản lý đăng nhập</NavLink>}
    </nav>
    <Outlet />
  </div>;
}

