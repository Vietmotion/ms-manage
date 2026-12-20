import { Navigate, useLocation } from "react-router-dom";
import { useState } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import { firebaseSetup } from "../../firebase/config";

export function SignInPage() {
  const { user, loading, signInWithGoogle, logout, authError: profileSyncError } = useAuth();
  const location = useLocation();
  const [signInError, setSignInError] = useState<string | null>(null);
  const firebaseProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;
  const firebaseAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined;

  async function handleGoogleSignIn() {
    setSignInError(null);

    try {
      await signInWithGoogle();
    } catch (error) {
      const maybeCode =
        typeof error === "object" && error !== null && "code" in error
          ? String((error as { code?: unknown }).code ?? "")
          : "";

      if (maybeCode === "auth/unauthorized-domain") {
        setSignInError("This domain is not authorized in Firebase Auth settings.");
        return;
      }

      if (maybeCode === "auth/operation-not-allowed") {
        setSignInError(
          "Google sign-in is disabled for the current Firebase project. Verify Authentication > Sign-in method in the same project as your .env values."
        );
        return;
      }

      if (maybeCode === "auth/popup-blocked" || maybeCode === "auth/popup-closed-by-user") {
        setSignInError("Popup was blocked or closed. Please allow popups and try again.");
        return;
      }

      setSignInError(maybeCode ? `Sign-in failed: ${maybeCode}` : "Sign-in failed. Please try again.");
    }
  }

  if (!firebaseSetup.isConfigured) {
    return (
      <div className="auth-wrapper">
        <div className="auth-card">
          <h1>Firebase Setup Required</h1>
          <p>
            The app is running, but Firebase env values are missing so authentication cannot start.
          </p>
          <p className="muted">
            Missing keys: {firebaseSetup.missingKeys.join(", ")}
          </p>
          <p>
            Create a <strong>.env</strong> file in the app folder from <strong>.env.example</strong> and
            paste your Firebase project values.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="center-screen">Checking session...</div>;
  }

  if (user && user.accessStatus !== "approved") {
    return <div className="auth-wrapper"><div className="auth-card">
      <h1>{profileSyncError ? "Không kiểm tra được quyền" : (user.accessStatus === "rejected" || user.accessStatus === "archived") ? "Yêu cầu đã bị từ chối" : "Đang chờ CEO duyệt"}</h1>
      {profileSyncError && <button type="button" className="primary-btn" onClick={() => window.location.reload()}>Tải lại và thử lại</button>}
      <p>{profileSyncError ?? (user.accessStatus === "pending" ? "Yêu cầu đăng nhập đã được gửi đến CEO." : "Mighty Stone chỉ cấp quyền cho tài khoản công ty đã được CEO duyệt.")}</p>
      <button type="button" className="ghost-btn" onClick={() => void logout()}>Đăng xuất</button>
    </div></div>;
  }

  if (user) {
    const target = (location.state as { from?: string } | null)?.from ?? "/projects";
    return <Navigate to={target} replace />;
  }

  return (
    <div className="auth-wrapper">
      <div className="auth-card">
        <h1>Mighty Stone</h1>
        <p>Main workspace for projects, to-do, HR, and announcements.</p>
        <button type="button" className="primary-btn" onClick={() => void handleGoogleSignIn()}>
          Continue with Google
        </button>
        {signInError ? <p className="error-text">{signInError}</p> : null}
        {signInError && import.meta.env.DEV ? (
          <p className="muted">
            Active Firebase config: {firebaseProjectId || "(missing projectId)"} |{" "}
            {firebaseAuthDomain || "(missing authDomain)"}
          </p>
        ) : null}
        {import.meta.env.DEV && profileSyncError ? (
          <p className="muted">Profile sync warning: {profileSyncError}</p>
        ) : null}
      </div>
    </div>
  );
}
