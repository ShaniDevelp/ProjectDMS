"use client";

import {
  CheckIcon,
  CopyIcon,
  KeyRoundIcon,
  Link2Icon,
  Loader2Icon,
  MessageCircleIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PowerIcon,
  ShieldAlertIcon,
  Trash2Icon,
  UserPlusIcon,
  UserRoundIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { inviteUserAction, newLinkAction, revokeInviteAction, setActiveAction, updateUserAction, type TeamResult } from "@/app/team-actions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatPhone } from "@/lib/phone";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "./ConfirmDialog";
import { FormAlert, PendingButton } from "./FormBits";
import { Modal } from "./Modal";
import { Badge, Card, Empty } from "./ui";

export type Member = {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  role: Role;
  roles: Role[];
  status: "invited" | "active" | "disabled";
  salespersonId: number | null;
  salespersonName: string | null;
  lastLoginAt: string | null;
  linkExpiresAt: string | null;
  createdAt: string;
};
/** An employee (Setup → Employees). `userId` = the login already made for them, if any. */
type Person = { id: number; name: string; phone: string | null; role: Role; roles: Role[]; active: boolean; userId: number | null };
type Link = { url: string; kind: "invite" | "reset"; name: string; expiresAt: string; phone: string | null };

/** Email and/or phone, as shown in lists. */
const loginOf = (m: Member) => [m.email, formatPhone(m.phone)].filter(Boolean).join(" · ");
type Ok = Extract<TeamResult, { ok: true }>;

const ROLES: Role[] = ["admin", "salesperson", "delivery"];
const STATUS_TONE = { active: "green", invited: "amber", disabled: "gray" } as const;
const STATUS_LABEL = { active: "Active", invited: "Invite pending", disabled: "Disabled" } as const;

const rolesText = (roles: Role[]) => roles.map((r) => ROLE_LABEL[r]).join(" + ");

const fmtWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Never");

function Avatar({ name, muted }: { name: string; muted?: boolean }) {
  return (
    <span
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
        muted ? "bg-muted text-muted-foreground" : "bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm",
      )}
      aria-hidden
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function StatusCell({ m }: { m: Member }) {
  return (
    <>
      <Badge label={STATUS_LABEL[m.status]} tone={STATUS_TONE[m.status]} />
      {m.status === "invited" && m.linkExpiresAt && <div className="mt-1 text-xs text-muted-foreground">link valid until {fmtWhen(m.linkExpiresAt)}</div>}
      {m.status === "invited" && !m.linkExpiresAt && <div className="mt-1 text-xs text-amber-700">link expired</div>}
    </>
  );
}

export function TeamManager({ meId, members, salespeople }: { meId: number; members: Member[]; salespeople: Person[] }) {
  const router = useRouter();
  const [form, setForm] = useState<{ edit?: Member } | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  const [confirm, setConfirm] = useState<{ m: Member; what: "disable" | "revoke" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [pending, start] = useTransition();

  const showLink = (res: Ok) => {
    if (!res.path) return;
    setLink({ url: `${window.location.origin}${res.path}`, kind: res.kind ?? "invite", name: res.name ?? "", expiresAt: res.expiresAt ?? "", phone: res.phone ?? null });
  };

  const run = (id: number, fn: () => Promise<TeamResult>, success: string | ((r: Ok) => string), then?: (r: Ok) => void) => {
    setError(null);
    setBusyId(id);
    start(async () => {
      const r = await fn();
      setBusyId(null);
      if (!r.ok) {
        setError(r.error);
        toast.error(r.error);
        return;
      }
      toast.success(typeof success === "string" ? success : success(r));
      then?.(r);
      router.refresh();
    });
  };

  const newLink = (m: Member) =>
    run(m.id, () => newLinkAction(m.id), m.status === "invited" ? `New invite link for ${m.name}` : `Password reset link for ${m.name}`, showLink);

  /** The actions a row offers, rendered as a dropdown menu (same set on table and phone cards). */
  const actions = (m: Member) => {
    const me = m.id === meId;
    const busy = pending && busyId === m.id;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={pending}
          aria-label={`Actions for ${m.name}`}
          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 data-[state=open]:bg-accent data-[state=open]:text-foreground"
        >
          {busy ? <Loader2Icon className="size-4 animate-spin" /> : <MoreHorizontalIcon className="size-4" />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">{loginOf(m)}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setForm({ edit: m })}>
            <PencilIcon />
            Edit
          </DropdownMenuItem>
          {m.status === "invited" && (
            <DropdownMenuItem onSelect={() => newLink(m)}>
              <Link2Icon />
              New invite link
            </DropdownMenuItem>
          )}
          {m.status === "active" && !me && (
            <DropdownMenuItem onSelect={() => newLink(m)}>
              <KeyRoundIcon />
              Reset password
            </DropdownMenuItem>
          )}
          {m.status === "disabled" && (
            <DropdownMenuItem onSelect={() => run(m.id, () => setActiveAction(m.id, true), `${m.name} can sign in again`)}>
              <PowerIcon />
              Enable
            </DropdownMenuItem>
          )}
          {(m.status === "invited" || (m.status === "active" && !me)) && <DropdownMenuSeparator />}
          {m.status === "invited" && (
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ m, what: "revoke" })}>
              <Trash2Icon />
              Remove
            </DropdownMenuItem>
          )}
          {m.status === "active" && !me && (
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ m, what: "disable" })}>
              <ShieldAlertIcon />
              Disable
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const who = (m: Member) => (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar name={m.name} muted={m.status === "disabled"} />
      <div className="min-w-0">
        <div className={cn("truncate font-medium", m.status === "disabled" && "text-muted-foreground")}>
          {m.name} {m.id === meId && <span className="text-xs font-normal text-muted-foreground">(you)</span>}
        </div>
        <div className="truncate text-xs text-muted-foreground">{loginOf(m)}</div>
      </div>
    </div>
  );

  const roleText = (m: Member) => (
    <>
      {rolesText(m.roles)}
      {m.salespersonName && <div className="text-xs text-muted-foreground">as {m.salespersonName}</div>}
    </>
  );

  return (
    <div className="space-y-4">
      <FormAlert>{error}</FormAlert>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {members.length} {members.length === 1 ? "user" : "users"}
        </p>
        <button type="button" className="btn-primary" onClick={() => setForm({})}>
          <UserPlusIcon aria-hidden />
          Add user
        </button>
      </div>

      <Card>
        {members.length === 0 ? (
          <Empty>
            <UserRoundIcon className="mx-auto mb-2 size-8 text-muted-foreground/60" aria-hidden />
            No users yet.
          </Empty>
        ) : (
          <>
            {/* Phone: cards */}
            <ul className="divide-y md:hidden">
              {members.map((m) => (
                <li key={m.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    {who(m)}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-12 text-sm">
                      <span>{rolesText(m.roles)}{m.salespersonName && <span className="text-muted-foreground"> · {m.salespersonName}</span>}</span>
                      <Badge label={STATUS_LABEL[m.status]} tone={STATUS_TONE[m.status]} />
                    </div>
                    <div className="pl-12 text-xs text-muted-foreground">
                      {m.status === "invited"
                        ? m.linkExpiresAt
                          ? `link valid until ${fmtWhen(m.linkExpiresAt)}`
                          : <span className="text-amber-700">link expired</span>
                        : `Last sign-in: ${fmtWhen(m.lastLoginAt)}`}
                    </div>
                  </div>
                  {actions(m)}
                </li>
              ))}
            </ul>

            {/* Desktop: table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Last sign-in</th>
                    <th className="w-12 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id}>
                      <td>{who(m)}</td>
                      <td>{roleText(m)}</td>
                      <td>
                        <StatusCell m={m} />
                      </td>
                      <td className="text-muted-foreground">{fmtWhen(m.lastLoginAt)}</td>
                      <td className="text-right">{actions(m)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <UserForm
        key={form?.edit?.id ?? "new"}
        state={form}
        salespeople={salespeople}
        isSelf={form?.edit?.id === meId}
        onClose={() => setForm(null)}
        onSaved={(r) => {
          setForm(null);
          router.refresh();
          if (r.path) showLink(r);
        }}
      />

      <ShareLink link={link} onClose={() => setLink(null)} />

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.what === "revoke" ? "Remove this invite?" : "Disable this login?"}
        confirmLabel={confirm?.what === "revoke" ? "Remove" : "Disable"}
        pending={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const c = confirm!;
          setConfirm(null);
          if (c.what === "revoke") run(c.m.id, () => revokeInviteAction(c.m.id), `Invite for ${c.m.name} removed`);
          else run(c.m.id, () => setActiveAction(c.m.id, false), `${c.m.name} disabled and signed out`);
        }}
      >
        {confirm?.what === "revoke" ? (
          <>The invite for <b>{confirm.m.name}</b> stops working and the login is deleted.</>
        ) : (
          <><b>{confirm?.m.name}</b> is signed out everywhere and can no longer sign in. You can enable the login again later.</>
        )}
      </ConfirmDialog>
    </div>
  );
}

const ROLE_HINT: Record<Role, string> = {
  admin: "Full access to everything",
  salesperson: "Books orders for the shops in their areas",
  delivery: "Delivers orders and collects cash",
};

function UserForm({
  state,
  salespeople,
  isSelf,
  onClose,
  onSaved,
}: {
  state: { edit?: Member } | null;
  salespeople: Person[];
  isSelf: boolean;
  onClose: () => void;
  onSaved: (r: Ok) => void;
}) {
  const edit = state?.edit;
  const [role, setRole] = useState<Role | "">(edit?.role ?? "");
  const [employeeId, setEmployeeId] = useState(edit?.salespersonId ? String(edit.salespersonId) : "");
  const [email, setEmail] = useState(edit?.email ?? "");
  const [phone, setPhone] = useState(formatPhone(edit?.phone));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Employees of the picked role without a login yet (editing: their own employee always stays in the list).
  const choices = role
    ? salespeople.filter((p) => (p.roles.includes(role) && p.userId === null) || (edit && p.id === edit.salespersonId))
    : [];
  const picked = salespeople.find((p) => String(p.id) === employeeId);
  const pickEmployee = (id: string) => {
    setEmployeeId(id);
    // A new login starts with the employee's phone from Setup → Employees.
    const p = salespeople.find((x) => String(x.id) === id)?.phone;
    if (!edit && p && !phone.trim()) setPhone(p);
  };
  const pickRole = (r: Role) => {
    setRole(r);
    // Keep the employee only if it still fits the new role.
    if (picked && !(picked.roles.includes(r) || (edit && picked.id === edit.salespersonId))) setEmployeeId("");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!role) return setError("Pick a role first.");
    if (!employeeId) return setError("Pick the employee this login is for.");
    if (!email.trim() && !phone.trim()) return setError("Enter an email or a phone number.");
    start(async () => {
      const salespersonId = Number(employeeId);
      const r = edit ? await updateUserAction(edit.id, { role, salespersonId, email, phone }) : await inviteUserAction({ role, salespersonId, email, phone });
      const name = picked?.name ?? "Login";
      if (r.ok) {
        if (!edit) toast.success(`${name} added`, { description: "Share the one-time link so they can set a password." });
        else if (edit.role !== role) toast.success(`${name} is now ${ROLE_LABEL[role].toLowerCase()}`);
        else toast.success(`${name} updated`);
        onSaved(r);
      } else {
        setError(r.error);
        toast.error(r.error);
      }
    });
  };

  return (
    <Modal open={!!state} onClose={onClose} title={edit ? `Edit ${edit.name}` : "Add login"} subtitle={edit ? loginOf(edit) : undefined}>
      <form onSubmit={submit} className="space-y-5">
        <FormAlert>{error}</FormAlert>

        {/* 1. Role */}
        <fieldset disabled={isSelf}>
          <legend className="label">
            <span className="mr-1.5 inline-flex size-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">1</span>
            Role
          </legend>
          <div role="radiogroup" aria-label="Role" className="grid gap-2 sm:grid-cols-3">
            {ROLES.map((x) => {
              const on = role === x;
              return (
                <button
                  key={x}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => pickRole(x)}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 text-left transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-60",
                    on ? "border-sky-500 bg-sky-50 ring-2 ring-sky-500/20" : "bg-card hover:border-sky-300 hover:bg-muted/40",
                  )}
                >
                  <div className={cn("text-sm font-semibold", on ? "text-sky-800" : "text-foreground")}>{ROLE_LABEL[x]}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{ROLE_HINT[x]}</div>
                </button>
              );
            })}
          </div>
          {isSelf && <p className="mt-1.5 text-xs text-muted-foreground">You can&apos;t change your own role.</p>}
        </fieldset>

        {/* 2. Employee of that role */}
        <div className={cn("transition-opacity duration-200", !role && "pointer-events-none opacity-50")}>
          <label htmlFor="u-emp" className="label">
            <span className="mr-1.5 inline-flex size-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">2</span>
            Employee
          </label>
          <select id="u-emp" className="input" value={employeeId} disabled={!role} onChange={(e) => pickEmployee(e.target.value)}>
            <option value="">{role ? (choices.length ? `Pick ${ROLE_LABEL[role].toLowerCase()}…` : "No one available") : "Pick a role first"}</option>
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.active ? "" : " (inactive)"}
              </option>
            ))}
          </select>
          {role && choices.length === 0 && (
            <p className="mt-1.5 text-xs text-amber-700 animate-in fade-in-0">
              Every {ROLE_LABEL[role].toLowerCase()} already has a login, or none is set up yet.{" "}
              <Link className="font-medium text-sky-700 underline-offset-4 hover:underline" href="/masters/salespersons?new=1">
                Add an employee
              </Link>
            </p>
          )}
          {edit && picked && !picked.roles.includes(role as Role) && (
            <p className="mt-1.5 text-xs text-muted-foreground">{picked.name}&apos;s role in Employees changes to {ROLE_LABEL[role as Role].toLowerCase()} too.</p>
          )}
        </div>

        {/* 3. Login: email and/or phone */}
        <div className={cn("grid gap-3 transition-opacity duration-200 sm:grid-cols-2", !edit && !employeeId && "opacity-50")}>
          <div>
            <label htmlFor="u-phone" className="label">
              <span className="mr-1.5 inline-flex size-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">3</span>
              Phone
            </label>
            <input id="u-phone" type="tel" inputMode="tel" autoComplete="off" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300 1234567" />
          </div>
          <div>
            <label htmlFor="u-email" className="label">
              Email
            </label>
            <input id="u-email" type="email" autoComplete="off" className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@business.com" />
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <PendingButton pending={pending} pendingLabel="Saving…">{edit ? "Save" : "Create & get link"}</PendingButton>
        </div>
      </form>
    </Modal>
  );
}

