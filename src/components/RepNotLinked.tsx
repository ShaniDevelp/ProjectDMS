/** Shown to a salesperson login that the admin has not tied to a salesperson profile yet. */
export function RepNotLinked() {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
      <h1 className="text-base font-semibold text-amber-900">Your login is not set up yet</h1>
      <p className="mt-1 text-sm text-amber-800">
        Your administrator needs to link your login to your salesperson profile (Team &amp; logins). Once that is done your shops and orders will appear here.
      </p>
    </div>
  );
}
