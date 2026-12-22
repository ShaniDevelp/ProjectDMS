import { DownloadIcon, MapPinIcon, PackageCheckIcon, ShoppingCartIcon, TruckIcon } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { BayyanMark, BRAND } from "@/components/BayyanLogo";
import { APP_RELEASE } from "@/lib/app-release";

export const metadata: Metadata = { title: `Android app · ${BRAND}` };

/**
 * Public page to get the Android app: the APK shipped in public/downloads (src/lib/app-release.ts), or wherever
 * APK_URL points (with APK_VERSION / APK_SIZE).
 */
export default async function DownloadPage() {
  await connection(); // read the env at request time, so a new APK needs no rebuild
  const env = process.env.APK_URL?.trim();
  const url = env || APP_RELEASE.url;
  const version = (env ? process.env.APK_VERSION?.trim() : APP_RELEASE.version)?.replace(/^v/, "");
  const size = env ? process.env.APK_SIZE?.trim() : APP_RELEASE.size;
  const meta = [version && `v${version}`, size].filter(Boolean).join(" · ");

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-muted/40 px-5 py-12">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60rem_30rem_at_50%_-10%,rgb(124_99_247/0.18),transparent_70%)]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:radial-gradient(rgb(148_163_184/0.45)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
      />

      <div className="relative grid w-full max-w-5xl grid-cols-1 items-center gap-14 animate-in fade-in-0 slide-in-from-bottom-2 duration-500 lg:grid-cols-[1.1fr_1fr]">
        <div className="flex min-w-0 flex-col items-center gap-7 text-center lg:items-start lg:text-left">
          <div className="flex items-center gap-3">
            <BayyanMark size={52} className="drop-shadow-lg" />
            <span className="leading-tight">
              <span className="block text-xl font-semibold tracking-tight text-foreground">{BRAND}</span>
              <span className="block text-xs text-muted-foreground">Distribution Management</span>
            </span>
          </div>

          <h1 className="text-4xl font-bold tracking-tight text-balance text-foreground sm:text-5xl">
            {BRAND} for <span className="bg-gradient-to-r from-[#7C63F7] to-[#4D2EC9] bg-clip-text text-transparent">Android</span>
          </h1>

          <ul className="flex flex-wrap justify-center gap-2 lg:justify-start">
            {[
              { icon: ShoppingCartIcon, label: "Orders" },
              { icon: MapPinIcon, label: "Shops" },
              { icon: TruckIcon, label: "Deliveries" },
              { icon: PackageCheckIcon, label: "Stock" },
            ].map(({ icon: Icon, label }) => (
              <li key={label} className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-sm font-medium text-foreground shadow-xs">
                <Icon className="size-4 text-primary" aria-hidden />
                {label}
              </li>
            ))}
          </ul>

          <div className="flex flex-col items-center gap-2 lg:items-start">
            {url ? (
              <a
                href={url}
                download
                className="inline-flex h-14 items-center gap-3 rounded-2xl bg-gradient-to-br from-[#7C63F7] to-[#4D2EC9] px-7 text-lg font-semibold text-white shadow-xl shadow-[#4D2EC9]/30 outline-none transition hover:brightness-110 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98]"
              >
                <DownloadIcon className="size-6" aria-hidden />
                Download APK
              </a>
            ) : (
              <span className="inline-flex h-14 items-center gap-3 rounded-2xl border bg-card px-7 text-lg font-semibold text-muted-foreground">
                <DownloadIcon className="size-6" aria-hidden />
                Coming soon
              </span>
            )}
            {url && meta && <span className="text-sm text-muted-foreground tabular-nums">{meta}</span>}
          </div>
        </div>

        <PhoneMock />
      </div>
    </div>
  );
}

/** A phone showing the app's sign-in screen, drawn in CSS. */
function PhoneMock() {
  return (
    <div aria-hidden className="mx-auto hidden w-[270px] select-none sm:block">
      <div className="rotate-[4deg] rounded-[2.6rem] border-[10px] border-slate-900 bg-slate-900 shadow-2xl shadow-slate-900/30 transition-transform duration-500 hover:rotate-0">
        <div className="relative overflow-hidden rounded-[1.9rem] bg-[#f6f7fb]">
          <div className="absolute top-2 left-1/2 h-4 w-16 -translate-x-1/2 rounded-full bg-slate-900" />
          <div className="flex h-[520px] flex-col justify-center gap-4 px-6">
            <div className="flex flex-col items-center gap-2">
              <span className="flex size-14 items-center justify-center rounded-2xl bg-[#7C3AED] text-2xl font-extrabold text-white">B</span>
              <span className="text-xl font-extrabold text-slate-900">{BRAND}</span>
            </div>
            <div className="mt-3 flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-slate-700">Email</span>
              <span className="h-10 rounded-xl border border-slate-200 bg-white" />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-slate-700">Password</span>
              <span className="h-10 rounded-xl border border-slate-200 bg-white" />
            </div>
            <span className="mt-2 flex h-11 items-center justify-center rounded-xl bg-[#7C3AED] text-sm font-bold text-white">Sign in</span>
          </div>
        </div>
      </div>
    </div>
  );
}
