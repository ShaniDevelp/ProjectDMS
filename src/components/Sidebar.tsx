"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NotificationBell } from "./NotificationBell";
import { signOut } from "./UserMenu";

// ───────────────────────── icons (24px stroke, Lucide-style) ─────────────────────────
const P: Record<string, ReactNode> = {
  bell: <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />,
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </>
  ),
  order: (
    <>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M12 11h4M12 16h4M8 11h.01M8 16h.01" />
    </>
  ),
  invoice: <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1ZM16 8h-6M16 12h-6M13 16h-3" />,
  return: <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  cash: (
    <>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <circle cx="12" cy="12" r="2" />
      <path d="M6 12h.01M18 12h.01" />
    </>
  ),
  cart: (
    <>
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </>
  ),
  package: <path d="M16.5 9.4 7.55 4.24M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16zM3.27 6.96 12 12.01l8.73-5.05M12 22.08V12" />,
  bill: <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8" />,
  pay: (
    <>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M12 9v6M9 12l3 3 3-3" />
    </>
  ),
  gift: (
    <>
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </>
  ),
  layers: <path d="m12 2 10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5" />,
  truck: (
    <>
      <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62L18.3 9.38a1 1 0 0 0-.78-.38H14" />
      <circle cx="17" cy="18" r="2" />
      <circle cx="7" cy="18" r="2" />
    </>
  ),
  sliders: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  history: <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  chart: <path d="M3 3v18h18M18 17V9M13 17V5M8 17v-3" />,
  store: <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4M2 7h20" />,
  tag: (
    <>
      <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
      <circle cx="7.5" cy="7.5" r=".5" />
    </>
  ),
  factory: <path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM17 18h1M12 18h1M7 18h1" />,
  warehouse: (
    <>
      <path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35ZM6 18h12M6 14h12" />
      <rect x="6" y="10" width="12" height="12" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      <circle cx="9" cy="7" r="4" />
    </>
  ),
  pin: (
    <>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  plus: <path d="M12 5v14M5 12h14" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  collapse: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18M16 15l-3-3 3-3" />
    </>
  ),
  expand: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18M14 9l3 3-3 3" />
    </>
  ),
};

function Icon({ name, className = "h-[18px] w-[18px]" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      {P[name]}
    </svg>
  );
}

// ───────────────────────── navigation ─────────────────────────
type NavLink = { href: string; label: string; icon: string; hint?: string };
const NAV: { group: string; links: NavLink[] }[] = [
  {
    group: "",
    links: [
      { href: "/", label: "Dashboard", icon: "dashboard" },
      { href: "/notifications", label: "Notifications", icon: "bell", hint: "activity log history who did" },
    ],
  },
  {
    group: "Selling",
    links: [
      { href: "/docs/sales_order", label: "Sales Orders", icon: "order" },
      { href: "/docs/sales_invoice", label: "Sales Invoices", icon: "invoice" },
      { href: "/deliveries", label: "Deliveries", icon: "truck", hint: "delivery men live track route assign" },
      { href: "/docs/sales_return", label: "Sales Returns", icon: "return" },
      { href: "/docs/receipt", label: "Receipts", icon: "cash", hint: "payments from shops" },
    ],
  },
  {
    group: "Buying",
    links: [
      { href: "/docs/purchase_order", label: "Purchase Orders", icon: "cart" },
      { href: "/docs/grn", label: "Goods Receipts", icon: "package", hint: "grn receive" },
      { href: "/docs/purchase_bill", label: "Purchase Bills", icon: "bill" },
      { href: "/docs/supplier_payment", label: "Supplier Payments", icon: "pay" },
      { href: "/reports/free-goods", label: "Free Goods", icon: "gift", hint: "schemes" },
    ],
  },
  {
    group: "Stock",
    links: [
      { href: "/reports/stock", label: "Stock Balance", icon: "layers", hint: "inventory" },
      { href: "/docs/stock_transfer", label: "Van Loading", icon: "truck", hint: "transfers" },
      { href: "/docs/stock_adjustment", label: "Adjustments", icon: "sliders" },
      { href: "/reports/ledger", label: "Stock Ledger", icon: "history", hint: "movements" },
    ],
  },
  {
    group: "Reports",
    links: [
      { href: "/reports/aging", label: "Receivables", icon: "clock", hint: "aging overdue" },
      { href: "/reports/sales", label: "Sales Report", icon: "chart", hint: "salesperson" },
    ],
  },
  {
    group: "Setup",
    links: [
      { href: "/masters/customers", label: "Customers", icon: "store", hint: "shops" },
      { href: "/masters/items", label: "Items", icon: "tag", hint: "products" },
      { href: "/masters/suppliers", label: "Suppliers", icon: "factory" },
      { href: "/masters/warehouses", label: "Warehouses & Vans", icon: "warehouse" },
      { href: "/masters/salespersons", label: "Salespeople", icon: "users" },
      { href: "/masters/territories", label: "Areas", icon: "pin", hint: "territories" },
      { href: "/team", label: "Team & logins", icon: "users", hint: "users staff invite password" },
    ],
  },
];

