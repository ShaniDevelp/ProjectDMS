"use client";

import { useState, useTransition, type FormEvent } from "react";
import { changePasswordAction } from "@/app/auth-actions";
import { toast } from "@/lib/toast";
import { FormAlert, PendingButton } from "./FormBits";
import { PasswordInput } from "./PasswordInput";

export function ChangePasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next !== again) {
      toast.error("New passwords do not match");
      return setMsg({ ok: false, text: "New passwords do not match" });
    }
    setMsg(null);
    start(async () => {
      const res = await changePasswordAction(current, next);
      if (res.ok) {
        setMsg({ ok: true, text: "Password changed. Other devices have been signed out." });
        toast.success("Password changed", { description: "Other devices have been signed out." });
        setCurrent("");
        setNext("");
        setAgain("");
      } else {
        setMsg({ ok: false, text: res.error });
        toast.error(res.error);
      }
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <FormAlert ok={msg?.ok}>{msg?.text}</FormAlert>
      <div>
        <label htmlFor="current" className="label">Current password</label>
        <PasswordInput id="current" value={current} onChange={setCurrent} autoComplete="current-password" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="next" className="label">New password</label>
          <PasswordInput id="next" value={next} onChange={setNext} autoComplete="new-password" placeholder="At least 8 characters" />
        </div>
        <div>
          <label htmlFor="again" className="label">Repeat new password</label>
          <PasswordInput id="again" value={again} onChange={setAgain} autoComplete="new-password" />
        </div>
      </div>
      <div className="flex justify-end pt-1">
        <PendingButton pending={pending} pendingLabel="Saving…">Change password</PendingButton>
      </div>
    </form>
  );
}
