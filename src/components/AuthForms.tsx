"use client";

import { useState, useTransition, type FormEvent } from "react";
import { acceptLinkAction, loginAction, signUpAction, type AuthResult } from "@/app/auth-actions";
import { PasswordInput } from "./PasswordInput";

/** Full page load after sign-in so the layout re-renders with the new session. */
const go = (to: string) => window.location.assign(to);

function useSubmit(run: () => Promise<AuthResult>, onOk: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await run();
      if (res.ok) onOk();
      else setError(res.error);
    });
  };
  return { error, pending, submit };
}

const ErrorBox = ({ error }: { error: string | null }) =>
  error ? (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      {error}
    </p>
  ) : null;

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { error, pending, submit } = useSubmit(() => loginAction({ email, password }), () => go(next));
  return (
    <form onSubmit={submit} className="space-y-4">
      <ErrorBox error={error} />
      <div>
        <label htmlFor="email" className="label">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
      </div>
      <div>
        <label htmlFor="password" className="label">Password</label>
        <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="current-password" />
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full">{pending ? "Signing in…" : "Sign in"}</button>
      <p className="text-center text-xs text-slate-500">Forgot your password? Ask your administrator for a reset link.</p>
    </form>
  );
}

export function SignUpForm() {
  const [f, setF] = useState({ distributorName: "", name: "", email: "", password: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const { error, pending, submit } = useSubmit(() => signUpAction(f), () => go("/"));
  return (
    <form onSubmit={submit} className="space-y-4">
      <ErrorBox error={error} />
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
        <input id="email" type="email" required autoComplete="username" value={f.email} onChange={set("email")} className="input" />
      </div>
      <div>
        <label htmlFor="password" className="label">Password</label>
        <PasswordInput id="password" value={f.password} onChange={(v) => setF((s) => ({ ...s, password: v }))} autoComplete="new-password" placeholder="At least 8 characters" />
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full">{pending ? "Creating account…" : "Create account"}</button>
      <p className="text-center text-xs text-slate-500">You become the administrator and can add your salespeople and delivery men afterwards.</p>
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
  );
  const onSubmit = (e: FormEvent) => {
    if (password !== again) {
      e.preventDefault();
      setMismatch(true);
      return;
    }
    setMismatch(false);
    submit(e);
  };
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <ErrorBox error={mismatch ? "Passwords do not match" : error} />
      <div>
        <label htmlFor="password" className="label">New password</label>
        <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="new-password" placeholder="At least 8 characters" />
      </div>
      <div>
        <label htmlFor="again" className="label">Repeat password</label>
        <PasswordInput id="again" value={again} onChange={setAgain} autoComplete="new-password" />
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full">{pending ? "Saving…" : cta}</button>
    </form>
  );
}
