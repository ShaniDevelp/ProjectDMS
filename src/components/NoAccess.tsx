"use client";

import { ClockIcon, LogOutIcon } from "lucide-react";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { signOut } from "./UserMenu";

/** Shown to salesperson / delivery logins until their own screens exist. */
export function NoAccess({ name, role, business }: { name: string; role: Role; business: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <div className="w-full max-w-sm animate-in fade-in-0 zoom-in-95 rounded-2xl border bg-card p-6 text-center shadow-xl shadow-slate-900/5 duration-300">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-lg font-semibold text-white shadow-sm">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <h1 className="mt-4 text-lg font-semibold tracking-tight">Hi {name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          You are signed in to <b className="text-foreground">{business}</b> as {ROLE_LABEL[role].toLowerCase()}.
        </p>
        <p className="mt-4 flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-left text-sm text-muted-foreground">
          <ClockIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>The {ROLE_LABEL[role].toLowerCase()} screens are not available yet. Your administrator will let you know when they are ready.</span>
        </p>
        <button type="button" onClick={signOut} className="btn mt-5 w-full">
          <LogOutIcon aria-hidden />
          Sign out
        </button>
      </div>
    </div>
  );
}
