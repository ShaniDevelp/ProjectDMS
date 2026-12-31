"use client";

import {
  CheckIcon,
  CopyIcon,
  KeyRoundIcon,
  Link2Icon,
  Loader2Icon,
  LogInIcon,
  MessageCircleIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PowerIcon,
  SearchIcon,
  ShieldAlertIcon,
  StoreIcon,
  Trash2Icon,
  TrendingUpIcon,
  UserPlusIcon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type FormEvent } from "react";
import { deletePersonAction, deletePersonPreviewAction, type DeletePreview, newLinkAction, revokeInviteAction, savePersonAction, setActiveAction, type TeamResult } from "@/app/team-actions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { fmtMoney } from "@/lib/docs-meta";
import { formatPhone as fmtNormalized, normalizePhone } from "@/lib/phone";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "./ConfirmDialog";
import { FormAlert, PendingButton } from "./FormBits";
import { areaOptions } from "./MasterForm";
import { Modal } from "./Modal";
import { MultiSelect } from "./MultiSelect";
import { Badge, Card, Empty } from "./ui";

type LoginStatus = "invited" | "active" | "disabled";

export type Person = {
  key: string;
  employeeId: number | null;
  userId: number | null;
  name: string;
  phone: string | null;
  roles: Role[];
  territoryIds: number[];
  areas: string | null;
  active: boolean;
  customerCount: number;
  salesMonth: number;
  owed: number;
  login: { status: LoginStatus; email: string | null; phone: string | null; lastLoginAt: string | null; linkExpiresAt: string | null } | null;
};
type Area = { id: number; name: string; parent_id: number | null };
export type ShareableLink = { url: string; kind: "invite" | "reset"; name: string; expiresAt: string; phone: string | null };
type Ok = Extract<TeamResult, { ok: true }>;

