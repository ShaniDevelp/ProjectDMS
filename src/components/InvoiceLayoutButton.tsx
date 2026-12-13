"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PanelsTopLeftIcon } from "lucide-react";
import type { BusinessProfile } from "@/server/business";
import { BusinessForm } from "./BusinessForm";
import { Modal } from "./Modal";

/** "Edit header & footer" on an invoice: the business details on top and the warranty / notes at the bottom. */
export function InvoiceLayoutButton({ business }: { business: BusinessProfile }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <PanelsTopLeftIcon />
        Edit header &amp; footer
      </button>
      <Modal
        open={open}
        title="Invoice header & footer"
        onClose={() => setOpen(false)}
        wide
      >
        <BusinessForm
          initial={business}
          onSaved={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      </Modal>
    </>
  );
}
