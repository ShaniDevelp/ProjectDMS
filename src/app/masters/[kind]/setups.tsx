import Link from "next/link";
import { Badge } from "@/components/ui";
import { fmtMoney, fmtQty, type MasterKind } from "@/lib/docs-meta";
import { fmtDate, n, plural, s, type Row, type SetupConfig } from "./SetupView";

type Opt = { id: number; name: string };
const byName = (a: Row, b: Row) => s(a.name).localeCompare(s(b.name));
const desc = (k: string) => (a: Row, b: Row) =>
  n(b[k]) - n(a[k]) || byName(a, b);
const newest = (a: Row, b: Row) => n(b.id) - n(a.id);
const sum = (rows: Row[], k: string) => rows.reduce((t, r) => t + n(r[k]), 0);
const dim = (x: React.ReactNode) => (
  <span className="text-muted-foreground/50">{x}</span>
);
const date = (v: unknown, none = "Never") =>
  v ? <span className="whitespace-nowrap">{fmtDate(s(v))}</span> : dim(none);

// ───── Items ─────
const margin = (r: Row) => {
  const buy = n(r.buy_rate);
  const sell = n(r.sell_rate);
  return buy > 0 && sell > 0 ? ((sell - buy) / buy) * 100 : null;
};
const isOut = (r: Row) => Boolean(r.active) && n(r.stock) <= 0;
const isLow = (r: Row) =>
  Boolean(r.active) &&
  n(r.reorder_level) > 0 &&
  n(r.stock) > 0 &&
  n(r.stock) <= n(r.reorder_level);
const lowMargin = (r: Row) => {
  const m = margin(r);
  return m !== null && m < 3;
};

const items: SetupConfig = {
  kind: "items",
  title: "Items",
  subtitle: "Products you buy and sell: prices, margin and stock at a glance.",
  singular: "item",
  searchPlaceholder: "Item, generic name or supplier…",
  search: (r) => [r.name, r.generic_name, r.code, r.supplier_name],
  group: {
    of: (r) =>
      s(r.supplier_name).trim() &&
      s(r.supplier_name).trim().toLowerCase() !== "other"
        ? s(r.supplier_name).trim()
        : "Other",
    last: "Other",
    meta: (rows) => {
      const out = rows.filter(isOut).length;
      const low = rows.filter(isLow).length;
      return (
        <>
          {out > 0 && <Badge label={`${out} out`} tone="red" />}
          {low > 0 && <Badge label={`${low} low`} tone="amber" />}
          <span className="text-xs text-muted-foreground tabular-nums">
            {fmtMoney(sum(rows, "stock_value"))}
          </span>
        </>
      );
    },
  },
  shows: {
    active: { label: "Active", match: (r) => Boolean(r.active) },
    low: { label: "Low stock", match: isLow },
    out: { label: "Out of stock", match: isOut },
    lowmargin: { label: "Low margin (< 3%)", match: lowMargin },
    noprice: {
      label: "Price missing",
      match: (r) => !n(r.buy_rate) || !n(r.sell_rate),
    },
    batch: { label: "Batch tracked", match: (r) => Boolean(r.has_batch) },
    inactive: { label: "Inactive", match: (r) => !r.active },
  },
  sorts: {
    name: { label: "Name (A–Z)", cmp: byName },
    generic: {
      label: "Generic name",
      cmp: (a, b) =>
        s(a.generic_name).localeCompare(s(b.generic_name)) || byName(a, b),
    },
    selling: { label: "Best selling (30 days)", cmp: desc("sold_30d") },
    value: { label: "Stock value (highest)", cmp: desc("stock_value") },
    stockLow: {
      label: "Stock (lowest first)",
      cmp: (a, b) => n(a.stock) - n(b.stock) || byName(a, b),
    },
    margin: {
      label: "Margin (highest)",
      cmp: (a, b) => (margin(b) ?? -1e9) - (margin(a) ?? -1e9),
    },
    new: { label: "Newest added", cmp: newest },
  },
  cards: (rows) => {
    const active = rows.filter((r) => r.active);
    const low = rows.filter(isLow).length;
    const out = rows.filter(isOut).length;
    const lm = rows.filter(lowMargin).length;
    return [
      {
        label: "Items",
        value: active.length.toLocaleString("en-PK"),
        hint: `${rows.length - active.length} inactive`,
        show: "",
      },
      { label: "Stock value", value: fmtMoney(sum(rows, "stock_value")) },
      {
        label: "Low stock",
        value: low,
        tone: low ? "amber" : "green",
        show: "low",
      },
      {
        label: "Out of stock",
        value: out,
        tone: out ? "red" : "green",
        show: "out",
      },
      {
        label: "Low margin",
        value: lm,
        tone: lm ? "amber" : undefined,
        show: "lowmargin",
      },
    ];
  },
  columns: [
    {
      h: "Item",
      cell: (r) => (
        <div className="min-w-44 font-medium text-foreground">{s(r.name)}</div>
      ),
    },
    {
      h: "Generic name",
      cell: (r) => (
        <div className="min-w-32">{s(r.generic_name) || dim("—")}</div>
      ),
    },
    {
      h: "Pack",
      cell: (r) => (
        <span className="whitespace-nowrap">
          {n(r.pcs_per_carton) > 1 ? `${n(r.pcs_per_carton)} pcs/ctn` : "Piece"}
        </span>
      ),
    },
    {
      h: "Sell rate",
      num: true,
      cell: (r) => (n(r.sell_rate) ? fmtMoney(n(r.sell_rate)) : dim("—")),
    },
    {
      h: "Buy rate",
      num: true,
      cell: (r) => (n(r.buy_rate) ? fmtMoney(n(r.buy_rate)) : dim("—")),
    },
    {
      h: "Margin",
      num: true,
      cell: (r) => {
        const m = margin(r);
        if (m === null) return dim("—");
        return (
          <span
            className={`font-medium ${m < 0 ? "text-red-700" : m < 3 ? "text-amber-700" : "text-emerald-700"}`}
          >
            {m.toFixed(1)}%
          </span>
        );
      },
    },
    {
      h: "In stock",
      num: true,
      cell: (r) => (
        <span
          className={`font-medium ${isOut(r) ? "text-red-700" : isLow(r) ? "text-amber-700" : ""}`}
        >
          {n(r.stock) ? fmtQty(n(r.stock), n(r.pcs_per_carton)) : "0"}
        </span>
      ),
    },
    {
      h: "Stock value",
      num: true,
      cell: (r) => (n(r.stock_value) ? fmtMoney(n(r.stock_value)) : dim("—")),
    },
    {
      h: "Sold (30 days)",
      num: true,
      cell: (r) =>
        n(r.sold_30d) ? fmtQty(n(r.sold_30d), n(r.pcs_per_carton)) : dim("—"),
    },
    { h: "Last sale", cell: (r) => date(r.last_sale) },
  ],
  actions: (r) => [
    {
      label: "Stock",
      href: `/reports/stock?q=${encodeURIComponent(s(r.code))}`,
    },
    { label: "History", href: `/reports/ledger?item=${n(r.id)}` },
  ],
  muted: (r) => !r.active,
};

