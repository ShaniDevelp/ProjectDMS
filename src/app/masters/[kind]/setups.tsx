import Link from "next/link";
import { Badge } from "@/components/ui";
import { fmtMoney, fmtQty, type MasterKind } from "@/lib/docs-meta";
import { fmtDate, n, plural, s, type Row, type SetupConfig } from "./SetupView";

type Opt = { id: number; name: string };
const byName = (a: Row, b: Row) => s(a.name).localeCompare(s(b.name));
const desc = (k: string) => (a: Row, b: Row) => n(b[k]) - n(a[k]) || byName(a, b);
const newest = (a: Row, b: Row) => n(b.id) - n(a.id);
const sum = (rows: Row[], k: string) => rows.reduce((t, r) => t + n(r[k]), 0);
const dim = (x: React.ReactNode) => <span className="text-muted-foreground/50">{x}</span>;
const date = (v: unknown, none = "Never") => (v ? <span className="whitespace-nowrap">{fmtDate(s(v))}</span> : dim(none));

// ───── Items ─────
const margin = (r: Row) => {
  const buy = n(r.buy_rate);
  const sell = n(r.sell_rate);
  return buy > 0 && sell > 0 ? ((sell - buy) / buy) * 100 : null;
};
const isOut = (r: Row) => Boolean(r.active) && n(r.stock) <= 0;
const isLow = (r: Row) => Boolean(r.active) && n(r.reorder_level) > 0 && n(r.stock) > 0 && n(r.stock) <= n(r.reorder_level);
const lowMargin = (r: Row) => {
  const m = margin(r);
  return m !== null && m < 3;
};

const items: SetupConfig = {
  kind: "items",
  title: "Items",
  subtitle: "Products you buy and sell: prices, margin and stock at a glance.",
  singular: "item",
  searchPlaceholder: "Item name or code…",
  search: (r) => [r.name, r.code],
  shows: {
    active: { label: "Active", match: (r) => Boolean(r.active) },
    low: { label: "Low stock", match: isLow },
    out: { label: "Out of stock", match: isOut },
    lowmargin: { label: "Low margin (< 3%)", match: lowMargin },
    noprice: { label: "Price missing", match: (r) => !n(r.buy_rate) || !n(r.sell_rate) },
    batch: { label: "Batch tracked", match: (r) => Boolean(r.has_batch) },
    inactive: { label: "Inactive", match: (r) => !r.active },
  },
  sorts: {
    name: { label: "Name (A–Z)", cmp: byName },
    code: { label: "Code", cmp: (a, b) => s(a.code).localeCompare(s(b.code)) },
    selling: { label: "Best selling (30 days)", cmp: desc("sold_30d") },
    value: { label: "Stock value (highest)", cmp: desc("stock_value") },
    stockLow: { label: "Stock (lowest first)", cmp: (a, b) => n(a.stock) - n(b.stock) || byName(a, b) },
    margin: { label: "Margin (highest)", cmp: (a, b) => (margin(b) ?? -1e9) - (margin(a) ?? -1e9) },
    new: { label: "Newest added", cmp: newest },
  },
  cards: (rows) => {
    const active = rows.filter((r) => r.active);
    const low = rows.filter(isLow).length;
    const out = rows.filter(isOut).length;
    const lm = rows.filter(lowMargin).length;
    return [
      { label: "Items", value: active.length.toLocaleString("en-PK"), hint: `${rows.length - active.length} inactive`, show: "" },
      { label: "Stock value", value: fmtMoney(sum(rows, "stock_value")), hint: "At buying cost" },
      { label: "Low stock", value: low, hint: low ? "At or below reorder level" : "All above reorder level", tone: low ? "amber" : "green", show: "low" },
      { label: "Out of stock", value: out, hint: out ? "Can't be sold now" : "Everything in stock", tone: out ? "red" : "green", show: "out" },
      { label: "Low margin", value: lm, hint: "Earning under 3%", tone: lm ? "amber" : undefined, show: "lowmargin" },
    ];
  },
  columns: [
    {
      h: "Item",
      cell: (r) => (
        <div className="min-w-48">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-foreground">{s(r.name)}</span>
            {Boolean(r.has_batch) && <Badge label="Batch" tone="blue" />}
            {!r.active && <Badge label="Inactive" tone="gray" />}
          </div>
          <div className="text-xs text-muted-foreground">
            {s(r.code)}
            {n(r.pcs_per_carton) > 1 ? ` · ${n(r.pcs_per_carton)} pcs/ctn` : " · sold by piece"}
          </div>
        </div>
      ),
    },
    {
      h: "Sell / buy (per pc)",
      num: true,
      cell: (r) => (
        <>
          <div className="font-medium">{n(r.sell_rate) ? fmtMoney(n(r.sell_rate)) : dim("No price")}</div>
          <div className="text-xs text-muted-foreground">buy {n(r.buy_rate) ? fmtMoney(n(r.buy_rate)) : "—"}</div>
        </>
      ),
    },
    {
      h: "Margin",
      num: true,
      cell: (r) => {
        const m = margin(r);
        if (m === null) return dim("—");
        return (
          <>
            <div className={`font-medium ${m < 0 ? "text-red-700" : m < 3 ? "text-amber-700" : "text-emerald-700"}`}>{m.toFixed(1)}%</div>
            <div className="text-xs text-muted-foreground">
              {m < 0 ? "loss " : ""}
              {fmtMoney(Math.abs(n(r.sell_rate) - n(r.buy_rate)))}/pc
            </div>
          </>
        );
      },
    },
    {
      h: "In stock",
      num: true,
      cell: (r) => (
        <>
          <div className={`font-medium ${isOut(r) ? "text-red-700" : isLow(r) ? "text-amber-700" : ""}`}>
            {n(r.stock) ? fmtQty(n(r.stock), n(r.pcs_per_carton)) : "0"}
            {isOut(r) ? " · out" : isLow(r) ? " · low" : ""}
          </div>
          <div className="text-xs text-muted-foreground">
            {fmtMoney(n(r.stock_value))}
            {n(r.reorder_level) > 0 ? ` · reorder at ${n(r.reorder_level)}` : ""}
          </div>
        </>
      ),
    },
    { h: "Sold (30 days)", num: true, cell: (r) => (n(r.sold_30d) ? fmtQty(n(r.sold_30d), n(r.pcs_per_carton)) : dim("—")) },
    { h: "Last sale", cell: (r) => date(r.last_sale) },
  ],
  actions: (r) => [
    { label: "Stock", href: `/reports/stock?q=${encodeURIComponent(s(r.code))}` },
    { label: "History", href: `/reports/ledger?item=${n(r.id)}` },
  ],
  muted: (r) => !r.active,
};

