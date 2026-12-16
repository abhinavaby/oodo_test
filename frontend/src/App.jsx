import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  MapPin,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  Wrench,
} from "lucide-react";
import AdminPortal from "./portals/AdminPortal.jsx";
import CustomerPortal from "./portals/CustomerPortal.jsx";
import StaffPortal from "./portals/StaffPortal.jsx";
import { authService, getApiMode, notificationService } from "./services/platformApi.js";
import { PORTAL_PATHS, ROLE_LABELS, ROLES } from "./domain/business.js";
import { FormField, StatusBadge } from "./components/ui.jsx";

const navigation = {
  [ROLES.ADMIN]: [
    { label: "Overview", path: "/admin/dashboard", icon: LayoutDashboard },
    { label: "Bookings", path: "/admin/bookings", icon: CalendarDays },
    { label: "Facilities", path: "/admin/facilities", icon: Activity },
    { label: "Branches", path: "/admin/branches", icon: MapPin },
    { label: "People", path: "/admin/people", icon: Users },
    { label: "Payments", path: "/admin/finance", icon: CreditCard },
    { label: "Analytics", path: "/admin/analytics", icon: BarChart3 },
    { label: "Activity log", path: "/admin/activity", icon: ClipboardList },
    { label: "Settings", path: "/admin/settings", icon: Settings2 },
  ],
  [ROLES.STAFF]: [
    { label: "Today's schedule", path: "/staff/today", icon: CalendarDays },
    { label: "Court status", path: "/staff/courts", icon: MapPin },
    { label: "Live sessions", path: "/staff/sessions", icon: Activity },
    { label: "Maintenance", path: "/staff/maintenance", icon: Wrench },
    { label: "Customers", path: "/staff/customers", icon: Users },
  ],
};

const pageTitles = {
  "/admin/dashboard": "Business overview",
  "/admin/bookings": "Bookings",
  "/admin/facilities": "Facilities",
  "/admin/branches": "Branches",
  "/admin/people": "People",
  "/admin/finance": "Payments",
  "/admin/analytics": "Analytics",
  "/admin/activity": "Activity log",
  "/admin/settings": "Business settings",
  "/staff/today": "Today's schedule",
  "/staff/courts": "Court status",
  "/staff/sessions": "Live sessions",
  "/staff/maintenance": "Maintenance",
  "/staff/customers": "Customers",
};

