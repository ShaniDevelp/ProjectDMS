import type { Metadata } from "next";
import { DeliveryBoard } from "@/components/DeliveryBoard";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { adminDeliveryData } from "@/server/delivery";

export const metadata: Metadata = { title: "Deliveries · Bayyan" };

export default async function DeliveriesPage() {
  const admin = await requireAdmin();
  const data = await adminDeliveryData(admin);
  return (
    <>
      <PageHeader title="Deliveries" subtitle="Hand orders to your delivery men and watch them deliver, live." />
      <DeliveryBoard initial={data} />
    </>
  );
}
