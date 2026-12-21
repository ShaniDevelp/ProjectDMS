import { logActivity } from "@/server/activity";
import { body, mobile } from "@/server/mobile-api";
import { createRepShop, repAreas, repId, repShops } from "@/server/rep";

/** GET /api/m/rep/shops → my shops and the areas I can add shops in. */
export const GET = () =>
  mobile(["salesperson"], async (me) => {
    const sp = repId(me);
    const [shops, areas] = await Promise.all([repShops(sp), repAreas(sp)]);
    return { shops, areas: areas.map((a) => ({ id: Number(a.id), name: a.name, parentId: a.parent_id === null ? null : Number(a.parent_id) })) };
  });

/** POST /api/m/rep/shops { name, customerType, ownerName, phone, address, territoryId, licenseNo?, cnic? } → { id, name } */
export const POST = (req: Request) =>
  mobile(["salesperson"], async (me) => {
    const shop = await createRepShop(me, await body(req));
    await logActivity({ action: "added", entityKind: "customers", entityId: shop.id, ref: shop.name, note: `Added by ${me.name} (salesperson, app)` });
    return { id: shop.id, name: shop.name };
  });