// ───── Suppliers ─────
const suppliers: SetupConfig = {
  kind: "suppliers",
  title: "Suppliers",
  subtitle:
    "Companies you buy from: what you owe, open orders and last purchase.",
  singular: "supplier",
  searchPlaceholder: "Name, phone or address…",
  search: (r) => [r.name, r.phone, r.address],
  shows: {
    owe: { label: "We owe them", match: (r) => n(r.balance) > 0 },
    open: { label: "Have open orders", match: (r) => n(r.open_orders) > 0 },
    settled: { label: "Fully paid", match: (r) => n(r.balance) <= 0 },
    month: { label: "Bought this month", match: (r) => n(r.bought_month) > 0 },
  },
  sorts: {
    name: { label: "Name (A–Z)", cmp: byName },
    owe: { label: "We owe (highest)", cmp: desc("balance") },
    month: { label: "Bought this month (highest)", cmp: desc("bought_month") },
    recent: {
      label: "Last purchase (newest)",
      cmp: (a, b) => s(b.last_purchase).localeCompare(s(a.last_purchase)),
    },
    new: { label: "Newest added", cmp: newest },
  },
  cards: (rows) => {
    const owe = rows.filter((r) => n(r.balance) > 0);
    const open = sum(rows, "open_orders");
    return [
      {
        label: "Suppliers",
        value: rows.length.toLocaleString("en-PK"),
        show: "",
      },
      {
        label: "We owe",
        value: fmtMoney(sum(owe, "balance")),
        hint: plural(owe.length, "supplier"),
        tone: owe.length ? "amber" : "green",
        show: "owe",
      },
      { label: "Open orders", value: open, show: "open" },
      {
        label: "Bought this month",
        value: fmtMoney(sum(rows, "bought_month")),
        show: "month",
      },
    ];
  },
  columns: [
    {
      h: "Supplier",
      cell: (r) => (
        <div className="min-w-48">
          <div className="font-medium text-foreground">{s(r.name)}</div>
          <div className="text-xs text-muted-foreground">
            {s(r.phone) || "No phone"}
          </div>
          {Boolean(r.address) && (
            <div
              className="max-w-64 truncate text-xs text-muted-foreground/80"
              title={s(r.address)}
            >
              {s(r.address)}
            </div>
          )}
        </div>
      ),
    },
    {
      h: "Open orders",
      num: true,
      cell: (r) =>
        n(r.open_orders) ? (
          <Link
            className="font-medium text-sky-700 hover:underline"
            href={`/docs/purchase_order?q=${encodeURIComponent(s(r.name))}`}
          >
            {n(r.open_orders)}
          </Link>
        ) : (
          dim("—")
        ),
    },
    {
      h: "Bought this month",
      num: true,
      cell: (r) => (n(r.bought_month) ? fmtMoney(n(r.bought_month)) : dim("—")),
    },
    { h: "Last purchase", cell: (r) => date(r.last_purchase) },
    {
      h: "We owe",
      num: true,
      cell: (r) => {
        const b = n(r.balance);
        return b > 0 ? (
          <span className="font-medium text-amber-700">{fmtMoney(b)}</span>
        ) : b < 0 ? (
          <>
            <div>{fmtMoney(-b)}</div>
            <div className="text-xs text-emerald-700">advance paid</div>
          </>
        ) : (
          dim("Paid up")
        );
      },
    },
  ],
  actions: (r) => [
    {
      label: "New order",
      href: `/docs/purchase_order/new?supplier=${n(r.id)}`,
    },
    ...(n(r.balance) > 0
      ? [
          {
            label: "Pay",
            href: `/docs/supplier_payment/new?supplier=${n(r.id)}`,
          },
        ]
      : []),
  ],
};

