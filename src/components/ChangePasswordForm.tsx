"use client";

import { useState, useTransition, type FormEvent } from "react";
import { changePasswordAction } from "@/app/auth-actions";
import { PasswordInput } from "./PasswordInput";

export function ChangePasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next !== again) return setMsg({ ok: false, text: "New passwords do not match" });
    setMsg(null);
    start(async () => {
      const res = await changePasswordAction(current, next);
      if (res.ok) {
        setMsg({ ok: true, text: "Password changed. Other devices have been signed out." });
        setCurrent("");
        setNext("");
        setAgain("");
      } else setMsg({ ok: false, text: res.error });
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {msg && (
        <p role="status" className={`rounded-md border px-3 py-2 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800"}`}>
          {msg.text}
        </p>
      )}
      <div>
        <label htmlFor="current" className="label">Current password</label>
        <PasswordInput id="current" value={current} onChange={setCurrent} autoComplete="current-password" />
      </div>
      <div>
        <label htmlFor="next" className="label">New password</label>
        <PasswordInput id="next" value={next} onChange={setNext} autoComplete="new-password" placeholder="At least 8 characters" />
      </div>
      <div>
        <label htmlFor="again" className="label">Repeat new password</label>
        <PasswordInput id="again" value={again} onChange={setAgain} autoComplete="new-password" />
      </div>
      <button type="submit" disabled={pending} className="btn-primary">{pending ? "Saving…" : "Change password"}</button>
    </form>
  );
}
