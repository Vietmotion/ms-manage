import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User
} from "firebase/auth";
import {
  doc,
  getDoc,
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

async function ensureUserProfile(firebaseUser: User) {
  if (!db) {
    throw new Error("Firebase Firestore is not configured.");
  }

  const userRef = doc(db, "users", firebaseUser.uid);
  const userSnap = await getDoc(userRef);

  if (!userSnap.exists()) {
    await runTransaction(db, async (transaction) => {
      if ((await transaction.get(userRef)).exists()) return;
      transaction.set(userRef, {
        ...buildBaseUser(firebaseUser), isActive: false, team: null,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp()
      });
    });
  }
  return userRef;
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
    let stopProfile: (() => void) | undefined;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser: User | null) => {
      const session = ++generation;
      stopProfile?.();
      setUser(null);
      setLoading(Boolean(firebaseUser));
      setAuthError(null);
      if (!firebaseUser) return;
      try {
        const ref = await ensureUserProfile(firebaseUser);
        if (session !== generation) return;
        stopProfile = onSnapshot(ref, (snapshot) => {
          const data = snapshot.data();
          setUser({
            ...buildBaseUser(firebaseUser),
            role: (data?.role as UserRole | undefined) ?? "staff",
            accessStatus: data ? (data.accessStatus as AccessStatus | undefined) ?? "approved" : "pending",
            accessTeam: data?.accessTeam as AccessTeam | undefined
          });
          setLoading(false);
        }, () => {
          setUser(buildBaseUser(firebaseUser));
          setAuthError("Không tải được trạng thái tài khoản. Hãy đăng xuất và thử lại.");
          setLoading(false);
        });
      } catch (error) {
        if (session !== generation) return;
        console.error("Auth bootstrap failed", error);
        setUser(buildBaseUser(firebaseUser));
        const message = error instanceof Error ? error.message : "Could not load user profile from Firestore.";
        setAuthError(message);
        setLoading(false);
      }
    });

    return () => { generation += 1; unsubscribe(); stopProfile?.(); };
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

