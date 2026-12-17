import { CeoBirthdayReminders } from "../components/CeoBirthdayReminders";
import { UiLanguageContext, UiText, type UiLanguage, type UiMessage } from "../components/UiText";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { subscribePendingAccess } from "../services/repositories/access.repository";
import { canReadFinance, canReadHr, isCeo } from "../types/auth";

const navItems: { to: string; label: UiMessage; icon: string; canView?: typeof canReadHr }[] = [
  { to: "/projects", label: "Mighty-Mainboard", icon: "M4 5h16v14H4zM4 9h16M8 13h8m-8 3h5" },
  { to: "/todos", label: "Mighty-Tasks", icon: "M4 5h16v14H4zM9 5v14M15 5v14M6 9h1m4 0h2m4 0h1" },
  { to: "/my-tasks", label: "My Task", icon: "M7 3h10v18H7zM9 8l2 2 4-4m-6 9 2 2 4-4" },
  { to: "/my-work", label: "My Dashboard", icon: "M4 4h7v7H4zM14 4h6v4h-6zM4 14h7v6H4zM14 11h6v9h-6z" },
  { to: "/hr", label: "HR", icon: "M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM5 20v-2a7 5 0 0 1 14 0v2M18 5a3 3 0 0 1 0 6" , canView: canReadHr },
  { to: "/finance", label: "Finance", icon: "M4 7h16v12H4zM4 10h16m-12 5h3m5 0h1", canView: canReadFinance },
];

type ThemeMode = "light" | "dark";
type ThemeTone = "ocean" | "mint" | "reader" | "sunset" | "violet" | "technician";

interface AppSettings {
  themeMode: ThemeMode;
  language: UiLanguage;
  themeTone: ThemeTone;
  compactDensity: boolean;
  reducedMotion: boolean;
  glassEffect: boolean;
}

const settingsStorageKey = "ms-app-settings-v1";

const defaultSettings: AppSettings = {
  themeMode: "light",
  language: "en",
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

    const parsed = JSON.parse(raw) as Partial<Omit<AppSettings, "themeTone">> & { themeTone?: ThemeTone | "sky" };
    const themeTone = parsed.themeTone === "sky" ? "reader" : parsed.themeTone;
    return {
      themeMode: parsed.themeMode === "dark" ? "dark" : "light",
      language: parsed.language === "vi" ? "vi" : "en",
      themeTone:
        themeTone === "mint" ||
        themeTone === "reader" ||
        themeTone === "sunset" ||
        themeTone === "violet" ||
        themeTone === "technician"
          ? themeTone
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
  const { pathname } = useLocation();
  const { user, logout } = useAuth();
  const profileMenu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function closeOnOutsideClick(event: PointerEvent) {
      const menu = profileMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) {
        menu.open = false;
      }
    }

    document.addEventListener("pointerdown", closeOnOutsideClick, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick, true);
  }, []);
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
    root.lang = settings.language;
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
      { value: "reader" as ThemeTone, label: "Reader" },
      { value: "sunset" as ThemeTone, label: "Sunset" },
      { value: "violet" as ThemeTone, label: "Violet" },
      { value: "technician" as ThemeTone, label: "Technician" }
    ],
    []
  );

  const profileInitial = (user?.displayName?.charAt(0) || user?.email?.charAt(0) || "?").toUpperCase();
  const profileAvatarUrl = resolveAvatarUrl(user?.photoURL, user?.email || undefined);

  useEffect(() => {
    setIsProfileAvatarBroken(false);
  }, [profileAvatarUrl]);

  return (
    <UiLanguageContext.Provider value={settings.language}>
    <div className="app-shell" translate="no">
      <aside className="sidebar">
        <Link to="/projects" className="brand">
          Mighty Stone
        </Link>
        <p className="role-badge"><UiText id="Role" />: {user?.role}</p>
        <nav className="main-nav">
          {navItems.filter((item) => !item.canView || item.canView(user)).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }: { isActive: boolean }) =>
                isActive ? "nav-link nav-link-active" : "nav-link"
              }
            >
              <svg className="nav-link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={item.icon} />
              </svg>
              <UiText id={item.label} />
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom-actions">
          <div className="sidebar-quick-settings">
            <button type="button" className="sidebar-settings-btn" aria-pressed={settings.themeMode === "dark"}
              aria-label={settings.language === "vi" ? "Chế độ tối" : "Dark mode"}
              onClick={() => setSettings((previous) => ({ ...previous, themeMode: previous.themeMode === "dark" ? "light" : "dark" }))}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {settings.themeMode === "dark"
                  ? <path d="M20.9 13.3A9 9 0 0 1 10.7 3.1a9 9 0 1 0 10.2 10.2Z" />
                  : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>}
              </svg>
            </button>
            <button type="button" className="sidebar-settings-btn" aria-pressed={settings.language === "vi"}
              aria-label={settings.language === "vi" ? "Dùng tiếng Việt" : "Use Vietnamese"}
              onClick={() => setSettings((previous) => ({ ...previous, language: previous.language === "vi" ? "en" : "vi" }))}>
              {settings.language === "vi" ? "VN" : "EN"}
            </button>
          </div>
          <button
            type="button"
            className="sidebar-settings-btn"
            onClick={() => setIsSettingsOpen(true)}
          >
            <UiText id="Settings" />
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
              <details ref={profileMenu} className="profile-menu" onKeyDown={(event) => {
                if (event.key !== "Escape" || !event.currentTarget.open) return;
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }}>
                <summary className="profile-mini-avatar" aria-label={settings.language === "vi" ? "Menu tài khoản" : "Account menu"}>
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
                </summary>
                <div className="profile-menu-panel">
                  <button type="button" className="ghost-btn" onClick={() => void logout()}><UiText id="Sign out" /></button>
                </div>
              </details>
            </div>
          </div>
        </header>
        {ceo && user && pathname !== "/my-work" && <CeoBirthdayReminders key={user.uid} uid={user.uid} />}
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
              <h2><UiText id="Settings" /></h2>
              <button type="button" className="modal-close-btn" onClick={() => setIsSettingsOpen(false)}>
                <UiText id="Close" />
              </button>
            </div>

            <section className="settings-group">
              <h3><UiText id="Important Preferences" /></h3>
              <label className="settings-row">
                <span><UiText id="Compact UI density" /></span>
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
                <span><UiText id="Reduce motion" /></span>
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
                <span><UiText id="Glass effect" /></span>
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
              <h3><UiText id="Theme" /></h3>
              <div className="settings-theme-mode">
                <button
                  type="button"
                  className={settings.themeMode === "light" ? "settings-chip settings-chip-active" : "settings-chip"}
                  onClick={() => setSettings((prev) => ({ ...prev, themeMode: "light" }))}
                >
                  <UiText id="Light" />
                </button>
                <button
                  type="button"
                  className={settings.themeMode === "dark" ? "settings-chip settings-chip-active" : "settings-chip"}
                  onClick={() => setSettings((prev) => ({ ...prev, themeMode: "dark" }))}
                >
                  <UiText id="Dark" />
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
    </UiLanguageContext.Provider>
  );
}

