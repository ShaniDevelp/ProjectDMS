"use server";

import { toError, type ActionResult } from "@/server/action-result";
import { authorize } from "@/server/auth/dal";
import { assignDeliveries, completeDelivery, markInvoiceDelivered, startRoute, unassignDelivery } from "@/server/delivery";

/** Admin: give sales orders to a delivery man. */
export async function assignDeliveriesAction(input: unknown): Promise<ActionResult> {
  try {
    const admin = await authorize("admin");
    await assignDeliveries(admin, input);
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

/** Admin: take a stop back from a delivery man. */
export async function unassignDeliveryAction(id: number): Promise<ActionResult> {
  try {
    await authorize("admin");
    await unassignDelivery(Number(id));
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

/** Delivery man: leave with all stops. */
export async function startRouteAction(stopId?: number): Promise<ActionResult> {
  try {
    await startRoute(await authorize("delivery"), stopId);
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

/** Delivery man: report one stop (what was delivered, money taken). */
export async function completeDeliveryAction(id: number, input: unknown): Promise<ActionResult> {
  try {
    const user = await authorize("delivery");
    await completeDelivery(user, Number(id), input);
    return { ok: true, id: Number(id) };
  } catch (e) {
    return toError(e);
  }
}

/** Admin: an invoice that needs no delivery man (counter sale, pick-up) is marked delivered by hand. */
export async function markInvoiceDeliveredAction(id: number): Promise<ActionResult> {
  try {
    await authorize("admin");
    await markInvoiceDelivered(Number(id));
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}