const ROLES: Role[] = ["admin", "owner", "salesperson", "delivery"];
const ROLE_TONE = { admin: "blue", owner: "red", salesperson: "green", delivery: "amber" } as const;
const FILTERS = [
  { key: "all", label: "All" },
  { key: "admin", label: "Administrators" },
  { key: "owner", label: "Owner" },
  { key: "salesperson", label: "Salespeople" },
  { key: "delivery", label: "Riders" },
  { key: "nologin", label: "No login" },
  { key: "invited", label: "Invite pending" },
  { key: "inactive", label: "Inactive" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

const fmtWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Never");
const isRep = (p: Person) => p.roles.includes("salesperson");
/** "0300-1111111" and "+923001111111" both show as "0300 1111111"; anything else as typed. */
const formatPhone = (p: string | null | undefined) => (p ? fmtNormalized(normalizePhone(p) ?? p) : "");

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

function RoleBadges({ roles }: { roles: Role[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {roles.map((r) => (
        <Badge key={r} label={ROLE_LABEL[r]} tone={ROLE_TONE[r]} />
      ))}
    </div>
  );
}

/** Login column: status plus the one detail that matters for it. */
function LoginCell({ p, onGive }: { p: Person; onGive: () => void }) {
  const l = p.login;
  if (!l)
    return p.active ? (
      <button type="button" className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 hover:underline" onClick={onGive}>
        <LogInIcon className="size-3.5" aria-hidden />
        Give login
      </button>
    ) : (
      <span className="text-xs text-muted-foreground">—</span>
    );
  const id = [l.email, formatPhone(l.phone)].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0">
      {l.status === "active" && <Badge label="Can sign in" tone="green" />}
      {l.status === "invited" && <Badge label={l.linkExpiresAt ? "Invite pending" : "Invite expired"} tone="amber" />}
      {l.status === "disabled" && <Badge label="Sign-in off" tone="gray" />}
      <div className="mt-1 truncate text-xs text-muted-foreground">{id}</div>
      {l.status === "active" && <div className="text-xs text-muted-foreground">Last sign-in {fmtWhen(l.lastLoginAt)}</div>}
    </div>
  );
}

export function TeamHub({ meId, people, areas }: { meId: number; people: Person[]; areas: Area[] }) {
  const router = useRouter();
  const [form, setForm] = useState<{ edit?: Person; giveLogin?: boolean } | null>(null);
  const [link, setLink] = useState<ShareableLink | null>(null);
  const [confirm, setConfirm] = useState<{ p: Person; what: "disable" | "revoke" | "delete" } | null>(null);
  const [preview, setPreview] = useState<Extract<DeletePreview, { ok: true }> | null>(null);
  const askDelete = (p: Person) => {
    setPreview(null);
    setConfirm({ p, what: "delete" });
    deletePersonPreviewAction(p.employeeId, p.userId).then((r) => (r.ok ? setPreview(r) : toast.error(r.error)));
  };
  const [needle, setNeedle] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const counts = useMemo(() => {
    const active = people.filter((p) => p.active);
    return {
      all: people.length,
      admin: active.filter((p) => p.roles.includes("admin")).length,
      owner: active.filter((p) => p.roles.includes("owner")).length,
      salesperson: active.filter(isRep).length,
      delivery: active.filter((p) => p.roles.includes("delivery")).length,
      nologin: active.filter((p) => !p.login).length,
      invited: people.filter((p) => p.login?.status === "invited").length,
      inactive: people.filter((p) => !p.active).length,
    } satisfies Record<FilterKey, number>;
  }, [people]);

  const shown = useMemo(() => {
    const q = needle.trim().toLowerCase();
    return people.filter((p) => {
      const ok =
        filter === "all"
          ? true
          : filter === "nologin"
            ? p.active && !p.login
            : filter === "invited"
              ? p.login?.status === "invited"
              : filter === "inactive"
                ? !p.active
                : p.active && p.roles.includes(filter);
      if (!ok) return false;
      if (!q) return true;
      return [p.name, p.phone, formatPhone(p.phone), p.login?.email, p.areas].some((x) => x?.toLowerCase().includes(q));
    });
  }, [people, needle, filter]);

  const showLink = (r: Ok) => {
    if (!r.path) return;
    setLink({ url: `${window.location.origin}${r.path}`, kind: r.kind ?? "invite", name: r.name ?? "", expiresAt: r.expiresAt ?? "", phone: r.phone ?? null });
  };

  const run = (p: Person, fn: () => Promise<TeamResult | { ok: true } | { ok: false; error: string }>, success: string, then?: (r: Ok) => void) => {
    setBusyKey(p.key);
    start(async () => {
      const r = await fn();
      setBusyKey(null);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(success);
      then?.(r as Ok);
      router.refresh();
    });
  };

  const actions = (p: Person) => {
    const me = p.userId === meId;
    const busy = pending && busyKey === p.key;
    const l = p.login;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={pending}
          aria-label={`Actions for ${p.name}`}
          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 data-[state=open]:bg-accent data-[state=open]:text-foreground"
        >
          {busy ? <Loader2Icon className="size-4 animate-spin" /> : <MoreHorizontalIcon className="size-4" />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={() => setForm({ edit: p })}>
            <PencilIcon />
            Edit
          </DropdownMenuItem>
          {!l && p.active && (
            <DropdownMenuItem onSelect={() => setForm({ edit: p, giveLogin: true })}>
              <LogInIcon />
              Give login
            </DropdownMenuItem>
          )}
          {l?.status === "invited" && (
            <DropdownMenuItem onSelect={() => run(p, () => newLinkAction(p.userId!), `New invite link for ${p.name}`, showLink)}>
              <Link2Icon />
              New invite link
            </DropdownMenuItem>
          )}
          {l?.status === "active" && !me && (
            <DropdownMenuItem onSelect={() => run(p, () => newLinkAction(p.userId!), `Password reset link for ${p.name}`, showLink)}>
              <KeyRoundIcon />
              Reset password
            </DropdownMenuItem>
          )}
          {l?.status === "disabled" && p.active && (
            <DropdownMenuItem onSelect={() => run(p, () => setActiveAction(p.userId!, true), `${p.name} can sign in again`)}>
              <PowerIcon />
              Turn sign-in on
            </DropdownMenuItem>
          )}
          {isRep(p) && p.employeeId && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href={`/masters/customers?rep=${p.employeeId}`}>
                  <StoreIcon />
                  Their shops
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/reports/sales?rep=${p.employeeId}`}>
                  <TrendingUpIcon />
                  Their sales
                </Link>
              </DropdownMenuItem>
            </>
          )}
          {!me && <DropdownMenuSeparator />}
          {l?.status === "invited" && (
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ p, what: "revoke" })}>
              <Trash2Icon />
              Cancel invite
            </DropdownMenuItem>
          )}
          {l?.status === "active" && !me && (
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ p, what: "disable" })}>
              <ShieldAlertIcon />
              Turn sign-in off
            </DropdownMenuItem>
          )}
          {!me && (
            <DropdownMenuItem variant="destructive" onSelect={() => askDelete(p)}>
              <Trash2Icon />
              Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const who = (p: Person) => (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar name={p.name} muted={!p.active} />
      <div className="min-w-0">
        <div className={cn("flex items-center gap-1.5 truncate font-medium", !p.active && "text-muted-foreground")}>
          <button type="button" className="truncate text-left hover:underline" onClick={() => setForm({ edit: p })}>
            {p.name}
          </button>
          {p.userId === meId && <span className="text-xs font-normal text-muted-foreground">(you)</span>}
          {!p.active && <Badge label="Inactive" tone="gray" />}
        </div>
        <div className="truncate text-xs text-muted-foreground">{formatPhone(p.phone) || "No phone"}</div>
      </div>
    </div>
  );

  const areasCell = (p: Person) =>
    !isRep(p) ? (
      <span className="text-muted-foreground">—</span>
    ) : p.areas ? (
      <span className="text-sm">{p.areas}</span>
    ) : (
      <button type="button" className="text-xs font-medium text-amber-700 hover:underline" onClick={() => setForm({ edit: p })}>
        Add areas
      </button>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Team</h1>
        <button type="button" className="btn-primary" onClick={() => setForm({})}>
          <UserPlusIcon aria-hidden />
          Add person
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative sm:w-72">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <span className="sr-only">Search</span>
          <input type="search" className="input pl-9" placeholder="Name, phone, email or area" value={needle} onChange={(e) => setNeedle(e.target.value)} />
        </label>
        <div role="tablist" aria-label="Filter" className="flex gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {FILTERS.map((f) => {
            const n = counts[f.key];
            if (f.key !== "all" && n === 0 && filter !== f.key) return null;
            const warn = (f.key === "nologin" || f.key === "invited") && n > 0;
            return (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors",
                  filter === f.key ? "border-sky-500 bg-sky-50 font-medium text-sky-800" : "bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                {f.label}
                <span className={cn("rounded-full px-1.5 text-xs tabular-nums", filter === f.key ? "bg-sky-100" : warn ? "bg-amber-100 text-amber-800" : "bg-muted")}>{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      <Card>
        {shown.length === 0 ? (
          <Empty>
            <UsersIcon className="mx-auto mb-2 size-8 text-muted-foreground/60" aria-hidden />
            {people.length === 0 ? "No one on the team yet." : "No one matches."}
          </Empty>
        ) : (
          <>
            {/* Phone: cards */}
            <ul className="divide-y md:hidden">
              {shown.map((p) => (
                <li key={p.key} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    {who(p)}
                    <div className="space-y-2 pl-12">
                      <RoleBadges roles={p.roles} />
                      {isRep(p) && <div className="text-sm">{areasCell(p)}</div>}
                      <LoginCell p={p} onGive={() => setForm({ edit: p, giveLogin: true })} />
                    </div>
                  </div>
                  {actions(p)}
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
                    <th>Areas</th>
                    <th>Login</th>
                    <th className="text-right">Shops</th>
                    <th className="text-right">Sales this month</th>
                    <th className="w-12 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => (
                    <tr key={p.key} className={cn(!p.active && "opacity-70")}>
                      <td>{who(p)}</td>
                      <td>
                        <RoleBadges roles={p.roles} />
                      </td>
                      <td className="max-w-56">{areasCell(p)}</td>
                      <td className="max-w-64">
                        <LoginCell p={p} onGive={() => setForm({ edit: p, giveLogin: true })} />
                      </td>
                      <td className="text-right tabular-nums">
                        {isRep(p) && p.employeeId ? (
                          p.customerCount ? (
                            <Link className="font-medium text-sky-700 hover:underline" href={`/masters/customers?rep=${p.employeeId}`}>
                              {p.customerCount}
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">0</span>
                          )
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="text-right tabular-nums">
                        {isRep(p) && p.salesMonth ? fmtMoney(p.salesMonth) : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="text-right">{actions(p)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <PersonForm
        key={form ? `${form.edit?.key ?? "new"}-${form.giveLogin ? 1 : 0}` : "closed"}
        state={form}
        areas={areas}
        meId={meId}
        ownerKey={people.find((p) => p.roles.includes("owner") && p.login && p.login.status !== "disabled")?.key ?? null}
        onClose={() => setForm(null)}
        onSaved={(r, name) => {
          setForm(null);
          router.refresh();
          if (r.path) {
            toast.success(`${name} can now get their login`);
            showLink(r);
          } else toast.success(`${name} saved`);
        }}
      />

      <ShareLink link={link} onClose={() => setLink(null)} />

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.what === "revoke" ? "Cancel this invite?" : confirm?.what === "delete" ? `Delete ${confirm.p.name}?` : "Turn sign-in off?"}
        confirmLabel={confirm?.what === "revoke" ? "Cancel invite" : confirm?.what === "delete" ? "Delete" : "Turn off"}
        pending={pending || (confirm?.what === "delete" && !preview)}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const c = confirm!;
          setConfirm(null);
          if (c.what === "revoke") run(c.p, () => revokeInviteAction(c.p.userId!), `Invite for ${c.p.name} cancelled`);
          else if (c.what === "delete") run(c.p, () => deletePersonAction(c.p.employeeId, c.p.userId, c.p.name), `${c.p.name} deleted`);
          else run(c.p, () => setActiveAction(c.p.userId!, false), `${c.p.name} signed out and can't sign in`);
        }}
      >
        {confirm?.what === "revoke" ? (
          <>The invite link for <b>{confirm.p.name}</b> stops working.</>
        ) : confirm?.what === "delete" ? (
          <DeleteWarning name={confirm.p.name} preview={preview} />
        ) : (
          <><b>{confirm?.p.name}</b> is signed out everywhere and can no longer sign in.</>
        )}
      </ConfirmDialog>
    </div>
  );
}

/** What a delete takes with it. Shown before the person is deleted for good. */
function DeleteWarning({ name, preview }: { name: string; preview: Extract<DeletePreview, { ok: true }> | null }) {
  if (!preview) return <>Checking what <b>{name}</b> is linked to…</>;
  const parts = (
    [
      [preview.orders, "order", "orders"],
      [preview.invoices, "bill", "bills"],
      [preview.returns, "return", "returns"],
      [preview.receipts, "payment received", "payments received"],
      [preview.deliveries, "delivery", "deliveries"],
    ] as [number, string, string][]
  ).filter(([n]) => n > 0);
  if (!parts.length) return <><b>{name}</b> and their login are deleted.</>;
  return (
    <div className="space-y-2.5">
      <p>
        <b>{name}</b>, their login and everything linked to them are deleted:
      </p>
      <ul className="list-inside list-disc">
        {parts.map(([n, one, many]) => (
          <li key={one}>
            <b className="tabular-nums">{n}</b> {n === 1 ? one : many}
          </li>
        ))}
      </ul>
      <p className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-red-900">
        <ShieldAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>Stock, shop balances and sales reports change. This can’t be undone.</span>
      </p>
      {preview.shops > 0 && <p className="text-muted-foreground">{preview.shops} shops stay, without a salesperson.</p>}
    </div>
  );
}

/** Add or edit a person: who they are, what they do, and whether they can sign in. */
function PersonForm({
  state,
  areas,
  meId,
  ownerKey,
  onClose,
  onSaved,
}: {
  state: { edit?: Person; giveLogin?: boolean } | null;
  areas: Area[];
  meId: number;
  /** The person who already holds the one owner login, if any. */
  ownerKey: string | null;
  onClose: () => void;
  onSaved: (r: Ok, name: string) => void;
}) {
  const edit = state?.edit;
  const isSelf = !!edit && edit.userId === meId;
  const [name, setName] = useState(edit?.name ?? "");
  const [phone, setPhone] = useState(formatPhone(edit?.phone ?? edit?.login?.phone));
  const [roles, setRoles] = useState<Role[]>(edit?.roles ?? []);
  const [territoryIds, setTerritoryIds] = useState<string[]>((edit?.territoryIds ?? []).map(String));
  const [active, setActive] = useState(edit?.active ?? true);
  const [canSignIn, setCanSignIn] = useState(state?.giveLogin || (!!edit?.login && edit.login.status !== "disabled"));
  const [email, setEmail] = useState(edit?.login?.email ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const toggleRole = (r: Role) => {
    if (isSelf && r === "admin") return;
    if (r === "owner" && ownerKey && ownerKey !== edit?.key) return;
    setRoles((cur) => {
      if (cur.includes(r)) return cur.filter((x) => x !== r);
      // Administrator and owner each stand alone; salesperson and rider can be combined.
      return r === "admin" || r === "owner" ? [r] : [...cur.filter((x) => x !== "admin" && x !== "owner"), r];
    });
  };

  const newLogin = canSignIn && active && !edit?.login;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Enter a name.");
    if (!roles.length) return setError("Pick a role.");
    if (canSignIn && active && !phone.trim() && !email.trim()) return setError("Enter a phone number or an email to sign in with.");
    start(async () => {
      const r = await savePersonAction({
        employeeId: edit?.employeeId ?? null,
        userId: edit?.userId ?? null,
        name,
        phone,
        roles,
        territoryIds: roles.includes("salesperson") ? territoryIds.map(Number) : [],
        active,
        canSignIn,
        email,
      });
      if (r.ok) onSaved(r, name.trim());
      else setError(r.error);
    });
  };

  const step = (n: number) => (
    <span className="mr-1.5 inline-flex size-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">{n}</span>
  );

  return (
    <Modal open={!!state} onClose={onClose} title={edit ? `Edit ${edit.name}` : "Add person"}>
      <form onSubmit={submit} className="space-y-6">
        <FormAlert>{error}</FormAlert>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="p-name" className="label flex min-h-5 items-center">
              {step(1)}
              Name
            </label>
            <input id="p-name" className="input" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="p-phone" className="label flex min-h-5 items-center">
              Phone
            </label>
            <input id="p-phone" type="tel" inputMode="tel" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300 1234567" autoComplete="off" />
          </div>
        </div>

        <fieldset>
          <legend className="label">
            {step(2)}
            Role
          </legend>
          <div role="group" aria-label="Role" className="grid grid-cols-2 gap-2">
            {ROLES.map((r) => {
              const on = roles.includes(r);
              const locked = (isSelf && r === "admin") || (r === "owner" && !!ownerKey && ownerKey !== edit?.key);
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  disabled={locked}
                  onClick={() => toggleRole(r)}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition-all duration-150 disabled:cursor-not-allowed",
                    !on && "disabled:opacity-50",
                    on ? "border-sky-500 bg-sky-50 text-sky-800 ring-2 ring-sky-500/20" : "bg-card text-foreground hover:border-sky-300 hover:bg-muted/40",
                  )}
                >
                  <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-full border", on ? "border-sky-600 bg-sky-600 text-white" : "border-input")}>
                    {on && <CheckIcon className="size-3" aria-hidden />}
                  </span>
                  <span className="min-w-0 truncate">{ROLE_LABEL[r]}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {roles.includes("salesperson") && (
          <div className="animate-in fade-in-0">
            <span className="label">Areas they cover</span>
            <MultiSelect
              name="territoryIds"
              options={areaOptions(areas)}
              defaultValue={territoryIds}
              allLabel={areas.length ? "Pick areas" : "Add areas in Setup → Areas first"}
              onChange={setTerritoryIds}
              emptyMeansNone
            />
          </div>
        )}

        <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
          <label className="flex items-center justify-between gap-3">
            <span className="flex items-center text-sm font-semibold">
              {step(3)}
              Can sign in
            </span>
            <Switch checked={canSignIn && active} disabled={isSelf || !active} onCheckedChange={setCanSignIn} aria-label="Can sign in" />
          </label>
          {canSignIn && active && (
            <div className="grid gap-3 animate-in fade-in-0 sm:grid-cols-2">
              <div>
                <span className="label flex min-h-5 items-center">Phone</span>
                <div className={cn("input flex items-center bg-muted/50", !phone.trim() && "text-muted-foreground")}>{phone.trim() || "—"}</div>
              </div>
              <div>
                <label htmlFor="p-email" className="label flex min-h-5 items-center">
                  Email
                </label>
                <input id="p-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@business.com" autoComplete="off" />
              </div>
            </div>
          )}
        </div>

        {edit && (
          <label className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3">
            <span className="text-sm font-semibold">Active</span>
            <Switch checked={active} disabled={isSelf} onCheckedChange={setActive} aria-label="Active" />
          </label>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <PendingButton pending={pending} pendingLabel="Saving…">
            {newLogin ? (edit ? "Save & get link" : "Add & get link") : edit ? "Save" : "Add"}
          </PendingButton>
        </div>
      </form>
    </Modal>
  );
}

/** The one-time link, with copy + WhatsApp share. Shown once: only a hash is kept on the server. */
export function ShareLink({ link, onClose }: { link: ShareableLink | null; onClose: () => void }) {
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
      toast.error("Could not copy. Select the link and copy it by hand.");
    }
  };
  return (
    <Modal open onClose={onClose} title={invite ? `Invite link for ${link.name}` : `Password reset link for ${link.name}`} subtitle={`Works once, valid until ${fmtWhen(link.expiresAt)}`}>
      <div className="space-y-4">
        <input readOnly value={link.url} onFocus={(e) => e.target.select()} className="input bg-muted/50 font-mono text-xs" aria-label="One-time link" />
        <div className="grid gap-2 sm:grid-cols-2">
          <a
            className="btn-primary"
            target="_blank"
            rel="noopener noreferrer"
            href={`https://wa.me/${link.phone ? link.phone.replace(/\D/g, "") : ""}?text=${encodeURIComponent(text)}`}
            onClick={() => toast.success("Opening WhatsApp…")}
          >
            <MessageCircleIcon aria-hidden />
            Send on WhatsApp
          </a>
          <button type="button" className="btn" onClick={copy}>
            {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
          <ShieldAlertIcon className="mt-px size-4 shrink-0" aria-hidden />
          <span>Send this only to {link.name}. Anyone with the link can set the password.</span>
        </p>
      </div>
    </Modal>
  );
}
