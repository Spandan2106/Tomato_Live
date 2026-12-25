import React, { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  BarChart3,
  Bike,
  ClipboardList,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Navigation,
  PackagePlus,
  Radio,
  Server,
  Sun,
  Users,
  X
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { NotificationBell } from "../notifications/NotificationBell";
import { NotificationCenter } from "../notifications/NotificationCenter";
import { ToastContainer } from "../notifications/ToastContainer";
import { useAuth } from "../../app/providers/AuthProvider";
import { useTheme } from "../../app/providers/ThemeProvider";
import { cn } from "../../utils/cn";
import type { UserRole } from "../../types/auth";

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

const NAV_BY_ROLE: Record<UserRole, NavItem[]> = {
  CUSTOMER: [
    { to: "/customer", label: "Overview", shortLabel: "Home", icon: LayoutDashboard, end: true },
    { to: "/customer/order/new", label: "Place order", shortLabel: "New", icon: PackagePlus },
    { to: "/customer/orders", label: "Order history", shortLabel: "Orders", icon: History },
    { to: "/customer/track", label: "Live tracking", shortLabel: "Track", icon: Radio }
  ],
  RIDER: [
    { to: "/rider", label: "Home", shortLabel: "Home", icon: LayoutDashboard, end: true },
    { to: "/rider/offers", label: "Offers", shortLabel: "Offers", icon: ClipboardList },
    { to: "/rider/delivery", label: "Active delivery", shortLabel: "Delivery", icon: Navigation },
    { to: "/rider/settings", label: "Status & capacity", shortLabel: "Status", icon: Bike }
  ],
  ADMIN: [
    { to: "/admin", label: "Operations", shortLabel: "Overview", icon: LayoutDashboard, end: true },
    { to: "/admin/health", label: "System health", shortLabel: "Health", icon: Server },
    { to: "/admin/orders", label: "Orders", shortLabel: "Orders", icon: ClipboardList },
    { to: "/admin/riders", label: "Riders", shortLabel: "Riders", icon: Users },
    { to: "/admin/analytics", label: "Analytics", shortLabel: "Analytics", icon: BarChart3 }
  ]
};

const ROLE_LABELS: Record<UserRole, string> = {
  CUSTOMER: "Customer",
  RIDER: "Rider",
  ADMIN: "Administrator"
};

export function AppShell({
  title,
  breadcrumb,
  headerActions,
  children
}: {
  title: string;
  breadcrumb?: string;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  const role: UserRole = user?.role ?? "CUSTOMER";
  const navItems = NAV_BY_ROLE[role];
  const mobileBottomItems = navItems.slice(0, 4);

  const renderNavLinks = (onSelect?: () => void) => (
    <nav className="space-y-1" aria-label={`${ROLE_LABELS[role]} navigation`}>
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onSelect}
            className={({ isActive }) =>
              cn(
                "flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-150",
                isActive
                  ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex h-16 items-center border-b border-[var(--border-subtle)] px-5">
          <Link to={navItems[0].to} className="focus-visible:outline-2 focus-visible:outline-offset-4 rounded-md">
            <BrandMark />
          </Link>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4">
          <p className="px-3 pb-2 text-xs font-medium text-[var(--text-muted)]">
            {ROLE_LABELS[role]} workspace
          </p>
          {renderNavLinks()}
        </div>

        <div className="border-t border-[var(--border-subtle)] p-4 space-y-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)]">
              {(user?.name ?? "U").slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                {user?.name ?? "Account"}
              </p>
              <p className="truncate text-xs text-[var(--text-muted)]">
                {user?.email ?? ""}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {resolvedTheme === "dark" ? (
                <>
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dark</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => logout()}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--status-error)] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {mobileMenuOpen ? (
          <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileMenuOpen(false)}
              className="absolute inset-0 bg-black/45 backdrop-blur-[1px]"
            />
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
            >
              <div className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-4">
                <BrandMark />
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-3 py-4">
                <p className="px-3 pb-2 text-xs font-medium text-[var(--text-muted)]">
                  {ROLE_LABELS[role]} workspace
                </p>
                {renderNavLinks(() => setMobileMenuOpen(false))}
              </div>
              <div className="border-t border-[var(--border-subtle)] p-4 space-y-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--text-primary)]">{user?.name}</p>
                  <p className="truncate text-xs text-[var(--text-muted)]">
                    {ROLE_LABELS[role]} · {user?.email}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  >
                    {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    <span>{resolvedTheme === "dark" ? "Light" : "Dark"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => logout()}
                    className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--status-error)] hover:bg-[var(--accent-soft)] cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Main viewport column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 lg:h-16 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              {breadcrumb ? (
                <p className="hidden truncate text-xs text-[var(--text-muted)] sm:block">
                  {breadcrumb}
                </p>
              ) : null}
              <h1 className="truncate text-base font-semibold tracking-tight text-[var(--text-primary)] sm:text-lg">
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {headerActions ? <div className="hidden sm:flex items-center gap-2">{headerActions}</div> : null}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} theme`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] lg:hidden cursor-pointer"
            >
              {resolvedTheme === "dark" ? (
                <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
              ) : (
                <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
              )}
            </button>
            <NotificationBell />
          </div>
        </header>

        <main className="flex-1 px-4 pb-24 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-6">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>

      {/* Mobile bottom tab bar — compact (< 10% viewport height) */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-stretch border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-xs lg:hidden"
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap transition-colors",
                  isActive
                    ? "text-[var(--accent-text)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                )
              }
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{item.shortLabel}</span>
            </NavLink>
          );
        })}
        {role === "ADMIN" ? (
          <NavLink
            to="/admin/analytics"
            className={({ isActive }) =>
              cn(
                "flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap transition-colors",
                isActive
                  ? "text-[var(--accent-text)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              )
            }
          >
            <Activity className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Stats</span>
          </NavLink>
        ) : null}
      </nav>

      <NotificationCenter />
      <ToastContainer />
    </div>
  );
}
