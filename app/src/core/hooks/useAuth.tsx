import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User
} from "firebase/auth";
import {
  doc,
  setDoc,
  onSnapshot,
  serverTimestamp,
  runTransaction
} from "firebase/firestore";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import { auth, db, firebaseSetup, googleProvider } from "../../firebase/config";
import type { AccessStatus, AccessTeam, AppUser, UserRole } from "../types/auth";
import { ceoEmail } from "../types/auth";

interface AuthContextValue {
  user: AppUser | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function buildBaseUser(firebaseUser: User): AppUser {
  return {
    uid: firebaseUser.uid,
    displayName: firebaseUser.displayName ?? "Unknown User",
    email: firebaseUser.email ?? "",
    photoURL: firebaseUser.photoURL,
    role: "staff",
    accessStatus: "pending"
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(firebaseSetup.isConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseSetup.isConfigured || !auth) {
      setUser(null);
      setLoading(false);
      return;
    }

    let generation = 0;
    let profileTimeout: number | undefined;
    let stopProfile: (() => void) | undefined;
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser: User | null) => {
      const session = ++generation;
      window.clearTimeout(profileTimeout);
      stopProfile?.();
      stopProfile = undefined;
      setUser(null);
      setLoading(Boolean(firebaseUser));
      setAuthError(null);
      if (!firebaseUser) return;

      if (!firebaseUser.emailVerified || !/^[^@]+@mightystone\.vn$/i.test(firebaseUser.email ?? "")) {
        setUser({ ...buildBaseUser(firebaseUser), accessStatus: "rejected" });
        setLoading(false);
        return;
      }

      const baseUser = buildBaseUser(firebaseUser);
      const ref = doc(db, "users", firebaseUser.uid);
      let creatingProfile = false;
      let sawProfile = false;
      let publishedAssignee = "";
      function profileFailed(error: unknown) {
        if (session !== generation) return;
        window.clearTimeout(profileTimeout);
        console.error("Could not verify Firebase user profile", error);
        setUser(baseUser);
        setAuthError("Không kết nối được để kiểm tra quyền. Hãy tải lại trang để thử lại.");
        setLoading(false);
      }

      profileTimeout = window.setTimeout(() => profileFailed(new Error("Firestore profile lookup timed out")), 12000);
      try {
        stopProfile = onSnapshot(ref, { includeMetadataChanges: true }, (snapshot) => {
          if (session !== generation || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
          const data = snapshot.data();
          if (!data) {
            setUser(baseUser);
            if (sawProfile) {
              setLoading(false);
              return;
            }
            if (creatingProfile) return;
            creatingProfile = true;
            void runTransaction(db, async (transaction) => {
              if (session !== generation || (await transaction.get(ref)).exists()) return;
              if (session !== generation) return;
              transaction.set(ref, {
                ...baseUser, isActive: false, team: null,
                createdAt: serverTimestamp(), updatedAt: serverTimestamp()
              });
            }).then(() => {
              if (session !== generation) return;
              window.clearTimeout(profileTimeout);
              setLoading(false);
            }).catch(profileFailed);
            return;
          }

          sawProfile = true;
          window.clearTimeout(profileTimeout);
          const accessStatus = (data.accessStatus as AccessStatus | undefined) ??
            (firebaseUser.email === ceoEmail && data.role === "admin" ? "approved" : "pending");
          if (accessStatus === "approved") {
            const assignee = { displayName: data.displayName ?? "", email: data.email ?? "", photoURL: data.photoURL ?? null };
            const signature = JSON.stringify(assignee);
            if (signature !== publishedAssignee) {
              publishedAssignee = signature;
              void setDoc(doc(db, "taskAssigneeProfiles", firebaseUser.uid), assignee)
                .catch((error) => console.warn("Could not update task assignee profile", error));
            }
          } else {
            publishedAssignee = "";
          }
          setUser({
            ...baseUser,
            role: ["account", "designer", "motion", "editor"].includes(data.accessTeam)
              ? "staff" : (data.role as UserRole | undefined) ?? "staff",
            accessStatus,
            accessTeam: data.accessTeam as AccessTeam | undefined
          });
          setAuthError(null);
          setLoading(false);
        }, profileFailed);
      } catch (error) {
        profileFailed(error);
      }
    });

    return () => { generation += 1; window.clearTimeout(profileTimeout); unsubscribe(); stopProfile?.(); };
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    return {
      user,
      loading,
      authError,
      signInWithGoogle: async () => {
        if (!auth || !firebaseSetup.isConfigured) {
          throw new Error("Firebase is not configured. Please add env values.");
        }
        try {
          await signInWithPopup(auth, googleProvider);
        } catch (error) {
          const code =
            typeof error === "object" && error !== null && "code" in error
              ? String((error as { code?: unknown }).code ?? "")
              : "";

          const shouldFallbackToRedirect =
            code === "auth/popup-blocked" ||
            code === "auth/popup-closed-by-user" ||
            code === "auth/operation-not-supported-in-this-environment";

          if (!shouldFallbackToRedirect) {
            throw error;
          }

          await signInWithRedirect(auth, googleProvider);
        }
      },
      logout: async () => {
        if (!auth || !firebaseSetup.isConfigured) {
          return;
        }
        await signOut(auth);
      }
    };
  }, [user, loading, authError]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}

