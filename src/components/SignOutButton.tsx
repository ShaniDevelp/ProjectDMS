"use client";

import { LogOutIcon } from "lucide-react";
import { signOut } from "./UserMenu";

export function SignOutButton() {
  return (
    <button type="button" onClick={signOut} className="btn">
      <LogOutIcon aria-hidden />
      Sign out
    </button>
  );
}