/** The one-time link, with copy + WhatsApp share. Shown once: only a hash is kept on the server. */
function ShareLink({ link, onClose }: { link: Link | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  if (!link) return null;
  const invite = link.kind === "invite";
  const text = invite
    ? `Hi ${link.name}, you have been added to Bayyan. Open this link to set your password and sign in: ${link.url}`
    : `Hi ${link.name}, open this link to set a new Bayyan password: ${link.url}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      toast.success("Link copied", { description: `Send it to ${link.name}.` });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the link is selectable in the box */
      toast.error("Could not copy. Select the link and copy it by hand.");
    }
  };
  return (
    <Modal open onClose={onClose} title={invite ? `Invite link for ${link.name}` : `Password reset link for ${link.name}`} subtitle={`Works once, valid until ${fmtWhen(link.expiresAt)}`}>
      <div className="space-y-4">
        <input readOnly value={link.url} onFocus={(e) => e.target.select()} className="input bg-muted/50 font-mono text-xs" aria-label="One-time link" />
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className="btn-primary" onClick={copy}>
            {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
            {copied ? "Copied" : "Copy link"}
          </button>
          <a
            className="btn"
            target="_blank"
            rel="noopener noreferrer"
            href={`https://wa.me/${link.phone ? link.phone.replace(/\D/g, "") : ""}?text=${encodeURIComponent(text)}`}
            onClick={() => toast.success("Opening WhatsApp…")}
          >
            <MessageCircleIcon className="text-emerald-600" aria-hidden />
            Share on WhatsApp
          </a>
        </div>
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
          <ShieldAlertIcon className="mt-px size-4 shrink-0" aria-hidden />
          <span>
            Send this only to {link.name}. Anyone with the link can set the password. It is not shown again, but you can make a new one any time (the old one stops working).
          </span>
        </p>
      </div>
    </Modal>
  );
}
