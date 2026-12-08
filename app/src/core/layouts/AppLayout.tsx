import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { subscribePendingAccess } from "../services/repositories/access.repository";
import { canReadFinance, canReadHr, isCeo } from "../types/auth";

const navItems = [
  { to: "/projects", label: "Mighty-Mainboard" },
  { to: "/todos", label: "Mighty-Tasks" },
  { to: "/my-tasks", label: "My Task" },
  { to: "/my-work", label: "Dashboard của tôi" },
  { to: "/hr", label: "HR", canView: canReadHr },
  { to: "/finance", label: "Finance", canView: canReadFinance },
];

type ThemeMode = "light" | "dark";
type ThemeTone = "ocean" | "mint" | "sky" | "sunset" | "violet";

interface AppSettings {
  themeMode: ThemeMode;
  themeTone: ThemeTone;
  compactDensity: boolean;
  reducedMotion: boolean;
  glassEffect: boolean;
}

const settingsStorageKey = "ms-app-settings-v1";

const defaultSettings: AppSettings = {
  themeMode: "light",
  themeTone: "ocean",
  compactDensity: false,
  reducedMotion: false,
  glassEffect: true
};

function readStoredSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(settingsStorageKey);
    if (!raw) {
      return defaultSettings;
    }

    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      themeMode: parsed.themeMode === "dark" ? "dark" : "light",
      themeTone:
        parsed.themeTone === "mint" ||
        parsed.themeTone === "sky" ||
        parsed.themeTone === "sunset" ||
        parsed.themeTone === "violet"
          ? parsed.themeTone
          : "ocean",
      compactDensity: Boolean(parsed.compactDensity),
      reducedMotion: Boolean(parsed.reducedMotion),
      glassEffect: parsed.glassEffect !== false
    };
  } catch {
    return defaultSettings;
  }
}

function resolveAvatarUrl(photoURL: string | null | undefined, email: string | undefined): string | null {
  const normalizedPhotoURL = photoURL?.trim();
  if (normalizedPhotoURL && normalizedPhotoURL !== "null" && normalizedPhotoURL !== "undefined") {
    return normalizedPhotoURL;
  }

  if (email) {
    return `https://unavatar.io/${encodeURIComponent(email)}`;
  }

  return null;
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const ceo = isCeo(user);
  const [pendingAccess, setPendingAccess] = useState(0);
  useEffect(() => {
    if (!ceo) return;
    return subscribePendingAccess(setPendingAccess, () => setPendingAccess(0));
  }, [ceo]);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(() => readStoredSettings());
  const [isProfileAvatarBroken, setIsProfileAvatarBroken] = useState(false);

  useEffect(() => {
    localStorage.setItem(settingsStorageKey, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme-mode", settings.themeMode);
    root.setAttribute("data-theme-tone", settings.themeTone);

    root.classList.toggle("compact-density", settings.compactDensity);
    root.classList.toggle("reduce-motion", settings.reducedMotion);
    root.classList.toggle("no-glass", !settings.glassEffect);
  }, [settings]);

  const toneOptions = useMemo(
    () => [
      { value: "ocean" as ThemeTone, label: "Ocean Blue" },
      { value: "mint" as ThemeTone, label: "Mint" },
      { value: "sky" as ThemeTone, label: "Sky" },
      { value: "sunset" as ThemeTone, label: "Sunset" },
      { value: "violet" as ThemeTone, label: "Violet" }
    ],
    []
  );

  const profileInitial = (user?.displayName?.charAt(0) || user?.email?.charAt(0) || "?").toUpperCase();
  const profileAvatarUrl = resolveAvatarUrl(user?.photoURL, user?.email || undefined);

  useEffect(() => {
    setIsProfileAvatarBroken(false);
  }, [profileAvatarUrl]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/projects" className="brand">
          Mighty Stone
        </Link>
        <p className="role-badge">Role: {user?.role}</p>
        <nav className="main-nav">
          {navItems.filter((item) => !item.canView || item.canView(user)).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }: { isActive: boolean }) =>
                isActive ? "nav-link nav-link-active" : "nav-link"
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom-actions">
          <button
            type="button"
            className="sidebar-settings-btn"
            onClick={() => setIsSettingsOpen(true)}
          >
            Settings
          </button>
          <button type="button" className="ghost-btn" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          <h1>Mighty Stone Main App</h1>
          <div className="topbar-actions">
            {ceo && pendingAccess > 0 && <Link to="/my-work/access" className="ghost-btn">
              <span aria-live="polite">{pendingAccess} đăng nhập chờ duyệt</span>
            </Link>}
            <div className="profile-mini">
              <div className="profile-mini-text">
                <span>{user?.displayName}</span>
                <span>{user?.email}</span>
              </div>
              <span className="profile-mini-avatar" aria-hidden="true">
                {profileAvatarUrl && !isProfileAvatarBroken ? (
                  <img
                    src={profileAvatarUrl}
                    alt=""
                    className="profile-mini-avatar-img"
                    referrerPolicy="no-referrer"
                    onError={() => setIsProfileAvatarBroken(true)}
                  />
                ) : (
                  profileInitial
                )}
              </span>
            </div>
          </div>
        </header>
        <section className="page-area">
          <Outlet />
        </section>
      </main>

      {isSettingsOpen && (
        <div
          className="modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setIsSettingsOpen(false);
            }
          }}
        >
          <div className="modal-content settings-modal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-topbar">
              <h2>Settings</h2>
              <button type="button" className="modal-close-btn" onClick={() => setIsSettingsOpen(false)}>
                Close
              </button>
            </div>

            <section className="settings-group">
              <h3>Important Preferences</h3>
              <label className="settings-row">
                <span>Compact UI density</span>
                <input
                  type="checkbox"
                  checked={settings.compactDensity}
                  onChange={(event) =>
                    setSettings((prev) => ({
                      ...prev,
                      compactDensity: event.target.checked
                    }))
                  }
                />
              </label>
              <label className="settings-row">
                <span>Reduce motion</span>
                <input
                  type="checkbox"
                  checked={settings.reducedMotion}
                  onChange={(event) =>
                    setSettings((prev) => ({
                      ...prev,
                      reducedMotion: event.target.checked
                    }))
                  }
                />
              </label>
              <label className="settings-row">
                <span>Glass effect</span>
                <input
                  type="checkbox"
                  checked={settings.glassEffect}
                  onChange={(event) =>
                    setSettings((prev) => ({
                      ...prev,
                      glassEffect: event.target.checked
                    }))
                  }
                />
              </label>
            </section>

            <section className="settings-group">
              <h3>Theme</h3>
              <div className="settings-theme-mode">
                <button
                  type="button"
                  className={settings.themeMode === "light" ? "settings-chip settings-chip-active" : "settings-chip"}
                  onClick={() => setSettings((prev) => ({ ...prev, themeMode: "light" }))}
                >
                  Light
                </button>
                <button
                  type="button"
                  className={settings.themeMode === "dark" ? "settings-chip settings-chip-active" : "settings-chip"}
                  onClick={() => setSettings((prev) => ({ ...prev, themeMode: "dark" }))}
                >
                  Dark
                </button>
              </div>

              <div className="settings-tone-grid">
                {toneOptions.map((tone) => (
                  <button
                    key={tone.value}
                    type="button"
                    className={
                      settings.themeTone === tone.value
                        ? "settings-tone-btn settings-tone-btn-active"
                        : "settings-tone-btn"
                    }
                    onClick={() => setSettings((prev) => ({ ...prev, themeTone: tone.value }))}
                  >
                    <span className={`settings-tone-dot settings-tone-${tone.value}`} />
                    {tone.label}
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

