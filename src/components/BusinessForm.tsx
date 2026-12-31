"use client";

import { useState, useTransition, type FormEvent } from "react";
import { saveBusinessAction } from "@/app/business-actions";
import { toast } from "@/lib/toast";
import type { BusinessProfile } from "@/server/business";
import { PendingButton } from "./FormBits";
import { Switch } from "./ui/switch";

const FIELDS: { k: "name" | "address" | "phone" | "licenseNo" | "ntn"; label: string; placeholder?: string }[] = [
  { k: "name", label: "Business name", placeholder: "e.g. Raymark Healthcare (Pvt) Ltd - Rawalpindi" },
  { k: "address", label: "Address", placeholder: "e.g. Hall No 03, Shop No 58-B, Lower Ground, Rafay Mall, Peshawar Road, Rawalpindi" },
  { k: "phone", label: "Phone / WhatsApp", placeholder: "e.g. 0515800457 + WhatsApp 0313 5001833 + Call 03332187955" },
  { k: "licenseNo", label: "Licence no.", placeholder: "e.g. 01-374-0176-132084D" },
  { k: "ntn", label: "NTN", placeholder: "e.g. H942273" },
];

const FOOTER_EXAMPLE = `FORM 2A (See rules 19 and 30):
Warranty under Section 23(1)(i) of the Drugs Act, 1976:
I [name] being a person resident in Pakistan, carrying on business at the aforesaid address under the name of [business] and being authorized Distributors of the Manufacturers / Principals, do hereby give this warranty that the drugs here above described as sold by me and contained in this invoice do not contravene in any way the provisions of Section 23 of the Drug Act 1976.
Note:
1. For near expiry items we must be informed 6 months prior to expiry.
2. Ensure that you have received the stock according to printed quantities and values.
3. In case of any discrepancy, please inform us immediately.`;

/** The invoice header (business details) and footer (warranty / notes), printed on every invoice. */
export function BusinessForm({ initial, onSaved }: { initial: BusinessProfile; onSaved?: () => void }) {
  const [v, setV] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(FIELDS.map((f) => [f.k, initial[f.k] ?? ""])),
    invoiceFooter: initial.invoiceFooter ?? "",
  }));
  const [printName, setPrintName] = useState(initial.printName);
  const [printFooter, setPrintFooter] = useState(initial.printFooter);
  const [pending, start] = useTransition();
  const set = (k: string, val: string) => setV((s) => ({ ...s, [k]: val }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await saveBusinessAction({ ...v, printName, printFooter });
      if (res.ok) {
        toast.success("Saved");
        onSaved?.();
      } else toast.error(res.error);
    });
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Top of the invoice</div>
      {FIELDS.map((f) => (
        <label key={f.k} className="block">
          {f.k === "name" ? (
            <span className="label flex items-center justify-between gap-3">
              {f.label}
              <PrintToggle on={printName} onChange={setPrintName} what="business name" />
            </span>
          ) : (
            <span className="label">{f.label}</span>
          )}
          <input className="input" value={v[f.k]} placeholder={f.placeholder} onChange={(e) => set(f.k, e.target.value)} />
        </label>
      ))}
      <div className="pt-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Bottom of the invoice</div>
      <label className="block">
        <span className="label flex items-center justify-between gap-3">
          Warranty, notes &amp; terms
          <PrintToggle on={printFooter} onChange={setPrintFooter} what="footer" />
        </span>
        <textarea
          className="input min-h-48 font-mono text-xs leading-relaxed"
          value={v.invoiceFooter}
          placeholder={FOOTER_EXAMPLE}
          onChange={(e) => set("invoiceFooter", e.target.value)}
        />
        {!v.invoiceFooter && (
          <button type="button" className="mt-1 block text-xs font-medium text-primary hover:underline" onClick={() => set("invoiceFooter", FOOTER_EXAMPLE)}>
            Use Form 2A example
          </button>
        )}
      </label>
      <PendingButton pending={pending} pendingLabel="Saving…">
        Save
      </PendingButton>
    </form>
  );
}

/** "Print" switch beside a field. Clicks stay on the switch so they don't focus the field's input. */
function PrintToggle({ on, onChange, what }: { on: boolean; onChange: (v: boolean) => void; what: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground" onClick={(e) => e.preventDefault()}>
      Print
      <Switch checked={on} onCheckedChange={onChange} aria-label={`Print ${what}`} />
    </span>
  );
}