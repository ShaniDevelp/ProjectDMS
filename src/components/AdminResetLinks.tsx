"use client";

import { KeyRoundIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "@/lib/toast";
import { adminLinkAction } from "@/app/super/actions";
import { ShareLink, type ShareableLink } from "@/components/TeamHub";

export type BusinessAdmin = { id: number; name: string; login: string | null; disabled: boolean };

/** One business on /super: its admins, each with a one-time password link to hand over on WhatsApp. */
export function AdminResetLinks({ admins }: { admins: BusinessAdmin[] }) {
  const [link, setLink] = useState<ShareableLink | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [, start] = useTransition();

  const make = (id: number) =>
    start(async () => {
      setBusy(id);
      const r = await adminLinkAction(id);
      setBusy(null);
      if (!r.ok) return void toast.error(r.error);
      setLink({ url: `${window.location.origin}${r.path}`, kind: r.kind, name: r.name, expiresAt: r.expiresAt, phone: r.phone });
    });

  if (!admins.length) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <>
      <ul className="space-y-1.5">
        {admins.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">{a.name}</div>
              {a.login && <div className="truncate text-xs text-muted-foreground">{a.login}</div>}
            </div>
            {!a.disabled && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => make(a.id)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border bg-background px-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                <KeyRoundIcon className="size-3.5" aria-hidden />
                {busy === a.id ? "Making…" : "Reset link"}
              </button>
            )}
          </li>
        ))}
      </ul>
      <ShareLink link={link} onClose={() => setLink(null)} />
    </>
  );
}
