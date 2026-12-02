"use client";

import { Loader2Icon, PrinterIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { invoicePrintsAction } from "@/app/actions";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { InvoicePrint, type InvoicePrintData } from "./InvoicePrint";
import { Modal } from "./Modal";

/**
 * Print the sheets through a hidden frame that holds only the invoices (the app around them is not part of it),
 * so the browser's print preview stays light and shows exactly the paper copy.
 */
function printSheets(sheetsHtml: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) {
    frame.remove();
    toast.error("Could not open the print window");
    return;
  }
  // Same look as the app: copy its styles into the frame.
  const styles = [...document.querySelectorAll('link[rel="stylesheet"], style')].map((n) => n.outerHTML).join("");
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>Invoices</title>${styles}</head><body style="margin:0;background:#fff">${sheetsHtml}</body></html>`);
  doc.close();
  const go = () => {
    win.focus();
    win.print();
    setTimeout(() => frame.remove(), 1500);
  };
  // Give the copied stylesheets a moment to load before the browser lays the pages out.
  const links = [...doc.querySelectorAll('link[rel="stylesheet"]')] as HTMLLinkElement[];
  const pending = links.filter((l) => !l.sheet);
  if (!pending.length) setTimeout(go, 250);
  else {
    let left = pending.length;
    const done = () => --left <= 0 && setTimeout(go, 150);
    for (const l of pending) {
      l.addEventListener("load", done);
      l.addEventListener("error", done);
    }
    setTimeout(() => left > 0 && go(), 2500);
  }
}

function PreviewBody({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const [sheets, setSheets] = useState<InvoicePrintData[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const key = ids.join(",");

  useEffect(() => {
    let alive = true;
    invoicePrintsAction(key.split(",").map(Number)).then((res) => {
      if (!alive) return;
      if (res.ok) setSheets(res.sheets);
      else setError(res.error);
    });
    return () => {
      alive = false;
    };
  }, [key]);

  const print = () => {
    if (!area.current) return;
    // One sheet per page on paper.
    const html = [...area.current.children].map((el) => `<div style="break-after:page">${el.innerHTML}</div>`).join("");
    printSheets(html);
  };

  if (error) return <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>;
  if (!sheets)
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" /> Loading…
      </div>
    );
  return (
    <>
      <div className="max-h-[68vh] overflow-auto rounded-lg bg-muted/60 p-3 sm:p-5">
        <div ref={area} className="space-y-5">
          {sheets.map((d, i) => (
            <div key={i}>
              <InvoicePrint d={d} preview />
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
        <button type="button" className="btn-primary" onClick={print}>
          <PrinterIcon /> Print
        </button>
      </div>
    </>
  );
}

export function PrintInvoicesModal({ ids, open, onClose }: { ids: number[]; open: boolean; onClose: () => void }) {
  return (
    <Modal wide open={open} title={ids.length === 1 ? "Print invoice" : `Print ${ids.length} invoices`} subtitle={ids.length > 1 ? "One invoice per page." : undefined} onClose={onClose}>
      {open && <PreviewBody ids={ids} onClose={onClose} />}
    </Modal>
  );
}

/** A button that opens the in-app invoice preview for these invoices. */
export function PrintInvoicesButton({ ids, label = "Print", title, className }: { ids: number[]; label?: string; title?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" title={title} className={cn("btn", className)} onClick={() => setOpen(true)}>
        <PrinterIcon className="size-3.5" aria-hidden /> {label}
      </button>
      <PrintInvoicesModal ids={ids} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
