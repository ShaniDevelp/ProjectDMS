"use client";

import { BoxesIcon, ChartNoAxesCombinedIcon, HouseIcon, ListIcon, PlusIcon, StoreIcon, TruckIcon, UsersIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { LinkPending } from "./LinkPending";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { Role } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { MyBell } from "./MyBell";
import { SwitchRole } from "./SwitchRole";
import { UserMenu } from "./UserMenu";
import { BayyanMark } from "@/components/BayyanLogo";

export type ShellTab = { href: string; label: string; exact?: boolean; icon?: "home" | "list" | "shop" | "truck" | "chart" | "team" | "stock" };
export type ShellAction = { href: string; label: string };

const ICONS: Record<NonNullable<ShellTab["icon"]>, LucideIcon> = {
  home: HouseIcon,
  list: ListIcon,
  shop: StoreIcon,
  truck: TruckIcon,
  chart: ChartNoAxesCombinedIcon,
  team: UsersIcon,
  stock: BoxesIcon,
};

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
  wide,
  children,
}: {
  user: { name: string; email: string; role: Role; roles?: Role[] };
  business: string;
  home: string;
  tabs: ShellTab[];
  action?: ShellAction;
  /** Wider page for dashboards. */
  wide?: boolean;
  children: ReactNode;
}) {
  const path = usePathname();
  const on = (t: ShellTab) => (t.exact ? path === t.href : path === t.href || path.startsWith(`${t.href}/`));
  // The bottom bar is for hopping between sections; skip it on the order form (it has its own button bar) and when there is only one section.
  const bottomNav = tabs.length > 1 && !(action && path === action.href);
  const half = Math.ceil(tabs.length / 2);
  const left = tabs.slice(0, half);
  const right = tabs.slice(half);

  const tabLink = (t: ShellTab) => {
    const active = on(t);
    const Icon = ICONS[t.icon ?? "list"];
    return (
      <Link
        key={t.href}
        href={t.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative flex flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium outline-none transition-colors focus-visible:text-primary",
          active ? "text-primary" : "text-muted-foreground active:text-foreground",
        )}
      >
        <span
          className={cn(
            "flex h-7 w-12 items-center justify-center rounded-full transition-all duration-200",
            active ? "bg-primary/10 scale-100" : "scale-95 group-active:bg-muted",
          )}
        >
          <Icon className="size-[22px]" strokeWidth={active ? 2.2 : 1.8} aria-hidden />
        </span>
        {t.label}
        <LinkPending className="absolute top-1.5 right-[calc(50%-1.75rem)] size-2.5 text-primary" />
      </Link>
    );
  };

  return (
    <div className="min-w-0 flex-1">
      <header className="no-print sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
        <div className={cn("mx-auto flex h-14 items-center", wide ? "max-w-7xl" : "max-w-6xl", " gap-3 px-4 md:px-8")}>
          <Link href={home} className="flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" aria-label="Home">
            <BayyanMark size={32} className="shrink-0" />
            <span className="truncate text-sm font-semibold tracking-tight text-foreground">{business}</span>
          </Link>
          <nav aria-label="Main" className="ml-2 hidden items-center gap-1 md:flex">
            {tabs.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                aria-current={on(t) ? "page" : undefined}
                className={cn(
                  "whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  on(t) ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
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
            {user.roles && <SwitchRole role={user.role} roles={user.roles} />}
            <MyBell />
            <UserMenu name={user.name} role={user.role} email={user.email} />
          </div>
        </div>
      </header>
      <main className={cn("mx-auto px-4 pt-5 md:px-8", wide ? "max-w-7xl" : "max-w-6xl", bottomNav ? "pb-28 md:pb-10" : "pb-24 md:pb-10")}>{children}</main>
      {bottomNav && (
        <nav
          aria-label="Sections"
          className="no-print fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_-8px_rgb(15_23_42/0.12)] backdrop-blur-md md:hidden"
        >
          <div className="mx-auto flex max-w-md items-stretch">
            {left.map(tabLink)}
            {action && (
              <div className="flex flex-1 items-start justify-center">
                <Link
                  href={action.href}
                  aria-label={action.label.replace(/^\+\s*/, "")}
                  className="-mt-5 flex size-14 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-sky-700 text-white shadow-lg shadow-sky-600/30 ring-4 ring-background outline-none transition-transform duration-150 active:scale-95 focus-visible:ring-sky-300"
                >
                  <PlusIcon className="size-7" strokeWidth={2.2} aria-hidden />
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
