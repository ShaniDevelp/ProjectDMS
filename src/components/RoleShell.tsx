"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { Role } from "@/lib/roles";
import { MyBell } from "./MyBell";
import { UserMenu } from "./UserMenu";

export type ShellTab = { href: string; label: string; exact?: boolean; icon?: "home" | "list" | "shop" | "truck" };
export type ShellAction = { href: string; label: string };

function Icon({ name }: { name: NonNullable<ShellTab["icon"]> }) {
  const p = {
    home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
    list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
    shop: "M4 9l1-5h14l1 5M4 9v11h16V9M4 9a3 3 0 006 0 3 3 0 006 0 3 3 0 004 0M10 20v-6h4v6",
    truck: "M3 6h11v10H3zM14 9h4l3 3v4h-7M7 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM17 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  }[name];
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={p} />
    </svg>
  );
}

/**
 * Shell for salespeople and delivery men. Phone: a slim top bar (logo, bell, account) and a bottom tab bar with the
 * main action in the middle, all within thumb reach. Desktop: tabs and the action sit in the top bar.
 */
export function RoleShell({
  user,
  business,
  home,
  tabs,
  action,
  children,
}: {
  user: { name: string; email: string; role: Role };
  business: string;
  home: string;
  tabs: ShellTab[];
  action?: ShellAction;
  children: ReactNode;
}) {
  const path = usePathname();
  const on = (t: ShellTab) => (t.exact ? path === t.href : path === t.href || path.startsWith(`${t.href}/`));
  // The bottom bar is for hopping between sections; skip it on the order form (it has its own button bar) and when there is only one section.
  const bottomNav = tabs.length > 1 && !(action && path === action.href);
  const half = Math.ceil(tabs.length / 2);
  const left = tabs.slice(0, half);
  const right = tabs.slice(half);

  const tabLink = (t: ShellTab) => (
    <Link
      key={t.href}
      href={t.href}
      aria-current={on(t) ? "page" : undefined}
      className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${on(t) ? "text-sky-700" : "text-slate-500"}`}
    >
      <Icon name={t.icon ?? "list"} />
      {t.label}
    </Link>
  );

  return (
    <div className="min-w-0 flex-1">
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 md:px-8">
          <Link href={home} className="flex min-w-0 items-center gap-2" aria-label="Home">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-600 text-sm font-bold text-white">D</span>
            <span className="truncate text-sm font-semibold text-slate-800">{business}</span>
          </Link>
          <nav aria-label="Main" className="ml-2 hidden items-center gap-1 md:flex">
            {tabs.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                aria-current={on(t) ? "page" : undefined}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${on(t) ? "bg-sky-50 text-sky-700" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {t.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            {action && (
              <div className="hidden md:block">
                <Link href={action.href} className="btn-primary px-3">
                  {action.label}
                </Link>
              </div>
            )}
            <MyBell />
            <UserMenu name={user.name} role={user.role} email={user.email} />
          </div>
        </div>
      </header>
      <main className={`mx-auto max-w-6xl px-4 pt-5 md:px-8 ${bottomNav ? "pb-28 md:pb-10" : "pb-24 md:pb-10"}`}>{children}</main>
      {bottomNav && (
        <nav aria-label="Sections" className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          <div className="mx-auto flex max-w-md items-stretch">
            {left.map(tabLink)}
            {action && (
              <div className="flex flex-1 items-start justify-center">
                <Link
                  href={action.href}
                  aria-label={action.label.replace(/^\+\s*/, "")}
                  className="-mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-sky-600 text-3xl font-light text-white shadow-lg ring-4 ring-white active:bg-sky-700"
                >
                  +
                </Link>
              </div>
            )}
            {right.map(tabLink)}
          </div>
        </nav>
      )}
    </div>
  );
}
