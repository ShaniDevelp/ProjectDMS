import { mobile } from "@/server/mobile-api";

/** GET /api/m/me → who is signed in. */
export const GET = () =>
  mobile(["salesperson", "delivery"], async (me) => ({
    id: me.id,
    name: me.name,
    email: me.email,
    role: me.role,
    roles: me.roles,
    business: me.distributorName,
  }));