// ───── Warehouses ─────
const warehouses: SetupConfig = {
  kind: "warehouses",
  title: "Warehouses",
  subtitle: "Places that hold your stock.",
  singular: "warehouse",
  searchPlaceholder: "Warehouse name…",
  search: (r) => [r.name],
  shows: {
    active: { label: "Active", match: (r) => Boolean(r.active) },
    empty: { label: "Empty", match: (r) => n(r.stock_pcs) <= 0 },
    inactive: { label: "Inactive", match: (r) => !r.active },
  },
  sorts: {
    name: { label: "Name (A–Z)", cmp: byName },
    value: { label: "Stock value (highest)", cmp: desc("stock_value") },
  },
  cards: (rows) => {
    const active = rows.filter((r) => r.active);
    return [
      {
        label: "Warehouses",
        value: rows.length,
        hint: `${active.length} active`,
        show: "",
      },
      { label: "Total stock value", value: fmtMoney(sum(rows, "stock_value")) },
      {
        label: "Pieces in stock",
        value: sum(rows, "stock_pcs").toLocaleString("en-PK"),
      },
      {
        label: "Empty",
        value: rows.filter((r) => n(r.stock_pcs) <= 0).length,
        show: "empty",
      },
    ];
  },
  columns: [
    {
      h: "Warehouse",
      cell: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-foreground">{s(r.name)}</span>
          {!r.active && <Badge label="Inactive" tone="gray" />}
        </div>
      ),
    },
    {
      h: "Items in stock",
      num: true,
      cell: (r) => (n(r.item_count) ? n(r.item_count) : dim("Empty")),
    },
    {
      h: "Pieces",
      num: true,
      cell: (r) =>
        n(r.stock_pcs) ? n(r.stock_pcs).toLocaleString("en-PK") : dim("—"),
    },
    {
      h: "Stock value",
      num: true,
      cell: (r) =>
        n(r.stock_value) ? (
          <span className="font-medium">{fmtMoney(n(r.stock_value))}</span>
        ) : (
          dim("—")
        ),
    },
  ],
  actions: (r) => [
    { label: "View stock", href: `/reports/stock?place=${n(r.id)}` },
  ],
  muted: (r) => !r.active,
};

// ───── Employees ─────
const ROLE: Record<
  string,
  { label: string; tone: "blue" | "green" | "amber" }
> = {
  admin: { label: "Administrator", tone: "blue" },
  salesperson: { label: "Salesperson", tone: "green" },
  delivery: { label: "Delivery rider", tone: "amber" },
};
/** Every role of an employee (older rows may only have `role`). */
const rolesOf = (r: Row): string[] =>
  Array.isArray(r.roles) && r.roles.length ? r.roles.map(String) : [s(r.role)];
const isRep = (r: Row) => rolesOf(r).includes("salesperson");

