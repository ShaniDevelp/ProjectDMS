import type { ReactNode } from "react";

/** Centered card used by the login, sign-up and invite pages. */
export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-muted/40 px-4 py-10">
      {/* Soft brand glow + dot grid behind the card */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60rem_30rem_at_50%_-10%,rgb(14_165_233/0.16),transparent_70%)]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:radial-gradient(rgb(148_163_184/0.45)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
      />
      <div className="relative w-full max-w-sm animate-in fade-in-0 slide-in-from-bottom-2 duration-500">
        <div className="mb-7 flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-sky-700 text-lg font-bold text-white shadow-lg shadow-sky-600/25 ring-1 ring-white/20">
            D
          </span>
          <span className="leading-tight">
            <span className="block text-lg font-semibold tracking-tight text-foreground">DMS</span>
            <span className="block text-xs text-muted-foreground">Distribution Management</span>
          </span>
        </div>
        <div className="rounded-2xl border bg-card p-6 text-card-foreground shadow-xl shadow-slate-900/5 sm:p-7">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <p className="mt-5 text-center text-sm text-muted-foreground">{footer}</p>}
      </div>
    </div>
  );
}
