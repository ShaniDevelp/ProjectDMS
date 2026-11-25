"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import { MasterForm } from "./MasterForm";
import { Modal } from "./Modal";

/**
 * Add / edit form for a Setup list, shown as a popup.
 * Open state lives in the URL (?new=1 or ?edit=ID), so the browser Back button and links work;
 * closing goes to `closeHref`, which keeps the list's search and filters.
 */
export function MasterFormDialog({
  title,
  subtitle,
  closeHref,
  ...form
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  closeHref: string;
} & Omit<ComponentProps<typeof MasterForm>, "onSaved" | "onCancel" | "dialog" | "returnHref">) {
  const router = useRouter();
  const close = () => router.replace(closeHref, { scroll: false });
  return (
    <Modal open title={title} subtitle={subtitle} onClose={close}>
      <MasterForm {...form} dialog returnHref={closeHref} onCancel={close} />
    </Modal>
  );
}