// ───── Suppliers ─────
const suppliers: SetupConfig = {
  kind: "suppliers",
  title: "Suppliers",
  subtitle: "Companies you buy from: what you owe, open orders and last purchase.",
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
    recent: { label: "Last purchase (newest)", cmp: (a, b) => s(b.last_purchase).localeCompare(s(a.last_purchase)) },
    new: { label: "Newest added", cmp: newest },
  },
  cards: (rows) => {
    const owe = rows.filter((r) => n(r.balance) > 0);
    const open = sum(rows, "open_orders");
    return [
      { label: "Suppliers", value: rows.length.toLocaleString("en-PK"), hint: "All suppliers", show: "" },
      { label: "We owe", value: fmtMoney(sum(owe, "balance")), hint: plural(owe.length, "supplier"), tone: owe.length ? "amber" : "green", show: "owe" },
      { label: "Open orders", value: open, hint: open ? "Goods still to arrive" : "Nothing pending", show: "open" },
      { label: "Bought this month", value: fmtMoney(sum(rows, "bought_month")), hint: "From purchase bills", show: "month" },
    ];
  },
  columns: [
    {
      h: "Supplier",
      cell: (r) => (
        <div className="min-w-48">
          <div className="font-medium text-foreground">{s(r.name)}</div>
          <div className="text-xs text-muted-foreground">{s(r.phone) || "No phone"}</div>
          {Boolean(r.address) && (
            <div className="max-w-64 truncate text-xs text-muted-foreground/80" title={s(r.address)}>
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
          <Link className="font-medium text-sky-700 hover:underline" href={`/docs/purchase_order?q=${encodeURIComponent(s(r.name))}`}>
            {n(r.open_orders)}
          </Link>
        ) : (
          dim("—")
        ),
    },
    { h: "Bought this month", num: true, cell: (r) => (n(r.bought_month) ? fmtMoney(n(r.bought_month)) : dim("—")) },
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
    { label: "New order", href: `/docs/purchase_order/new?supplier=${n(r.id)}` },
    ...(n(r.balance) > 0 ? [{ label: "Pay", href: `/docs/supplier_payment/new?supplier=${n(r.id)}` }] : []),
  ],
};

// ───── Warehouses & vans ─────
const warehouses: SetupConfig = {
  kind: "warehouses",
  title: "Warehouses & Vans",
  subtitle: "Places that hold stock: godowns and delivery vans.",
  singular: "place",
  searchPlaceholder: "Warehouse or van name…",
  search: (r) => [r.name],
  shows: {
    godown: { label: "Warehouses", match: (r) => r.kind !== "van" },
    van: { label: "Vans", match: (r) => r.kind === "van" },
    empty: { label: "Empty", match: (r) => n(r.stock_pcs) <= 0 },
    inactive: { label: "Inactive", match: (r) => !r.active },
  },
  sorts: {
    type: { label: "Type, then name", cmp: (a, b) => s(a.kind).localeCompare(s(b.kind)) || byName(a, b) },
    name: { label: "Name (A–Z)", cmp: byName },
    value: { label: "Stock value (highest)", cmp: desc("stock_value") },
  },
  cards: (rows) => {
    const vans = rows.filter((r) => r.kind === "van");
    const godowns = rows.filter((r) => r.kind !== "van");
    return [
      { label: "Places", value: rows.length, hint: "Warehouses + vans", show: "" },
      { label: "Warehouses", value: godowns.length, hint: fmtMoney(sum(godowns, "stock_value")), show: "godown" },
      { label: "Vans", value: vans.length, hint: fmtMoney(sum(vans, "stock_value")), show: "van" },
      { label: "Total stock value", value: fmtMoney(sum(rows, "stock_value")), hint: "At buying cost" },
    ];
  },
  columns: [
    {
      h: "Place",
      cell: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-foreground">{s(r.name)}</span>
          {r.kind === "van" ? <Badge label="Van" tone="blue" /> : <Badge label="Warehouse" tone="gray" />}
          {!r.active && <Badge label="Inactive" tone="gray" />}
        </div>
      ),
    },
    { h: "Items in stock", num: true, cell: (r) => (n(r.item_count) ? n(r.item_count) : dim("Empty")) },
    { h: "Pieces", num: true, cell: (r) => (n(r.stock_pcs) ? n(r.stock_pcs).toLocaleString("en-PK") : dim("—")) },
    { h: "Stock value", num: true, cell: (r) => (n(r.stock_value) ? <span className="font-medium">{fmtMoney(n(r.stock_value))}</span> : dim("—")) },
  ],
  actions: (r) => [{ label: "View stock", href: `/reports/stock?place=${n(r.id)}` }],
  muted: (r) => !r.active,
};

