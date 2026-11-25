"use client";

import { ROLE_LABEL, type Role } from "@/lib/roles";
import { signOut } from "./UserMenu";

/** Shown to salesperson / delivery logins until their own screens exist. */
export function NoAccess({ name, role, business }: { name: string; role: Role; business: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-sky-100 text-lg font-semibold text-sky-700">{name.slice(0, 1).toUpperCase()}</span>
        <h1 className="mt-3 text-lg font-semibold">Hi {name}</h1>
        <p className="mt-1 text-sm text-slate-500">
          You are signed in to <b>{business}</b> as {ROLE_LABEL[role].toLowerCase()}.
        </p>
        <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-600">The {ROLE_LABEL[role].toLowerCase()} screens are not available yet. Your administrator will let you know when they are ready.</p>
        <button type="button" onClick={signOut} className="btn mt-4 w-full">Sign out</button>
      </div>
    </div>
  );
}
