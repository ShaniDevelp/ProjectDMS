import { mobile } from "@/server/mobile-api";
import { repFormOptions, repId } from "@/server/rep";

/** GET /api/m/rep/options → what the new-order screen needs: my shops, items with price and stock. */
export const GET = () =>
  mobile(["salesperson"], async (me) => {
    const o = await repFormOptions(repId(me), me);
    const stock = new Map<number, number>();
    for (const s of o.stock) stock.set(Number(s.item_id), (stock.get(Number(s.item_id)) ?? 0) + Number(s.qty));
    return {
      shops: o.customers.map((c) => ({ id: Number(c.id), name: c.name, creditLimit: c.credit_limit, balance: c.balance })),
      items: o.items.map((i) => ({
        id: Number(i.id),
        name: i.name,
        code: i.code,
        genericName: i.generic_name,
        pcsPerCarton: Number(i.pcs_per_carton) || 1,
        rate: i.sell_rate,
        taxPct: i.sales_tax_pct,
        stock: Math.max(0, stock.get(Number(i.id)) ?? 0),
      })),
      customerTypes: o.customerTypes,
    };
  });
