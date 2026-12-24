"use client";

import {
  BanknoteIcon,
  BellIcon,
  ChartColumnIcon,
  ChevronDownIcon,
  ClipboardListIcon,
  ClockIcon,
  FactoryIcon,
  HandCoinsIcon,
  SparklesIcon,
  FileTextIcon,
  GiftIcon,
  HistoryIcon,
  KeyRoundIcon,
  LayersIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  MapPinIcon,
  MenuIcon,
  PackageIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  SearchIcon,
  ShoppingCartIcon,
  SlidersHorizontalIcon,
  StoreIcon,
  TagIcon,
  TruckIcon,
  Undo2Icon,
  LandmarkIcon,
  Columns3Icon,
  CreditCardIcon,
  UsersIcon,
  WalletIcon,
  WarehouseIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { LinkPending } from "./LinkPending";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { NotificationBell } from "./NotificationBell";
import { signOut } from "./UserMenu";
import { BayyanMark } from "@/components/BayyanLogo";

// ───────────────────────── navigation ─────────────────────────
type NavLink = { href: string; label: string; icon: LucideIcon; hint?: string };
const NAV: { group: string; links: NavLink[] }[] = [
  {
    group: "",
    links: [
      { href: "/", label: "Dashboard", icon: LayoutDashboardIcon },
      { href: "/notifications", label: "Notifications", icon: BellIcon, hint: "activity log history who did" },
    ],
  },
  {
    group: "Selling",
    links: [
      { href: "/docs/sales_order", label: "Sales Orders", icon: ClipboardListIcon },
      { href: "/deliveries", label: "Deliveries", icon: TruckIcon, hint: "delivery men live track route assign" },
      { href: "/deliveries/cash", label: "Cash check", icon: HandCoinsIcon, hint: "delivery men cash collected handed in pending automation" },
      { href: "/docs/sales_return", label: "Sales Returns", icon: Undo2Icon },
      { href: "/docs/receipt", label: "Receipts", icon: BanknoteIcon, hint: "payments from shops" },
    ],
  },
  {
    group: "Buying",
    links: [
      { href: "/reorder", label: "Smart reorder", icon: SparklesIcon, hint: "automation suggest purchase order low stock buy" },
      { href: "/docs/purchase_order", label: "Purchase Orders", icon: ShoppingCartIcon },
      { href: "/docs/grn", label: "Goods Receipts", icon: PackageIcon, hint: "grn receive" },
      { href: "/docs/purchase_bill", label: "Purchase Bills", icon: FileTextIcon },
      { href: "/docs/supplier_payment", label: "Supplier Payments", icon: WalletIcon },
      { href: "/reports/free-goods", label: "Free Goods", icon: GiftIcon, hint: "schemes" },
    ],
  },
  {
    group: "Stock",
    links: [
      { href: "/reports/stock", label: "Stock Balance", icon: LayersIcon, hint: "inventory" },
      { href: "/docs/stock_transfer", label: "Stock Transfers", icon: TruckIcon, hint: "move stock between warehouses" },
      { href: "/docs/stock_adjustment", label: "Adjustments", icon: SlidersHorizontalIcon },
      { href: "/reports/ledger", label: "Stock Ledger", icon: HistoryIcon, hint: "movements" },
    ],
  },
  {
    group: "Reports",
    links: [
      { href: "/reports/aging", label: "Receivables", icon: ClockIcon, hint: "aging overdue" },
      { href: "/reports/sales", label: "Sales Report", icon: ChartColumnIcon, hint: "salesperson" },
      { href: "/reports/taxes", label: "Taxes & Charges", icon: LandmarkIcon, hint: "sales tax awh further tax commission discount freight" },
    ],
  },
  {
    group: "Setup",
    links: [
      { href: "/masters/customers", label: "Customers", icon: StoreIcon, hint: "shops" },
      { href: "/masters/items", label: "Items", icon: TagIcon, hint: "products" },
      { href: "/masters/suppliers", label: "Suppliers", icon: FactoryIcon },
      { href: "/masters/warehouses", label: "Warehouses", icon: WarehouseIcon },
      { href: "/masters/territories", label: "Areas", icon: MapPinIcon, hint: "territories" },
      { href: "/team", label: "Team", icon: UsersIcon, hint: "employees salespeople riders staff users logins invite password" },
      { href: "/billing", label: "Subscription", icon: CreditCardIcon, hint: "billing plan pricing trial pay easypaisa jazzcash bank" },
      { href: "/settings/columns", label: "Document columns", icon: Columns3Icon, hint: "custom fields invoice layout print columns tax discount formula" },
    ],
  },
];

const NEW_MENU: NavLink[] = [
  { href: "/docs/sales_order/new", label: "Sales order", icon: ClipboardListIcon },
  { href: "/docs/receipt/new", label: "Receive payment", icon: BanknoteIcon },
  { href: "/docs/purchase_order/new", label: "Purchase order", icon: ShoppingCartIcon },
  { href: "/docs/grn/new", label: "Receive goods (GRN)", icon: PackageIcon },
  { href: "/docs/supplier_payment/new", label: "Pay supplier", icon: WalletIcon },
  { href: "/docs/stock_transfer/new", label: "Stock transfer", icon: TruckIcon },
  { href: "/docs/stock_adjustment/new", label: "Adjust stock", icon: SlidersHorizontalIcon },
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

const isPhone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;

/** Brand mark shared by the sidebar, phone top bar and drawer. */
function BrandMark({ size = 32 }: { size?: number }) {
  return <BayyanMark size={size} className="shrink-0 drop-shadow-sm" />;
}

/** Wraps a rail (icons-only) control in a right-side tooltip; passes through untouched when expanded. */
function RailTip({ show, label, children }: { show: boolean; label: string; children: React.ReactElement }) {
  if (!show) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

const rowBase = "relative flex items-center gap-2.5 rounded-lg text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sky-400/60";

// ───────────────────────── sidebar ─────────────────────────
export function Sidebar() {
  const path = usePathname();
  const router = useRouter();
  const [rail, setRail] = useState(false); // desktop: icons only
  const [drawer, setDrawer] = useState(false); // phone: menu open
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const deskSearch = useRef<HTMLInputElement>(null);
  const drawerSearch = useRef<HTMLInputElement>(null);
  const focusSearchOnOpen = useRef(false);

  const matches = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  // Only the most specific link lights up (/deliveries/cash, not also /deliveries).
  const best = NAV.flatMap((g) => g.links)
    .map((l) => l.href)
    .filter(matches)
    .sort((a, b) => b.length - a.length)[0];
  const isActive = (href: string) => href === best;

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

  // Ctrl+K or "/" jumps to the page finder (Esc is handled by the menu / drawer themselves).
  useEffect(() => {
    const focusFinder = () => {
      if (isPhone()) {
        focusSearchOnOpen.current = true;
        setDrawer(true);
        setTimeout(() => drawerSearch.current?.focus(), 0);
      } else {
        setRail(false);
        setTimeout(() => deskSearch.current?.focus(), 0);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        focusFinder();
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        focusFinder();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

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
  const body = (compact: boolean, searchRef: React.RefObject<HTMLInputElement | null>) => (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className={cn("flex h-16 shrink-0 items-center gap-2.5 px-4", compact && "justify-center px-0")}>
        <Link href="/" className="flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60" title="Dashboard">
          <BrandMark />
          {!compact && (
            <span className="leading-tight">
              <span className="block text-sm font-semibold tracking-tight text-white">Bayyan</span>
              <span className="block text-[11px] text-slate-400">Distribution</span>
            </span>
          )}
        </Link>
      </div>

      {/* New + find */}
      <div className={cn("space-y-2 pb-3", compact ? "px-2" : "px-3")}>
        <DropdownMenu open={newOpen} onOpenChange={setNewOpen}>
          <RailTip show={compact} label="Create new">
            <DropdownMenuTrigger
              aria-label="Create new"
              className={cn(
                "group flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-sky-600 text-sm font-medium text-white shadow-sm shadow-sky-950/40 outline-none transition-colors hover:bg-sky-500 focus-visible:ring-2 focus-visible:ring-sky-300/70 data-[state=open]:bg-sky-500",
                compact ? "px-0" : "px-3",
              )}
            >
              <PlusIcon className="size-4" />
              {!compact && (
                <>
                  <span className="flex-1 text-left">New</span>
                  <ChevronDownIcon className="size-4 transition-transform duration-200 group-data-[state=open]:rotate-180" />
                </>
              )}
            </DropdownMenuTrigger>
          </RailTip>
          <DropdownMenuContent
            side={compact ? "right" : "bottom"}
            align="start"
            sideOffset={compact ? 10 : 6}
            className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-56 border-slate-700 bg-slate-800 text-slate-200 shadow-xl"
          >
            <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Create</DropdownMenuLabel>
            {NEW_MENU.map((n) => (
              <DropdownMenuItem key={n.href} asChild className="text-slate-200 focus:bg-slate-700 focus:text-white">
                <Link href={n.href}>
                  <n.icon className="text-slate-400" />
                  {n.label}
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {!compact && (
          <label className="relative block">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden />
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && hits[0]) {
                  router.push(hits[0].href);
                  setQ("");
                  searchRef.current?.blur();
                }
                if (e.key === "Escape") setQ("");
              }}
              placeholder="Find a page…"
              aria-label="Find a page"
              className="h-9 w-full rounded-lg border border-slate-700/80 bg-slate-800/60 pl-8 pr-14 text-sm text-slate-100 transition-colors placeholder:text-slate-500 hover:border-slate-600 focus:border-sky-500 focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />
            <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-slate-600 bg-slate-900/60 px-1.5 py-px font-sans text-[10px] text-slate-400 md:block">
              Ctrl K
            </kbd>
          </label>
        )}
      </div>

      {/* Links */}
      <nav className={cn("sidebar-scroll flex-1 overflow-y-auto pb-4", compact ? "px-2" : "px-3")} aria-label="Main">
        {groups.length === 0 && <p className="px-2 py-4 text-sm text-slate-500">No page matches “{q}”.</p>}
        {groups.map((g) => {
          const hasActive = g.links.some((l) => isActive(l.href));
          const open = compact || !!needle || !g.group || hasActive || !closed.has(g.group);
          return (
            <div key={g.group || "home"} className={g.group ? "mt-4" : ""}>
              {g.group &&
                (compact ? (
                  <div className="mx-2 mb-2 border-t border-slate-800" />
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleGroup(g.group)}
                    aria-expanded={open}
                    disabled={!!needle || hasActive}
                    className="group flex w-full items-center justify-between rounded-md px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 outline-none transition-colors hover:text-slate-300 focus-visible:text-slate-300 disabled:cursor-default disabled:hover:text-slate-500"
                  >
                    {g.group}
                    {!needle && !hasActive && (
                      <ChevronDownIcon
                        className={cn(
                          "size-3.5 transition-[transform,opacity] duration-200",
                          open ? "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" : "-rotate-90 opacity-100",
                        )}
                        aria-hidden
                      />
                    )}
                  </button>
                ))}
              {/* Animated fold: grid rows 0fr ↔ 1fr */}
              <div className={cn("grid transition-[grid-template-rows,opacity] duration-200 ease-out", open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")} inert={!open}>
                <ul className="space-y-0.5 overflow-hidden">
                  {g.links.map((l) => {
                    const on = isActive(l.href);
                    return (
                      <li key={l.href}>
                        <RailTip show={compact} label={l.label}>
                          <Link
                            href={l.href}
                            onClick={() => setQ("")}
                            aria-label={compact ? l.label : undefined}
                            aria-current={on ? "page" : undefined}
                            className={cn(
                              rowBase,
                              compact ? "h-10 justify-center px-0" : "h-9 px-2.5",
                              on ? "bg-sky-500/15 font-medium text-white ring-1 ring-inset ring-sky-400/20" : "text-slate-300 hover:bg-slate-800/80 hover:text-white",
                            )}
                          >
                            {on && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-sky-400 shadow-[0_0_8px] shadow-sky-400/60" aria-hidden />}
                            <l.icon className={cn("size-[18px] shrink-0 transition-colors", on ? "text-sky-300" : "text-slate-400")} aria-hidden />
                            {!compact && <span className="truncate">{l.label}</span>}
                            <LinkPending className={compact ? "absolute top-1 right-1 size-2.5" : "ml-auto text-sky-300"} />
                          </Link>
                        </RailTip>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer: collapse (desktop only) */}
      <div className={cn("hidden border-t border-slate-800 py-2 md:block", compact ? "px-2" : "px-3")}>
        <RailTip show={compact} label="Expand sidebar">
          <button
            type="button"
            onClick={toggleRail}
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(rowBase, "h-9 w-full text-slate-400 hover:bg-slate-800/80 hover:text-white", compact ? "justify-center" : "px-2.5")}
          >
            {compact ? <PanelLeftOpenIcon className="size-[18px]" /> : <PanelLeftCloseIcon className="size-[18px]" />}
            {!compact && "Collapse"}
          </button>
        </RailTip>
      </div>

      {/* Phone only: the desktop top bar has the account menu */}
      <div className="space-y-0.5 border-t border-slate-800 px-3 py-2 md:hidden">
        <Link href="/account" className={cn(rowBase, "h-9 px-2.5 text-slate-300 hover:bg-slate-800/80 hover:text-white")}>
          <KeyRoundIcon className="size-[18px] text-slate-400" />
          Account &amp; password
        </Link>
        <button type="button" onClick={signOut} className={cn(rowBase, "h-9 w-full px-2.5 text-red-300 hover:bg-red-500/10 hover:text-red-200")}>
          <LogOutIcon className="size-[18px]" />
          Sign out
        </button>
      </div>
    </div>
  );

  const current = NAV.flatMap((g) => g.links).find((l) => isActive(l.href));

  return (
    <>
      {/* Phone: top bar */}
      <header className="no-print sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-slate-800 bg-slate-900/95 px-3 text-white backdrop-blur md:hidden">
        <button
          type="button"
          onClick={() => setDrawer(true)}
          aria-label="Open menu"
          aria-expanded={drawer}
          className="flex size-9 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800 hover:text-white active:bg-slate-700"
        >
          <MenuIcon className="size-5" />
        </button>
        <BrandMark size={28} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{current?.label ?? "Bayyan"}</span>
        <NotificationBell dark />
      </header>

      {/* Phone: drawer (slides in from the left) */}
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="no-print w-72 max-w-[85vw] gap-0 border-slate-800 bg-slate-900 p-0 text-slate-300 sm:max-w-72 md:hidden"
          onOpenAutoFocus={(e) => {
            if (focusSearchOnOpen.current) {
              e.preventDefault();
              focusSearchOnOpen.current = false;
              drawerSearch.current?.focus();
            }
          }}
        >
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Pages and actions</SheetDescription>
          <button
            type="button"
            onClick={() => setDrawer(false)}
            aria-label="Close menu"
            className="absolute right-3 top-3.5 z-10 flex size-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <XIcon className="size-5" />
          </button>
          {body(false, drawerSearch)}
        </SheetContent>
      </Sheet>

      {/* Desktop: panel */}
      <aside
        className={cn(
          "no-print sticky top-0 hidden h-screen shrink-0 border-r border-slate-800 bg-slate-900 text-slate-300 transition-[width] duration-200 ease-out md:block",
          rail ? "w-16" : "w-60",
        )}
      >
        {body(rail, deskSearch)}
      </aside>
    </>
  );
}
