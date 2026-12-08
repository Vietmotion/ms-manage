import { Navigate, useLocation } from "react-router-dom";
import type { ReactElement } from "react";
import { useAuth } from "../core/hooks/useAuth";
import { hasRequiredRole } from "../core/services/permissions";
import type { UserRole } from "../core/types/auth";

interface ProtectedRouteProps {
  children: ReactElement;
  allowedRoles?: UserRole[];
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <div className="center-screen">Loading session...</div>;
  }

  if (!user || user.accessStatus !== "approved") {
    return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  }

  if (allowedRoles && !hasRequiredRole(user.role, allowedRoles)) {
    return <Navigate to="/forbidden" replace />;
  }

  return children;
}