const salespersons: SetupConfig = {
  kind: "salespersons",
  title: "Employees",
  subtitle:
    "Everyone who works for you: administrators, salespeople and delivery riders. Salespeople cover areas and get the shops in them.",
  singular: "employee",
  searchPlaceholder: "Name, phone or area…",
  search: (r) => [r.name, r.phone, r.areas],
  selects: [
    {
      param: "role",
      label: "Role",
      all: "All roles",
      options: Object.entries(ROLE).map(([value, x]) => ({
        value,
        label: x.label,
      })),
      match: (r, v) => rolesOf(r).includes(v),
    },
  ],
  shows: {
    active: { label: "Active", match: (r) => Boolean(r.active) },
    nologin: { label: "No login yet", match: (r) => !r.login_email },
    noareas: {
      label: "Salespeople without areas",
      match: (r) => isRep(r) && !r.areas,
    },
    inactive: { label: "Inactive", match: (r) => !r.active },
  },
  sorts: {
    name: { label: "Name (A–Z)", cmp: byName },
    role: {
      label: "Role, then name",
      cmp: (a, b) => s(a.role).localeCompare(s(b.role)) || byName(a, b),
    },
    sales: { label: "Sales this month (highest)", cmp: desc("sales_month") },
    owed: { label: "Shops owe (highest)", cmp: desc("owed") },
    shops: { label: "Most shops", cmp: desc("customer_count") },
  },
  cards: (rows) => {
    const active = rows.filter((r) => r.active);
    const reps = active.filter(isRep);
    return [
      {
        label: "Employees",
        value: active.length,
        hint: `${reps.length} salespeople · ${active.filter((r) => rolesOf(r).includes("delivery")).length} riders`,
        show: "",
      },
      {
        label: "Sales this month",
        value: fmtMoney(sum(rows, "sales_month")),
        tone: "green",
      },
      {
        label: "Their shops owe",
        value: fmtMoney(sum(rows, "owed")),
        tone: sum(rows, "owed") > 0 ? "amber" : undefined,
      },
      {
        label: "Without a login",
        value: rows.filter((r) => !r.login_email).length,
        tone: rows.some((r) => r.active && !r.login_email)
          ? "amber"
          : undefined,
        show: "nologin",
      },
    ];
  },
  columns: [
    {
      h: "Name",
      cell: (r) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-foreground">{s(r.name)}</span>
            {!r.active && <Badge label="Inactive" tone="gray" />}
          </div>
          <div className="text-xs text-muted-foreground">
            {s(r.phone) || "No phone"}
          </div>
        </div>
      ),
    },
    {
      h: "Role",
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          {rolesOf(r).map((x) => (
            <Badge
              key={x}
              label={ROLE[x]?.label ?? x}
              tone={ROLE[x]?.tone ?? "gray"}
            />
          ))}
        </div>
      ),
    },
    {
      h: "Areas",
      cell: (r) =>
        !isRep(r) ? (
          dim("—")
        ) : r.areas ? (
          <span className="text-sm">{s(r.areas)}</span>
        ) : (
          <span className="text-xs font-medium text-amber-700">
            No areas yet
          </span>
        ),
    },
    {
      h: "Login",
      cell: (r) =>
        r.login_email ? (
          <span className="text-xs text-muted-foreground">
            {s(r.login_email)}
          </span>
        ) : (
          <Link
            className="text-xs font-medium text-sky-700 hover:underline"
            href="/team"
          >
            Give a login
          </Link>
        ),
    },
    {
      h: "Shops",
      num: true,
      cell: (r) =>
        !isRep(r) ? (
          dim("—")
        ) : n(r.customer_count) ? (
          <Link
            className="font-medium text-sky-700 hover:underline"
            href={`/masters/customers?rep=${n(r.id)}`}
          >
            {n(r.customer_count)}
          </Link>
        ) : (
          dim("None")
        ),
    },
    {
      h: "Sales this month",
      num: true,
      cell: (r) =>
        n(r.sales_month) ? (
          <span className="font-medium">{fmtMoney(n(r.sales_month))}</span>
        ) : (
          dim("—")
        ),
    },
    {
      h: "Their shops owe",
      num: true,
      cell: (r) =>
        n(r.owed) > 0 ? (
          <Link
            className="text-amber-700 hover:underline"
            href={`/masters/customers?rep=${n(r.id)}&show=owes&sort=balance`}
          >
            {fmtMoney(n(r.owed))}
          </Link>
        ) : (
          dim("—")
        ),
    },
  ],
  actions: (r) =>
    isRep(r)
      ? [{ label: "Shops", href: `/masters/customers?rep=${n(r.id)}` }]
      : [],
  muted: (r) => !r.active,
};

