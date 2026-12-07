export type UserRole = "admin" | "manager" | "hr" | "staff";

export interface AppUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  role: UserRole;
}