// ───── Salespeople ─────
const salespersons: SetupConfig = {
  kind: "salespersons",
  title: "Salespeople",
  subtitle: "Order bookers and delivery staff: their shops, sales and what those shops owe.",
  singular: "salesperson",
  searchPlaceholder: "Name or phone…",
  search: (r) => [r.name, r.phone],
  shows: {
    active: { label: "Active", match: (r) => Boolean(r.active) },
    noshops: { label: "No shops assigned", match: (r) => !n(r.customer_count) },
    inactive: { label: "Inactive", match: (r) => !r.active },
  },
  sorts: {
    name: { label: "Name (A–Z)", cmp: byName },
    sales: { label: "Sales this month (highest)", cmp: desc("sales_month") },
    owed: { label: "Shops owe (highest)", cmp: desc("owed") },
    shops: { label: "Most shops", cmp: desc("customer_count") },
  },
  cards: (rows) => {
    const active = rows.filter((r) => r.active);
    return [
      { label: "Salespeople", value: active.length, hint: `${rows.length - active.length} inactive`, show: "" },
      { label: "Sales this month", value: fmtMoney(sum(rows, "sales_month")), hint: "Confirmed invoices", tone: "green" },
      { label: "Their shops owe", value: fmtMoney(sum(rows, "owed")), hint: "To collect", tone: sum(rows, "owed") > 0 ? "amber" : undefined },
      { label: "Shops covered", value: sum(rows, "customer_count"), hint: "Assigned to someone" },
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
          <div className="text-xs text-muted-foreground">{s(r.phone) || "No phone"}</div>
        </div>
      ),
    },
    {
      h: "Shops",
      num: true,
      cell: (r) =>
        n(r.customer_count) ? (
          <Link className="font-medium text-sky-700 hover:underline" href={`/masters/customers?rep=${n(r.id)}`}>
            {n(r.customer_count)}
          </Link>
        ) : (
          dim("None")
        ),
    },
    { h: "Sales this month", num: true, cell: (r) => (n(r.sales_month) ? <span className="font-medium">{fmtMoney(n(r.sales_month))}</span> : dim("—")) },
    {
      h: "Their shops owe",
      num: true,
      cell: (r) =>
        n(r.owed) > 0 ? (
          <Link className="text-amber-700 hover:underline" href={`/masters/customers?rep=${n(r.id)}&show=owes&sort=balance`}>
            {fmtMoney(n(r.owed))}
          </Link>
        ) : (
          dim("—")
        ),
    },
  ],
  actions: (r) => [{ label: "Shops", href: `/masters/customers?rep=${n(r.id)}` }],
  muted: (r) => !r.active,
};

