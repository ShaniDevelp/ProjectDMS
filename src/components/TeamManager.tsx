"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { inviteUserAction, newLinkAction, revokeInviteAction, setActiveAction, updateUserAction, type TeamResult } from "@/app/team-actions";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { ConfirmDialog } from "./ConfirmDialog";
import { Modal } from "./Modal";
import { Badge, Card, Empty } from "./ui";

export type Member = {
  id: number;
  name: string;
  email: string;
  role: Role;
  status: "invited" | "active" | "disabled";
  salespersonId: number | null;
  salespersonName: string | null;
  lastLoginAt: string | null;
  linkExpiresAt: string | null;
  createdAt: string;
};
type Person = { id: number; name: string };
type Link = { url: string; kind: "invite" | "reset"; name: string; expiresAt: string };

const ROLES: Role[] = ["admin", "salesperson", "delivery"];
const STATUS_TONE = { active: "green", invited: "amber", disabled: "gray" } as const;
const STATUS_LABEL = { active: "Active", invited: "Invite pending", disabled: "Disabled" } as const;

const fmtWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Never");

export function TeamManager({ meId, members, salespeople }: { meId: number; members: Member[]; salespeople: Person[] }) {
  const router = useRouter();
  const [form, setForm] = useState<{ edit?: Member } | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  const [confirm, setConfirm] = useState<{ m: Member; what: "disable" | "revoke" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const showLink = (res: Extract<TeamResult, { ok: true }>) => {
    if (!res.path) return;
    setLink({ url: `${window.location.origin}${res.path}`, kind: res.kind ?? "invite", name: res.name ?? "", expiresAt: res.expiresAt ?? "" });
  };

  const run = (fn: () => Promise<TeamResult>, then?: (r: Extract<TeamResult, { ok: true }>) => void) => {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) return setError(r.error);
      then?.(r);
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <button type="button" className="btn-primary" onClick={() => setForm({})}>+ Add user</button>
      </div>

      <Card>
        {members.length === 0 ? (
          <Empty>No users yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Last sign-in</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const me = m.id === meId;
                  return (
                    <tr key={m.id}>
                      <td>
                        <div className="font-medium">
                          {m.name} {me && <span className="text-xs font-normal text-slate-400">(you)</span>}
                        </div>
                        <div className="text-xs text-slate-500">{m.email}</div>
                      </td>
                      <td>
                        {ROLE_LABEL[m.role]}
                        {m.salespersonName && <div className="text-xs text-slate-500">as {m.salespersonName}</div>}
                      </td>
                      <td>
                        <Badge label={STATUS_LABEL[m.status]} tone={STATUS_TONE[m.status]} />
                        {m.status === "invited" && m.linkExpiresAt && <div className="mt-0.5 text-xs text-slate-500">link valid until {fmtWhen(m.linkExpiresAt)}</div>}
                        {m.status === "invited" && !m.linkExpiresAt && <div className="mt-0.5 text-xs text-amber-700">link expired</div>}
                      </td>
                      <td className="text-slate-600">{fmtWhen(m.lastLoginAt)}</td>
                      <td>
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {m.status === "invited" && (
                            <button type="button" className="btn" disabled={pending} onClick={() => run(() => newLinkAction(m.id), showLink)}>
                              New invite link
                            </button>
                          )}
                          {m.status === "active" && !me && (
                            <button type="button" className="btn" disabled={pending} onClick={() => run(() => newLinkAction(m.id), showLink)}>
                              Reset password
                            </button>
                          )}
                          <button type="button" className="btn" disabled={pending} onClick={() => setForm({ edit: m })}>Edit</button>
                          {m.status === "invited" && (
                            <button type="button" className="btn-danger" disabled={pending} onClick={() => setConfirm({ m, what: "revoke" })}>Remove</button>
                          )}
                          {m.status === "active" && !me && (
                            <button type="button" className="btn-danger" disabled={pending} onClick={() => setConfirm({ m, what: "disable" })}>Disable</button>
                          )}
                          {m.status === "disabled" && (
                            <button type="button" className="btn" disabled={pending} onClick={() => run(() => setActiveAction(m.id, true))}>Enable</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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
          run(() => (c.what === "revoke" ? revokeInviteAction(c.m.id) : setActiveAction(c.m.id, false)));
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
  onSaved: (r: Extract<TeamResult, { ok: true }>) => void;
}) {
  const edit = state?.edit;
  const [name, setName] = useState(edit?.name ?? "");
  const [email, setEmail] = useState(edit?.email ?? "");
  const [role, setRole] = useState<Role>(edit?.role ?? "salesperson");
  const [salespersonId, setSalespersonId] = useState(edit?.salespersonId ? String(edit.salespersonId) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const sp = role === "salesperson" && salespersonId ? Number(salespersonId) : null;
      const r = edit ? await updateUserAction(edit.id, { name, role, salespersonId: sp }) : await inviteUserAction({ name, email, role, salespersonId: sp });
      if (r.ok) onSaved(r);
      else setError(r.error);
    });
  };

  return (
    <Modal open={!!state} onClose={onClose} title={edit ? `Edit ${edit.name}` : "Add user"} subtitle={edit ? edit.email : "They get a one-time link to set their own password."}>
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        <div>
          <label htmlFor="u-name" className="label">Full name</label>
          <input id="u-name" className="input" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {!edit && (
          <div>
            <label htmlFor="u-email" className="label">Email (their login)</label>
            <input id="u-email" type="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        )}
        <div>
          <label htmlFor="u-role" className="label">Role</label>
          <select id="u-role" className="input" value={role} disabled={isSelf} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>{ROLE_LABEL[r]}</option>
            ))}
          </select>
          {role !== "admin" && <p className="mt-1 text-xs text-slate-500">Their screens are being built. They can sign in now but will see a “not available yet” page.</p>}
        </div>
        {role === "salesperson" && (
          <div>
            <label htmlFor="u-sp" className="label">Linked salesperson record (optional)</label>
            <select id="u-sp" className="input" value={salespersonId} onChange={(e) => setSalespersonId(e.target.value)}>
              <option value="">Not linked</option>
              {salespeople.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={pending}>{pending ? "Saving…" : edit ? "Save" : "Create & get link"}</button>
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
    ? `Hi ${link.name}, you have been added to DMS. Open this link to set your password and sign in: ${link.url}`
    : `Hi ${link.name}, open this link to set a new DMS password: ${link.url}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the link is selectable in the box */
    }
  };
  return (
    <Modal open onClose={onClose} title={invite ? `Invite link for ${link.name}` : `Password reset link for ${link.name}`} subtitle={`Works once, valid until ${fmtWhen(link.expiresAt)}`}>
      <div className="space-y-4">
        <input readOnly value={link.url} onFocus={(e) => e.target.select()} className="input font-mono text-xs" aria-label="One-time link" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={copy}>{copied ? "Copied ✓" : "Copy link"}</button>
          <a className="btn" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(text)}`}>Share on WhatsApp</a>
        </div>
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Send this only to {link.name}. Anyone with the link can set the password. It is not shown again, but you can make a new one any time (the old one stops working).
        </p>
      </div>
    </Modal>
  );
}
