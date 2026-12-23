export type UserRole = "admin" | "manager" | "hr" | "staff";
export const ceoEmail = "vietle@mightystone.vn";
export const accessTeams = { admin: "Admin", account: "Account", designer: "Designer", motion: "Motion", editor: "Editor" } as const;
export type AccessTeam = keyof typeof accessTeams;
export type AccessStatus = "pending" | "approved" | "rejected" | "archived";

export interface AppUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  role: UserRole;
  accessStatus: AccessStatus;
  accessTeam?: AccessTeam;
}

export const isCeo = (user: AppUser | null) => user?.role === "admin" && user.email.toLowerCase() === ceoEmail;
export const canReadFullFinance = (user: AppUser | null) => isCeo(user) || user?.accessTeam === "admin";
export const canManageEmployees = (user: AppUser | null) => user?.role === "admin" || user?.role === "hr" || user?.accessTeam === "admin";
export const canManageFinance = canReadFullFinance;
export const canReviewOvertime = (user: AppUser | null) => user?.role === "admin" || user?.accessTeam === "admin";
export const canReadFinance = (user: AppUser | null) => canReadFullFinance(user) || user?.accessTeam === "account";
export const canReadHr = (user: AppUser | null) => user?.accessTeam === "admin" ||
  user?.role === "admin" || user?.role === "hr" || user?.role === "manager";
export const hrQueryRole = (user: AppUser): UserRole => user.accessTeam === "admin" ? "admin" : user.role;