// ───── Areas ─────
const territories = (all: Opt[]): SetupConfig => ({
  kind: "territories",
  title: "Areas",
  subtitle: "Territories your shops are grouped by. An area can sit inside a bigger one.",
  singular: "area",
  searchPlaceholder: "Area name…",
  search: (r) => [r.name, r.parent],
  selects: [
    {
      param: "parent",
      label: "Part of",
      all: "Any",
      options: [{ value: "top", label: "— Top level only —" }, ...all.map((t) => ({ value: String(t.id), label: t.name }))],
      match: (r, v) => (v === "top" ? !r.parent_id : s(r.parent_id) === v),
    },
  ],
  shows: {
    shops: { label: "Has shops", match: (r) => n(r.customer_count) > 0 },
    empty: { label: "No shops", match: (r) => !n(r.customer_count) },
    owed: { label: "Money owed", match: (r) => n(r.owed) > 0 },
  },
  sorts: {
    name: { label: "Name (A–Z)", cmp: byName },
    shops: { label: "Most shops", cmp: desc("customer_count") },
    owed: { label: "Owed (highest)", cmp: desc("owed") },
  },
  cards: (rows) => {
    const empty = rows.filter((r) => !n(r.customer_count)).length;
    return [
      { label: "Areas", value: rows.length, hint: `${rows.filter((r) => !r.parent_id).length} top level`, show: "" },
      { label: "Shops", value: sum(rows, "customer_count"), hint: "In these areas", show: "shops" },
      { label: "Owed in these areas", value: fmtMoney(sum(rows, "owed")), tone: sum(rows, "owed") > 0 ? "amber" : undefined, show: "owed" },
      { label: "Areas without shops", value: empty, hint: empty ? "Nothing assigned yet" : "All in use", show: "empty" },
    ];
  },
  columns: [
    {
      h: "Area",
      cell: (r) => (
        <div>
          <div className="font-medium text-foreground">{s(r.name)}</div>
          <div className="text-xs text-muted-foreground">{r.parent ? `in ${s(r.parent)}` : "Top level"}</div>
        </div>
      ),
    },
    {
      h: "Sub-areas",
      num: true,
      cell: (r) =>
        n(r.sub_count) ? (
          <Link className="text-sky-700 hover:underline" href={`/masters/territories?parent=${n(r.id)}`}>
            {n(r.sub_count)}
          </Link>
        ) : (
          dim("—")
        ),
    },
    {
      h: "Shops",
      num: true,
      cell: (r) =>
        n(r.customer_count) ? (
          <Link className="font-medium text-sky-700 hover:underline" href={`/masters/customers?area=${n(r.id)}`}>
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
          <Link className="text-amber-700 hover:underline" href={`/masters/customers?area=${n(r.id)}&show=owes&sort=balance`}>
            {fmtMoney(n(r.owed))}
          </Link>
        ) : (
          dim("—")
        ),
    },
  ],
  actions: (r) => [{ label: "Shops", href: `/masters/customers?area=${n(r.id)}` }],
});

export function setupConfig(kind: Exclude<MasterKind, "customers">, o: { territories: Opt[] }): SetupConfig {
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
      return territories(o.territories);
  }
}
