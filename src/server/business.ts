import { eq } from "drizzle-orm";
import { z } from "zod";
import { authDb } from "@/db";
import { distributors } from "@/db/schema";

/** The business details printed at the top of invoices. */
export type BusinessProfile = {
  name: string;
  address: string | null;
  phone: string | null;
  licenseNo: string | null;
  ntn: string | null;
  /** Printed under the items (warranty, notes). */
  invoiceFooter: string | null;
};

const opt = z
  .string()
  .trim()
  .max(200)
  .optional()
  .nullable()
  .transform((v) => v || null);

export const businessInput = z.object({
  name: z.string().trim().min(2, "Business name is required").max(120),
  address: opt,
  phone: opt,
  licenseNo: opt,
  ntn: opt,
  invoiceFooter: z
    .string()
    .trim()
    .max(5000, "Footer is too long")
    .optional()
    .nullable()
    .transform((v) => v || null),
});

export async function getBusiness(distributorId: number): Promise<BusinessProfile> {
  const [d] = await authDb
    .select({ name: distributors.name, address: distributors.address, phone: distributors.phone, licenseNo: distributors.licenseNo, ntn: distributors.ntn, invoiceFooter: distributors.invoiceFooter })
    .from(distributors)
    .where(eq(distributors.id, distributorId));
  return d ?? { name: "", address: null, phone: null, licenseNo: null, ntn: null, invoiceFooter: null };
}

/** Only ever the signed-in admin's own business (the caller passes their distributorId). */
export async function saveBusiness(distributorId: number, input: unknown) {
  const v = businessInput.parse(input);
  await authDb.update(distributors).set(v).where(eq(distributors.id, distributorId));
  return v;
}
