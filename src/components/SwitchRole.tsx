"use client";

import { ArrowLeftRightIcon, Loader2Icon } from "lucide-react";
import { useTransition } from "react";
import { switchRoleAction } from "@/app/auth-actions";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { toast } from "@/lib/toast";

const SHORT: Record<Role, string> = { admin: "Admin", salesperson: "Sales", delivery: "Delivery", owner: "Owner" };

/** For a login with more than one role: one tap moves to the other role's screens. */
export function SwitchRole({ role, roles }: { role: Role; roles: Role[] }) {
  const [pending, start] = useTransition();
  const others = roles.filter((r) => r !== role);
  if (!others.length) return null;
  const go = (to: Role) =>
    start(async () => {
      const res = await switchRoleAction(to);
      if (res.ok) {
        toast.success(`Switched to ${ROLE_LABEL[to].toLowerCase()}`);
        window.location.assign(res.home); // full load: the layout and menus change with the role
      } else if (res.error) toast.error(res.error);
    });
  return (
    <>
      {others.map((r) => (
        <button
          key={r}
          type="button"
          disabled={pending}
          onClick={() => go(r)}
          aria-label={`Switch to ${ROLE_LABEL[r]}`}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-sm font-medium text-foreground shadow-xs outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60"
        >
          {pending ? <Loader2Icon className="size-4 animate-spin" aria-hidden /> : <ArrowLeftRightIcon className="size-4 text-primary" aria-hidden />}
          {SHORT[r]}
        </button>
      ))}
    </>
  );
}
