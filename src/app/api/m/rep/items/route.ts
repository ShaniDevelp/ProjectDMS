import { logActivity } from "@/server/activity";
import { body, mobile } from "@/server/mobile-api";
import { createRepItem } from "@/server/rep";

/**
 * POST /api/m/rep/items { name, genericName?, pcsPerCarton?, sellRate?, hasBatch? } → the new item, shaped like the
 * order screen's items. Same fields as the website's "Add new item" for a salesperson; the admin completes the rest.
 */
export const POST = (req: Request) =>
  mobile(["salesperson"], async (me) => {
    const item = await createRepItem(me, await body(req));
    await logActivity({ action: "added", entityKind: "items", entityId: item.id, ref: item.name, note: `Added by ${me.name} (salesperson, app)` });
    return {
      id: item.id,
      name: item.name,
      code: item.code,
      genericName: item.genericName ?? null,
      pcsPerCarton: Number(item.pcsPerCarton) || 1,
      rate: Number(item.sellRate) || 0,
      taxPct: Number(item.salesTaxPct) || 0,
    };
  });
