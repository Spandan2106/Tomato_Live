import React from "react";
import { Moon, Sun } from "lucide-react";
import { BrandMark } from "../../components/layout/BrandMark";
import { useTheme } from "../../app/providers/ThemeProvider";
import authHeroImg from "../../assets/images/auth_city_delivery_1798217549701.jpg";

export function AuthLayout({
  title,
  subtitle,
  children,
  footer
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { resolvedTheme, toggleTheme } = useTheme();

  return (
    <div className="grid min-h-screen bg-[var(--bg-canvas)] lg:grid-cols-12">
      {/* Left editorial visual column on desktop */}
      <div className="relative hidden lg:col-span-5 lg:flex lg:flex-col lg:justify-between overflow-hidden bg-[#111318]">
        <img
          src={authHeroImg}
          alt="City avenue at twilight with amber and crimson traffic trails"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-85"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/30"
        />

        <div className="relative z-10 p-10">
          <div className="inline-flex items-center gap-2.5">
            <svg
              width="26"
              height="26"
              viewBox="0 0 28 28"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <rect width="28" height="28" rx="8" fill="#E05344" />
              <circle cx="14" cy="15.5" r="7" fill="white" fillOpacity="0.96" />
              <path
                d="M14 6.5C15.6 8.2 17.5 8.5 18.8 8.3C17.8 9.9 16 10.7 14 10.7C12 10.7 10.2 9.9 9.2 8.3C10.5 8.5 12.4 8.2 14 6.5Z"
                fill="#14532d"
              />
              <circle cx="14" cy="15.5" r="2.2" fill="#E05344" />
            </svg>
            <span className="text-base font-semibold tracking-tight text-white">
              Tomato Live
            </span>
          </div>
        </div>

        <div className="relative z-10 p-10">
          <p className="max-w-sm text-2xl font-semibold leading-snug tracking-tight text-white">
            Precision dispatch and live tracking across every mile.
          </p>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/75">
            Transactional order assignment, capacity-aware rider matching, and real-time
            Server-Sent Events tracking backed by PostgreSQL and Redis.
          </p>
        </div>
      </div>

      {/* Right authentication form column */}
      <div className="flex flex-col justify-between px-5 py-6 sm:px-10 lg:col-span-7 lg:px-16">
        <div className="flex items-center justify-between">
          <div className="lg:invisible">
            <BrandMark />
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} theme`}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="mx-auto my-10 w-full max-w-md">
          <div className="mb-8">
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {title}
            </h1>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">{subtitle}</p>
          </div>
          {children}
          {footer ? <div className="mt-6 text-center text-sm text-[var(--text-secondary)]">{footer}</div> : null}
        </div>

        <p className="text-center text-xs text-[var(--text-muted)]">
          Tomato Live · Single-city delivery dispatch platform
        </p>
      </div>
    </div>
  );
}
