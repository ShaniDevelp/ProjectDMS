"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { logoutAction } from "@/app/auth-actions";
import { ROLE_LABEL, type Role } from "@/lib/roles";

export async function signOut() {
  await logoutAction();
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- hard navigation on purpose:
  window.location.href = "/login"; // full load: drops all client state of the signed-out session
}

/** Avatar + name in the top bar; opens a small menu with account settings and sign out. */
export function UserMenu({ name, role, email }: { name: string; role: Role; email: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-slate-100">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">{name.slice(0, 1).toUpperCase()}</span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block text-sm font-medium text-slate-900">{name}</span>
          <span className="block text-[11px] text-slate-500">{ROLE_LABEL[role]}</span>
        </span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-1 w-60 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          <p className="border-b border-slate-100 px-3 py-2 text-xs text-slate-500">
            <span className="block truncate font-medium text-slate-800">{name}</span>
            <span className="block truncate">{email}</span>
          </p>
          <Link role="menuitem" href="/account" onClick={() => setOpen(false)} className="block px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
            Account &amp; password
          </Link>
          <button role="menuitem" type="button" onClick={signOut} className="block w-full px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50">
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
