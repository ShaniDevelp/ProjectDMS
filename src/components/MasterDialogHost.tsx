"use client";

import { usePathname, useSearchParams } from "next/navigation";
import type { ComponentProps } from "react";
import { closeDialog } from "./DialogLink";
import { MasterForm } from "./MasterForm";
import { Modal } from "./Modal";

type Row = Record<string, unknown>;

/**
 * Add / edit popup for a Setup list. It reads ?new=1 / ?edit=ID on the client, so opening and closing
 * is instant (no server round trip); the URL still changes, so Back and shared links keep working.
 * `rows` are the list's rows already shaped for the form (camelCase keys, see toForm).
 */
export function MasterDialogHost({
  rows,
  singular,
  editSubtitle = "Change the details and save.",
  ...form
}: {
  rows: Row[];
  singular: string;
  editSubtitle?: string;
} & Omit<ComponentProps<typeof MasterForm>, "onSaved" | "onCancel" | "dialog" | "returnHref" | "initial" | "editId">) {
  const sp = useSearchParams();
  const pathname = usePathname();
  const editId = Number(sp.get("edit")) || null;
  const adding = sp.get("new") === "1";
  const editing = editId ? rows.find((r) => Number(r.id) === editId) : undefined;
  if (!adding && !editing) return null;

  const rest = new URLSearchParams(sp.toString());
  rest.delete("edit");
  rest.delete("new");
  rest.delete("subOf");
  // "Add a sub-area" from a city row: start as a sub-area of that city.
  const city = form.kind === "territories" && !editing ? sp.get("subOf") : null;
  const closeHref = rest.size ? `${pathname}?${rest}` : pathname;
  const close = () => closeDialog(closeHref);

  return (
    <Modal
      open
      title={editing ? `Edit ${String(editing.name ?? "")}` : `Add ${singular}`}
      subtitle={editing ? editSubtitle : "Fields marked * are required."}
      onClose={close}
    >
      <MasterForm
        key={editing ? `edit-${editId}` : "new"}
        {...form}
        editId={editing ? editId : null}
        initial={editing ?? (city ? { parentId: city } : null)}
        dialog
        returnHref={closeHref}
        onCancel={close}
      />
    </Modal>
  );
}
