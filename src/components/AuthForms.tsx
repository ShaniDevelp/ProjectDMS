"use client";

import { useState, useTransition, type FormEvent } from "react";
import { acceptLinkAction, loginAction, signUpAction, type AuthResult } from "@/app/auth-actions";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { toast } from "@/lib/toast";
import { FormAlert, PendingButton } from "./FormBits";
import { PasswordInput } from "./PasswordInput";

/** Full page load after sign-in so the layout re-renders with the new session. */
const go = (to: string) => window.location.assign(to);

function useSubmit(run: () => Promise<AuthResult>, onOk: () => void, okMsg: string) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await run();
      if (res.ok) {
        toast.success(okMsg);
        onOk();
      } else {
        setError(res.error);
        toast.error(res.error);
      }
    });
  };
  return { error, pending, submit };
}

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** Set when the login has more than one role: ask which one before signing in. */
  const [choose, setChoose] = useState<Role[] | null>(null);
  const [picked, setPicked] = useState<Role | null>(null);

  const send = (role?: Role) => {
    setError(null);
    setPicked(role ?? null);
    start(async () => {
      const res = await loginAction({ email, password, role });
      if (res.ok) {
        toast.success("Signed in");
        go(next === "/" ? res.home : next);
      } else if ("choose" in res) {
        setChoose(res.choose);
      } else {
        setError(res.error);
        toast.error(res.error);
      }
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };

  if (choose)
    return (
      <div className="space-y-4">
        <FormAlert>{error}</FormAlert>
        <p className="text-sm font-medium">Sign in as</p>
        <div className="grid gap-2">
          {choose.map((r) => (
            <PendingButton key={r} type="button" pending={pending && picked === r} pendingLabel="Signing in…" disabled={pending} className="h-11 w-full" onClick={() => send(r)}>
              {ROLE_LABEL[r]}
            </PendingButton>
          ))}
        </div>
        <button type="button" className="btn w-full" disabled={pending} onClick={() => setChoose(null)}>
          Back
        </button>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-4">
      <FormAlert>{error}</FormAlert>
      <div>
        <label htmlFor="email" className="label">Email or phone</label>
        <input id="email" name="email" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
      </div>
      <div>
        <label htmlFor="password" className="label">Password</label>
        <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="current-password" />
      </div>
      <PendingButton pending={pending} pendingLabel="Signing in…" className="h-10 w-full">Sign in</PendingButton>
      <p className="text-center text-xs text-muted-foreground">Forgot your password? Ask your administrator for a reset link.</p>
    </form>
  );
}

export function SignUpForm() {
  const [f, setF] = useState({ distributorName: "", name: "", email: "", password: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const { error, pending, submit } = useSubmit(() => signUpAction(f), () => go("/"), "Account created");
  return (
    <form onSubmit={submit} className="space-y-4">
      <FormAlert>{error}</FormAlert>
      <div>
        <label htmlFor="distributorName" className="label">Business name</label>
        <input id="distributorName" required autoFocus value={f.distributorName} onChange={set("distributorName")} placeholder="e.g. Al-Madina Distributors" className="input" />
      </div>
      <div>
        <label htmlFor="name" className="label">Your name</label>
        <input id="name" required autoComplete="name" value={f.name} onChange={set("name")} className="input" />
      </div>
      <div>
        <label htmlFor="email" className="label">Email</label>
        <input id="email" type="email" required autoComplete="username" value={f.email} onChange={set("email")} placeholder="you@business.com" className="input" />
      </div>
      <div>
        <label htmlFor="password" className="label">Password</label>
        <PasswordInput id="password" value={f.password} onChange={(v) => setF((s) => ({ ...s, password: v }))} autoComplete="new-password" placeholder="At least 8 characters" />
      </div>
      <PendingButton pending={pending} pendingLabel="Creating account…" className="h-10 w-full">Create account</PendingButton>
      <p className="text-center text-xs text-muted-foreground">You become the administrator and can add your salespeople and delivery men afterwards.</p>
    </form>
  );
}

/** Set a password from an invite or reset link. */
export function AcceptForm({ token, cta }: { token: string; cta: string }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const { error, pending, submit } = useSubmit(
    async () => acceptLinkAction(token, password),
    () => go("/"),
    "Password set. Signing you in…",
  );
  const onSubmit = (e: FormEvent) => {
    if (password !== again) {
      e.preventDefault();
      setMismatch(true);
      toast.error("Passwords do not match");
      return;
    }
    setMismatch(false);
    submit(e);
  };
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <FormAlert>{mismatch ? "Passwords do not match" : error}</FormAlert>
      <div>
        <label htmlFor="password" className="label">New password</label>
        <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="new-password" placeholder="At least 8 characters" />
      </div>
      <div>
        <label htmlFor="again" className="label">Repeat password</label>
        <PasswordInput id="again" value={again} onChange={setAgain} autoComplete="new-password" />
      </div>
      <PendingButton pending={pending} pendingLabel="Saving…" className="h-10 w-full">{cta}</PendingButton>
    </form>
  );
}