function usePathname() {
  const [pathname, setPathname] = useState(window.location.pathname);
  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const navigate = useCallback((path, replace = false) => {
    if (path !== window.location.pathname) {
      window.history[replace ? "replaceState" : "pushState"]({}, "", path);
    }
    setPathname(path);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);
  return [pathname, navigate];
}

function NotificationButton({ notify }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const unread = items.filter((item) => !item.read).length;

  async function toggle() {
    if (!open) {
      try {
        const response = await notificationService.list();
        setItems(response.data);
      } catch (error) {
        notify(error.message, "error");
      }
    }
    setOpen((value) => !value);
  }

  async function markRead(item) {
    try {
      const response = await notificationService.markRead(item.id);
      setItems((current) => current.map((notification) => notification.id === item.id ? response.data : notification));
    } catch (error) {
      notify(error.message, "error");
    }
  }

  return (
    <div className="notification-wrap">
      <button className="icon-button notification-button" aria-label="Notifications" onClick={toggle}>
        <Bell size={18} />
        {unread > 0 && <span className="notification-count">{unread}</span>}
      </button>
      {open && (
        <div className="notification-popover">
          <div className="popover-heading"><strong>Notifications</strong><span>{unread} new</span></div>
          {items.length === 0 && <p className="popover-empty">You're all caught up.</p>}
          {items.map((item) => (
            <button key={item.id} className={`notification-item${item.read ? " is-read" : ""}`} onClick={() => markRead(item)}>
              <span className="notification-mark" />
              <span><strong>{item.title}</strong><small>{item.body}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function RolePicker({ user, onChange, compact = false }) {
  return (
    <label className={`role-picker${compact ? " role-picker-compact" : ""}`}>
      {!compact && <span>DEMO AS</span>}
      <select aria-label="Switch demo role" value={user.role} onChange={(event) => onChange(event.target.value)}>
        {Object.values(ROLES).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
      </select>
      <ChevronDown size={14} />
    </label>
  );
}

function OperationsShell({ user, pathname, navigate, onRoleChange, onLogout, logoutLoading, notify, children, demoMode, dashboardSearch, onDashboardSearchChange }) {
  const links = navigation[user.role] || [];
  const activeTitle = pageTitles[pathname] || links[0]?.label || "";
  const isAdminDashboard = user.role === ROLES.ADMIN && pathname === "/admin/dashboard";
  const searchInputRef = useRef(null);
  const adminGroups = [
    { title: "MAIN MENU", items: links.slice(0, 3) },
    { title: "OPERATIONS", items: links.slice(3, 6) },
    { title: "INSIGHTS", items: links.slice(6) },
  ];

  useEffect(() => {
    if (!isAdminDashboard) return undefined;
    function focusDashboardSearch(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", focusDashboardSearch);
    return () => window.removeEventListener("keydown", focusDashboardSearch);
  }, [isAdminDashboard]);

  return (
    <div className={`operations-shell${isAdminDashboard ? " admin-dashboard-theme" : ""}`}>
      <aside className="operations-sidebar">
        <button className="product-brand" onClick={() => navigate(PORTAL_PATHS[user.role])} aria-label="Playfield home">
          <span className="brand-symbol">P</span>
          <span>playfield<small>SPORTS CLUBS</small></span>
        </button>
        <div className="sidebar-label">{isAdminDashboard ? "WORKSPACE" : user.role === ROLES.ADMIN ? "MANAGE" : "YOUR BRANCH"}</div>
        <nav className="operations-nav" aria-label={`${ROLE_LABELS[user.role]} navigation`}>
          {isAdminDashboard
            ? adminGroups.map((group) => (
              <div className="nav-group" key={group.title}>
                <span className="nav-group-title">{group.title}</span>
                {group.items.map(({ label, path, icon: Icon }) => (
                  <button key={path} className={`nav-item${pathname === path ? " active" : ""}`} onClick={() => navigate(path)}>
                    <Icon size={17} /><span>{label}</span>
                  </button>
                ))}
              </div>
            ))
            : links.map(({ label, path, icon: Icon }) => (
              <button key={path} className={`nav-item${pathname === path ? " active" : ""}`} onClick={() => navigate(path)}>
                <Icon size={17} /><span>{label}</span>
                {path === "/staff/today" && <span className="nav-live-dot" />}
              </button>
            ))}
        </nav>
        <div className="sidebar-foot">
          <div className="help-note"><CircleHelp size={16} /><span>Need a hand?<small>Visit the operations guide</small></span></div>
          <div className="current-user">
            <span className="user-avatar">{user.avatar}</span>
            <span><strong>{user.name}</strong><small>{ROLE_LABELS[user.role]}</small></span>
            <ShieldCheck size={15} />
          </div>
        </div>
      </aside>
      <section className="operations-main">
        <header className="operations-topbar">
          <div className="breadcrumbs"><span>{isAdminDashboard ? "Dashboard" : user.role === ROLES.ADMIN ? "Company" : "Operations"}</span><span>›</span><strong>{isAdminDashboard ? "Overview" : activeTitle}</strong></div>
          <div className="topbar-tools">
            {user.role === ROLES.STAFF && <span className="branch-presence"><i /> {user.branchIds.length} assigned locations</span>}
            {isAdminDashboard && <label className="admin-dashboard-search"><Search size={15} /><input ref={searchInputRef} value={dashboardSearch} onChange={(event) => onDashboardSearchChange(event.target.value)} placeholder="Search transactions" aria-label="Search transactions" /><kbd>Ctrl K</kbd></label>}
            <span className={`environment-pill${demoMode ? "" : " environment-pill-live"}`}><i /> {demoMode ? "MOCK DATA" : "LIVE API"}</span>
            <NotificationButton notify={notify} />
            {demoMode && <RolePicker user={user} onChange={onRoleChange} compact />}
            <button className="button button-secondary button-small sign-out-button" onClick={onLogout} disabled={logoutLoading}>
              <LogOut size={14} /> {logoutLoading ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </header>
        <main className="portal-content">{children}</main>
      </section>
    </div>
  );
}

function AuthScreen({ onLogin, error, loading }) {
  return (
    <main className="auth-screen">
      <form className="auth-card" onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        onLogin({ email: values.get("email"), password: values.get("password") });
      }}>
        <div className="auth-brand"><span className="brand-symbol">P</span><span>playfield<small>SPORTS CLUBS</small></span></div>
        <p className="eyebrow">WELCOME BACK</p>
        <h1>Sign in to Playfield.</h1>
        <p className="auth-description">Use your organization account to manage bookings and facilities.</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <FormField label="Work email"><input name="email" type="email" autoComplete="username" required placeholder="you@company.com" /></FormField>
        <FormField label="Password"><input name="password" type="password" autoComplete="current-password" required /></FormField>
        <button className="button button-primary auth-submit" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
        <section className="auth-demo" aria-label="Demo sign in">
          <p>Or continue with a demo account</p>
          <div className="auth-demo-options">
            {[ROLES.ADMIN, ROLES.STAFF, ROLES.CUSTOMER].map((role) => (
              <button
                key={role}
                className="button auth-demo-button"
                type="button"
                disabled={loading}
                onClick={() => onLogin({ role })}
              >
                {loading ? "Signing in…" : `Continue as ${ROLE_LABELS[role]}`}
              </button>
            ))}
          </div>
        </section>
        <small className="auth-footnote">Account roles and branch access are supplied by the backend.</small>
      </form>
    </main>
  );
}

export default function App() {
  const [pathname, navigate] = usePathname();
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [toastId, setToastId] = useState(0);
  const [dashboardSearch, setDashboardSearch] = useState("");
  const apiMode = useMemo(() => getApiMode(), []);

  const notify = useCallback((message, kind = "success") => {
    setToast({ message, kind });
    setToastId((id) => id + 1);
  }, []);

  useEffect(() => {
    let active = true;
    authService.session()
      .then((response) => {
        if (active) setUser(response.data);
      })
      .catch((error) => {
        if (active && error.status !== 401) setSessionError(error.message);
      })
      .finally(() => {
        if (active) setSessionLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast, toastId]);

  const changeRole = useCallback(async (role) => {
    if (apiMode !== "mock") {
      notify("Role switching is available in the local demo only. Sign in with an account for the correct role.");
      return;
    }
    try {
      const response = await authService.login({ role });
      setUser(response.data);
      setSessionError("");
      navigate(PORTAL_PATHS[role]);
      notify(`Demo opened as ${ROLE_LABELS[role].toLowerCase()}.`);
    } catch (error) {
      notify(error.message, "error");
    }
  }, [apiMode, navigate, notify]);

  const signIn = useCallback(async (credentials) => {
    setLoginLoading(true);
    setSessionError("");
    try {
      const response = await authService.login(credentials);
      setUser(response.data);
      navigate(PORTAL_PATHS[response.data.role], true);
    } catch (error) {
      setSessionError(error.message);
    } finally {
      setLoginLoading(false);
    }
  }, [navigate]);

  const signOut = useCallback(async () => {
    setLogoutLoading(true);
    try {
      await authService.logout();
      setUser(null);
      setSessionError("");
      navigate("/", true);
    } catch (error) {
      notify(error.message || "Could not sign out. Please try again.", "error");
    } finally {
      setLogoutLoading(false);
    }
  }, [navigate, notify]);

  useEffect(() => {
    if (sessionLoading || !user) return;
    const customerPath = pathname === "/" || pathname.startsWith("/my-bookings");
    const adminPath = pathname.startsWith("/admin");
    const staffPath = pathname.startsWith("/staff");
    if (user.role === ROLES.ADMIN && !adminPath) navigate(PORTAL_PATHS.admin, true);
    if (user.role === ROLES.STAFF && !staffPath) navigate(PORTAL_PATHS.staff, true);
    if (user.role === ROLES.CUSTOMER && !customerPath) navigate(PORTAL_PATHS.customer, true);
  }, [pathname, sessionLoading, user, navigate]);

  const portal = useMemo(() => {
    if (!user) return null;
    if (user.role === ROLES.CUSTOMER) {
      return <CustomerPortal user={user} pathname={pathname} navigate={navigate} notify={notify} onRoleChange={changeRole} onLogout={signOut} logoutLoading={logoutLoading} demoMode={apiMode === "mock"} />;
    }
    if (user.role === ROLES.STAFF) {
      return (
        <OperationsShell user={user} pathname={pathname} navigate={navigate} onRoleChange={changeRole} onLogout={signOut} logoutLoading={logoutLoading} notify={notify} demoMode={apiMode === "mock"}>
          <StaffPortal user={user} pathname={pathname} navigate={navigate} notify={notify} />
        </OperationsShell>
      );
    }
    return (
      <OperationsShell user={user} pathname={pathname} navigate={navigate} onRoleChange={changeRole} onLogout={signOut} logoutLoading={logoutLoading} notify={notify} demoMode={apiMode === "mock"} dashboardSearch={dashboardSearch} onDashboardSearchChange={setDashboardSearch}>
        <AdminPortal user={user} pathname={pathname} navigate={navigate} notify={notify} dashboardSearch={dashboardSearch} />
      </OperationsShell>
    );
  }, [user, pathname, navigate, notify, changeRole, apiMode, dashboardSearch]);

  if (sessionLoading) return <div className="app-loading"><span className="loading-mark">P</span><p>Opening Playfield…</p></div>;
  if (!user) return <AuthScreen onLogin={signIn} error={sessionError} loading={loginLoading} />;
  if (sessionError) return <main className="fatal-error"><h1>Couldn't open the demo</h1><p>{sessionError}</p><button className="button button-primary" onClick={() => window.location.reload()}>Reload demo</button></main>;
  return (
    <>
      {portal}
      <div className="screen-reader-only" aria-live="polite">{apiMode === "mock" ? "Development mock data enabled" : "Connected to live API"}</div>
      {toast && <div className={`toast toast-${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}><StatusBadge status={toast.kind === "error" ? "failed" : "succeeded"} />{toast.message}<button aria-label="Dismiss notification" onClick={() => setToast(null)}>×</button></div>}
    </>
  );
}