const NEW_MENU: NavLink[] = [
  { href: "/docs/sales_invoice/new", label: "Sales invoice", icon: "invoice" },
  { href: "/docs/sales_order/new", label: "Sales order", icon: "order" },
  { href: "/docs/receipt/new", label: "Receive payment", icon: "cash" },
  { href: "/docs/purchase_order/new", label: "Purchase order", icon: "cart" },
  { href: "/docs/grn/new", label: "Receive goods (GRN)", icon: "package" },
  { href: "/docs/supplier_payment/new", label: "Pay supplier", icon: "pay" },
  { href: "/docs/stock_transfer/new", label: "Load van", icon: "truck" },
  { href: "/docs/stock_adjustment/new", label: "Adjust stock", icon: "sliders" },
];

const KEY_RAIL = "dms.sidebar.rail";
const KEY_CLOSED = "dms.sidebar.closedGroups";
const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode: just don't remember */
    }
  },
};

// ───────────────────────── sidebar ─────────────────────────
export function Sidebar() {
  const path = usePathname();
  const router = useRouter();
  const [rail, setRail] = useState(false); // desktop: icons only
  const [drawer, setDrawer] = useState(false); // phone: menu open
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLDivElement>(null);

  const isActive = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

  // Remember rail + folded groups (read after mount so server and client HTML match).
  useEffect(() => {
    const r = store.get(KEY_RAIL) === "1";
    const c = new Set<string>(JSON.parse(store.get(KEY_CLOSED) ?? "[]"));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from storage
    setRail(r);
    setClosed(c);
  }, []);

  // Close the phone menu and the New menu after navigating.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset UI on route change
    setDrawer(false);
    setNewOpen(false);
  }, [path]);

  // Ctrl+K or "/" jumps to the page finder; Esc closes menus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setRail(false);
        setDrawer(true);
        setTimeout(() => search.current?.focus(), 0);
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        setRail(false);
        setTimeout(() => search.current?.focus(), 0);
      } else if (e.key === "Escape") {
        setNewOpen(false);
        setDrawer(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Click outside closes the New menu.
  useEffect(() => {
    if (!newOpen) return;
    const onDown = (e: MouseEvent) => !newRef.current?.contains(e.target as Node) && setNewOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [newOpen]);

  const toggleRail = () => {
    setRail((r) => {
      store.set(KEY_RAIL, r ? "0" : "1");
      return !r;
    });
  };
  const toggleGroup = (g: string) => {
    setClosed((c) => {
      const n = new Set(c);
      if (n.has(g)) n.delete(g);
      else n.add(g);
      store.set(KEY_CLOSED, JSON.stringify([...n]));
      return n;
    });
  };

  const needle = q.trim().toLowerCase();
  const groups = NAV.map((g) => ({
    ...g,
    links: needle ? g.links.filter((l) => `${l.label} ${l.hint ?? ""} ${g.group}`.toLowerCase().includes(needle)) : g.links,
  })).filter((g) => g.links.length);
  const hits = groups.flatMap((g) => g.links);

  /** The sidebar body, shared by the desktop panel and the phone drawer. */
  const body = (compact: boolean) => (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className={`flex items-center gap-2.5 px-3 pb-3 pt-4 ${compact ? "justify-center px-0" : ""}`}>
        <Link href="/" className="flex items-center gap-2.5" title="Dashboard">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500 text-sm font-bold text-white shadow-sm">D</span>
          {!compact && (
            <span className="leading-tight">
              <span className="block text-sm font-semibold text-white">DMS</span>
              <span className="block text-[11px] text-slate-400">Distribution</span>
            </span>
          )}
        </Link>
      </div>

      {/* New + find */}
      <div className={`space-y-2 pb-3 ${compact ? "px-2" : "px-3"}`}>
        <div ref={newRef} className="relative">
          <button
            type="button"
            onClick={() => setNewOpen((o) => !o)}
            aria-expanded={newOpen}
            title="Create new"
            className={`flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-sky-500 ${compact ? "px-0" : "px-3"}`}
          >
            <Icon name="plus" className="h-4 w-4" />
            {!compact && (
              <>
                <span className="flex-1 text-left">New</span>
                <Icon name="chevron" className={`h-4 w-4 transition ${newOpen ? "rotate-180" : ""}`} />
              </>
            )}
          </button>
          {newOpen && (
            <div className={`absolute z-50 mt-1 w-56 overflow-hidden rounded-lg border border-slate-700 bg-slate-800 py-1 shadow-xl ${compact ? "left-full top-0 ml-2 mt-0" : "left-0"}`}>
              {NEW_MENU.map((n) => (
                <Link key={n.href} href={n.href} className="flex items-center gap-2.5 px-3 py-2 text-sm text-slate-200 hover:bg-slate-700 hover:text-white">
                  <Icon name={n.icon} className="h-4 w-4 text-slate-400" />
                  {n.label}
                </Link>
              ))}
            </div>
          )}
        </div>

        {!compact && (
          <label className="relative block">
            <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              ref={search}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && hits[0]) {
                  router.push(hits[0].href);
                  setQ("");
                  search.current?.blur();
                }
                if (e.key === "Escape") setQ("");
              }}
              placeholder="Find a page…"
              aria-label="Find a page"
              className="w-full rounded-lg border border-slate-700 bg-slate-800/70 py-1.5 pl-8 pr-12 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
            <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-slate-600 px-1 text-[10px] text-slate-400">Ctrl K</kbd>
          </label>
        )}
      </div>

      {/* Links */}
      <nav className={`sidebar-scroll flex-1 overflow-y-auto pb-4 ${compact ? "px-2" : "px-3"}`} aria-label="Main">
        {groups.length === 0 && <p className="px-2 py-4 text-sm text-slate-500">No page matches “{q}”.</p>}
        {groups.map((g) => {
          const hasActive = g.links.some((l) => isActive(l.href));
          const open = compact || !!needle || !g.group || hasActive || !closed.has(g.group);
          return (
            <div key={g.group || "home"} className={g.group ? "mt-3" : ""}>
              {g.group &&
                (compact ? (
                  <div className="mx-2 mb-2 border-t border-slate-800" />
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleGroup(g.group)}
                    aria-expanded={open}
                    className="group flex w-full items-center justify-between rounded px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 hover:text-slate-300"
                  >
                    {g.group}
                    {!needle && !hasActive && <Icon name="chevron" className={`h-3.5 w-3.5 opacity-0 transition group-hover:opacity-100 ${open ? "" : "-rotate-90 opacity-100"}`} />}
                  </button>
                ))}
              {open && (
                <ul className="space-y-0.5">
                  {g.links.map((l) => {
                    const on = isActive(l.href);
                    return (
                      <li key={l.href}>
                        <Link
                          href={l.href}
                          onClick={() => setQ("")}
                          title={compact ? l.label : undefined}
                          aria-current={on ? "page" : undefined}
                          className={`relative flex items-center gap-2.5 rounded-lg py-1.5 text-sm transition ${compact ? "justify-center px-0 py-2" : "px-2"} ${
                            on ? "bg-sky-500/15 font-medium text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"
                          }`}
                        >
                          {on && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-sky-400" aria-hidden />}
                          <Icon name={l.icon} className={`h-[18px] w-[18px] ${on ? "text-sky-300" : "text-slate-400"}`} />
                          {!compact && <span className="truncate">{l.label}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      {/* Footer: collapse (desktop only) */}
      <div className={`hidden border-t border-slate-800 py-2 md:block ${compact ? "px-2" : "px-3"}`}>
        <button
          type="button"
          onClick={toggleRail}
          title={compact ? "Expand sidebar" : "Collapse sidebar"}
          className={`flex w-full items-center gap-2.5 rounded-lg py-1.5 text-sm text-slate-400 hover:bg-slate-800 hover:text-white ${compact ? "justify-center" : "px-2"}`}
        >
          <Icon name={compact ? "expand" : "collapse"} />
          {!compact && "Collapse"}
        </button>
      </div>

      {/* Phone only: the desktop top bar has the account menu */}
      <div className="space-y-0.5 border-t border-slate-800 px-3 py-2 md:hidden">
        <Link href="/account" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-slate-300 hover:bg-slate-800 hover:text-white">
          <Icon name="users" className="h-[18px] w-[18px] text-slate-400" />
          Account &amp; password
        </Link>
        <button type="button" onClick={signOut} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-red-300 hover:bg-slate-800 hover:text-red-200">
          <Icon name="x" className="h-[18px] w-[18px]" />
          Sign out
        </button>
      </div>
    </div>
  );

  const current = NAV.flatMap((g) => g.links).find((l) => isActive(l.href));

  return (
    <>
      {/* Phone: top bar */}
      <header className="no-print sticky top-0 z-40 flex items-center gap-3 border-b border-slate-800 bg-slate-900 px-4 py-2.5 text-white md:hidden">
        <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu" className="rounded-md p-1 text-slate-300 hover:bg-slate-800 hover:text-white">
          <Icon name="menu" className="h-5 w-5" />
        </button>
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-sky-500 text-xs font-bold">D</span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{current?.label ?? "DMS"}</span>
        <NotificationBell dark />
      </header>

      {/* Phone: drawer */}
      {drawer && (
        <div className="no-print fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-950/60" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-slate-900 text-slate-300 shadow-2xl">
            <button type="button" onClick={() => setDrawer(false)} aria-label="Close menu" className="absolute right-2 top-3 rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
              <Icon name="x" className="h-5 w-5" />
            </button>
            {body(false)}
          </aside>
        </div>
      )}

      {/* Desktop: panel */}
      <aside className={`no-print sticky top-0 hidden h-screen shrink-0 border-r border-slate-800 bg-slate-900 text-slate-300 transition-[width] duration-200 md:block ${rail ? "w-16" : "w-60"}`}>
        {body(rail)}
      </aside>
    </>
  );
}
