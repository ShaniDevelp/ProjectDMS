"use client";

import { LockKeyholeIcon, LogOutIcon } from "lucide-react";
import Link from "next/link";
import { signOut } from "./UserMenu";

/** Replaces every page once the free trial / paid period is over. Only the admin can get to /billing from here. */
export function SubscriptionLock({ business, isAdmin }: { business: string; isAdmin: boolean }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <div role="alert" className="w-full max-w-sm animate-in fade-in-0 zoom-in-95 rounded-2xl border bg-card p-6 text-center shadow-xl shadow-slate-900/5 duration-300">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <LockKeyholeIcon className="size-5" aria-hidden />
        </span>
        <h1 className="mt-4 text-lg font-semibold tracking-tight">Please subscribe</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The subscription of <b className="text-foreground">{business}</b> has ended.
          {isAdmin ? "" : " Ask your admin to renew it."}
        </p>
        {isAdmin && (
          <Link href="/billing" className="btn btn-primary mt-5 w-full">
            See plans and pay
          </Link>
        )}
        <button type="button" onClick={signOut} className={isAdmin ? "mt-2 inline-flex w-full items-center justify-center gap-2 py-2 text-sm text-muted-foreground hover:text-foreground" : "btn mt-5 w-full"}>
          <LogOutIcon className="size-4" aria-hidden />
          Sign out
        </button>
      </div>
    </div>
  );
}
