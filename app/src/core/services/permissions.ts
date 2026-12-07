import type { UserRole } from "../types/auth";

export const roleWeight: Record<UserRole, number> = {
  staff: 1,
  hr: 2,
  manager: 3,
  admin: 4
};

export function hasRequiredRole(currentRole: UserRole, allowedRoles: UserRole[]) {
  return allowedRoles.includes(currentRole);
}

export function canManageEmployees(role: UserRole) {
  return role === "admin" || role === "hr";
}

export function canPublishAnnouncements(role: UserRole) {
  return role === "admin" || role === "manager" || role === "hr";
}
