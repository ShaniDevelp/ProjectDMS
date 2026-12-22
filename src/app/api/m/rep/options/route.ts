import { resolveColumns } from "@/lib/doc-fields";
import { mobile } from "@/server/mobile-api";
import { layoutOf } from "@/server/doc-fields";
import { repFormOptions, repId } from "@/server/rep";

/** Line columns the order screen can show; the rest (batch, expiry, custom columns) stay on the website. */
const LINE_COLS = ["ctn", "pcs", "bonus", "rate", "disc", "net_rate", "tax", "awh", "qty", "amount"];

/**
 * GET /api/m/rep/options → what the new-order screen needs: my shops, items with price, stock per warehouse, the
 * warehouses, and which order columns the admin shows (same layout as the website's order form).
 */
export const GET = () =>
  mobile(["salesperson"], async (me) => {
    const [o, layout] = await Promise.all([repFormOptions(repId(me), me), layoutOf("sales_order")]);
    const columns = resolveColumns("sales_order", "screen", layout, [])
      .filter((c) => LINE_COLS.includes(c.key))
      .map((c) => ({ key: c.key, label: c.label, show: c.show }));
    return {
      shops: o.customers.map((c) => ({ id: Number(c.id), name: c.name, creditLimit: c.credit_limit, balance: c.balance, awhPct: c.awh_pct })),
      items: o.items.map((i) => ({
        id: Number(i.id),
        name: i.name,
        code: i.code,
        genericName: i.generic_name,
        pcsPerCarton: Number(i.pcs_per_carton) || 1,
        rate: i.sell_rate,
        taxPct: i.sales_tax_pct,
      })),
      warehouses: o.warehouses.map((w) => ({ id: Number(w.id), name: w.name, kind: w.kind })),
      stock: o.stock.map((s) => ({ itemId: Number(s.item_id), warehouseId: Number(s.warehouse_id), qty: Number(s.qty) })),
      columns,
      customerTypes: o.customerTypes,
    };
  });
