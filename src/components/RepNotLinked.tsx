import { UserRoundXIcon } from "lucide-react";

/** Shown to a salesperson login that the admin has not tied to a salesperson profile yet. */
export function RepNotLinked() {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-xl border border-amber-200 bg-amber-50 p-6 text-center shadow-xs">
      <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-amber-100 text-amber-700">
        <UserRoundXIcon className="size-5" aria-hidden />
      </span>
      <h1 className="mt-3 text-base font-semibold text-amber-900">Your login is not set up yet</h1>
      <p className="mt-1 text-sm text-amber-800">
        Your administrator needs to link your login to your salesperson profile (Team &amp; logins). Once that is done your shops and orders will appear here.
      </p>
    </div>
  );
}