// ───── Areas (Main area → Sub-area) ─────
const territories = (all: Opt[], cities: Opt[]): SetupConfig => ({
  kind: "territories",
  title: "Areas",
  subtitle:
    "Main areas and their sub-areas. Add a main area first, then its sub-areas. Salespeople are assigned areas on the Team page.",
  singular: "area",
  searchPlaceholder: "Main area or sub-area…",
  search: (r) => [r.name, r.parent, r.sub_names],
  selects: [
    {
      param: "city",
      label: "Main area",
      all: "All main areas",
      options: cities.map((t) => ({ value: String(t.id), label: t.name })),
      match: (r, v) => s(r.id) === v || s(r.parent_id) === v,
    },
  ],
  shows: {
    cities: { label: "Main areas", match: (r) => !r.parent_id },
    subs: { label: "Sub-areas", match: (r) => Boolean(r.parent_id) },
    norep: { label: "No salesperson", match: (r) => !r.reps },
    owed: { label: "Money owed", match: (r) => n(r.owed) > 0 },
  },
  sorts: {
    city: { label: "Main area, then sub-area", cmp: () => 0 },
    name: { label: "Name (A–Z)", cmp: byName },
    shops: { label: "Most shops", cmp: desc("customer_count") },
    owed: { label: "Owed (highest)", cmp: desc("owed") },
  },
  cards: (rows) => {
    const cityRows = rows.filter((r) => !r.parent_id);
    const shops =
      sum(cityRows, "customer_count") ||
      sum(
        rows.filter((r) => r.parent_id),
        "customer_count",
      );
    return [
      {
        label: "Main areas",
        value: cityRows.length,
        hint: `${rows.length - cityRows.length} sub-areas`,
        show: "cities",
      },
      { label: "Shops", value: shops },
      {
        label: "Owed in these areas",
        value: fmtMoney(sum(cityRows, "owed")),
        tone: sum(cityRows, "owed") > 0 ? "amber" : undefined,
        show: "owed",
      },
      {
        label: "Without a salesperson",
        value: rows.filter((r) => !r.reps).length,
        tone: rows.some((r) => !r.reps) ? "amber" : undefined,
        show: "norep",
      },
    ];
  },
  columns: [
    {
      h: "Area",
      cell: (r) =>
        r.parent_id ? (
          <div className="flex items-center gap-2 pl-5">
            <span className="text-muted-foreground/50" aria-hidden>
              └
            </span>
            <div>
              <div className="font-medium text-foreground">{s(r.name)}</div>
              <div className="text-xs text-muted-foreground">
                Sub-area of {s(r.parent)}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-foreground">{s(r.name)}</span>
            <Badge label="Main area" tone="blue" />
            <span className="text-xs text-muted-foreground">
              {n(r.sub_count)
                ? plural(n(r.sub_count), "sub-area")
                : "no sub-areas"}
            </span>
          </div>
        ),
    },
    {
      h: "Salespeople",
      cell: (r) =>
        r.reps ? (
          <span className="text-sm">{s(r.reps)}</span>
        ) : (
          <span className="text-xs font-medium text-amber-700">Nobody</span>
        ),
    },
    {
      h: "Shops",
      num: true,
      cell: (r) =>
        n(r.customer_count) ? (
          <Link
            className="font-medium text-sky-700 hover:underline"
            href={`/masters/customers?area=${n(r.id)}`}
          >
            {n(r.customer_count)}
          </Link>
        ) : (
          dim("None")
        ),
    },
    {
      h: "Owed",
      num: true,
      cell: (r) =>
        n(r.owed) > 0 ? (
          <Link
            className="text-amber-700 hover:underline"
            href={`/masters/customers?area=${n(r.id)}&show=owes&sort=balance`}
          >
            {fmtMoney(n(r.owed))}
          </Link>
        ) : (
          dim("—")
        ),
    },
  ],
  actions: (r) => [
    { label: "Shops", href: `/masters/customers?area=${n(r.id)}` },
    ...(r.parent_id
      ? []
      : [
          {
            label: "Add a sub-area",
            href: `/masters/territories?new=1&subOf=${n(r.id)}`,
          },
        ]),
  ],
});

export function setupConfig(
  kind: Exclude<MasterKind, "customers">,
  o: { territories: (Opt & { parent_id?: number | null })[] },
): SetupConfig {
  switch (kind) {
    case "items":
      return items;
    case "suppliers":
      return suppliers;
    case "warehouses":
      return warehouses;
    case "salespersons":
      return salespersons;
    case "territories":
      return territories(
        o.territories,
        o.territories.filter((t) => !t.parent_id),
      );
  }
}
