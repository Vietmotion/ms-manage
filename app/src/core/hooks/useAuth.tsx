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
  serverTimestamp,
  setDoc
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
import type { AppUser, UserRole } from "../types/auth";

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
    role: "staff"
  };
}

async function ensureUserProfile(firebaseUser: User): Promise<AppUser> {
  if (!db) {
    throw new Error("Firebase Firestore is not configured.");
  }

  const userRef = doc(db, "users", firebaseUser.uid);
  const userSnap = await getDoc(userRef);

  const baseUser = buildBaseUser(firebaseUser);

  if (!userSnap.exists()) {
    await setDoc(userRef, {
      ...baseUser,
      isActive: true,
      team: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return baseUser;
  }

  const data = userSnap.data();
  return {
    ...baseUser,
    role: (data.role as UserRole) ?? "staff"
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

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser: User | null) => {
      try {
        if (!firebaseUser) {
          setUser(null);
          setAuthError(null);
          setLoading(false);
          return;
        }

        const profile = await ensureUserProfile(firebaseUser);
        setUser(profile);
        setAuthError(null);
      } catch (error) {
        console.error("Auth bootstrap failed", error);
        setUser(firebaseUser ? buildBaseUser(firebaseUser) : null);
        const message = error instanceof Error ? error.message : "Could not load user profile from Firestore.";
        setAuthError(message);
      } finally {
        setLoading(false);
      }
    });

    return unsubscribe;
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

