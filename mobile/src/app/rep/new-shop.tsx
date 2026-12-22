import { router } from "expo-router";
import { useState } from "react";
import { Button, Chips, ErrorBox, ErrorView, Field, Input, Loading, Page } from "@/components/ui";
import { useLoad } from "@/hooks/use-load";
import { api } from "@/lib/api";
import type { Area, OrderOptions, Shop } from "@/lib/types";

export default function NewShop() {
  const shops = useLoad<{ shops: Shop[]; areas: Area[] }>("/rep/shops");
  const opts = useLoad<OrderOptions>("/rep/options");
  const [f, setF] = useState({ name: "", customerType: "", ownerName: "", phone: "", address: "", licenseNo: "", cnic: "" });
  const [area, setArea] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  if (!shops.data || !opts.data) {
    const err = shops.error ?? opts.error;
    return err ? <ErrorView message={err} onRetry={() => (shops.reload(), opts.reload())} /> : <Loading />;
  }
  // Sub-areas are where shops go; a main area with no sub-areas works too.
  const areas = shops.data.areas.filter((a) => a.parentId !== null || !shops.data!.areas.some((b) => b.parentId === a.id));
  const types = [...new Set([...opts.data.customerTypes, "Retail shop", "Wholesale", "Pharmacy", "Cash & Carry"])];

  const save = async () => {
    setError(null);
    if (areas.length && !area) return setError("Pick the area this shop is in");
    setBusy(true);
    try {
      await api("/rep/shops", { body: { ...f, territoryId: area } });
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page footer={<Button title="Save shop" icon="checkmark" onPress={save} loading={busy} />}>
      <Field label="Shop name *">
        <Input value={f.name} onChangeText={set("name")} />
      </Field>
      <Field label="Type *">
        <Chips options={types.map((t) => [t, t] as const)} value={types.includes(f.customerType) ? f.customerType : null} onChange={set("customerType")} />
        <Input value={f.customerType} onChangeText={set("customerType")} placeholder="Other type" />
      </Field>
      {areas.length > 0 && (
        <Field label="Area *">
          <Chips options={areas.map((a) => [String(a.id), a.name] as const)} value={area} onChange={setArea} />
        </Field>
      )}
      <Field label="Owner name *">
        <Input value={f.ownerName} onChangeText={set("ownerName")} />
      </Field>
      <Field label="Phone *">
        <Input value={f.phone} onChangeText={set("phone")} keyboardType="phone-pad" placeholder="0300-1234567" />
      </Field>
      <Field label="Address *">
        <Input value={f.address} onChangeText={set("address")} multiline style={{ minHeight: 70, textAlignVertical: "top", paddingTop: 12 }} />
      </Field>
      <Field label="License no.">
        <Input value={f.licenseNo} onChangeText={set("licenseNo")} />
      </Field>
      <Field label="CNIC">
        <Input value={f.cnic} onChangeText={set("cnic")} keyboardType="number-pad" placeholder="35202-1234567-1" />
      </Field>
      <ErrorBox message={error} />
    </Page>
  );
}
