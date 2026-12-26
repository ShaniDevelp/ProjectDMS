import { ArrowRightIcon, ArrowUpRightIcon, BookOpenIcon, CheckIcon, PlusIcon, ShieldCheckIcon, UsersIcon, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import Link from "next/link";
import { BayyanMark, BRAND } from "@/components/BayyanLogo";
import { LandingMotion } from "@/components/landing/LandingMotion";
import { CreditVisual, DeliveryVisual, KhataVisual, LedgerCard, OrderVisual, OwnerMock, RepMock, RiderMock, StockVisual } from "@/components/landing/LandingMocks";
import { CAPABILITIES, DAY, FAQ, PLANS, ROLES, SITE, STATS, STEPS, TICKER, WHY } from "@/lib/landing-content";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display" });
const body = Figtree({ subsets: ["latin"], variable: "--font-body" });

export const metadata: Metadata = {
  metadataBase: new URL("https://www.bayyan.online"),
  alternates: { canonical: "/" },
  title: { absolute: SITE.title },
  description: SITE.description,
  openGraph: { title: SITE.title, description: SITE.description, type: "website", url: "/", siteName: SITE.name },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: SITE.name,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description: SITE.description,
      offers: PLANS.filter((p) => /^\d/.test(p.price)).map((p) => ({ "@type": "Offer", name: p.name, price: p.price.replace(/\D/g, ""), priceCurrency: "PKR" })),
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
  ],
};

const NAV = [
  ["Capabilities", "#capabilities"],
  ["The day", "#day"],
  ["Your team", "#team"],
  ["Pricing", "#pricing"],
  ["FAQ", "#faq"],
] as const;

const WHY_ICONS: Record<string, LucideIcon> = { book: BookOpenIcon, shield: ShieldCheckIcon, users: UsersIcon };
const VISUALS = [OrderVisual, CreditVisual, StockVisual, DeliveryVisual, KhataVisual];

const WRAP = "mx-auto w-full max-w-[76rem] px-6 lg:px-10";
const H2 = "display text-[2.6rem] leading-[1] text-balance sm:text-6xl";
const BTN = "inline-flex h-14 items-center justify-center gap-2.5 rounded-full px-7 text-base font-semibold outline-none transition focus-visible:ring-[3px] focus-visible:ring-iris/40 active:scale-[0.98]";
const PRIMARY = `${BTN} bg-iris text-white shadow-lg shadow-iris/25 hover:brightness-110`;
const OUTLINE = `${BTN} border border-ink/12 bg-white/60 text-ink hover:bg-white`;

function Eyebrow({ children, dark }: { children: string; dark?: boolean }) {
  return (
    <p data-reveal className={`flex items-center gap-2 text-xs font-semibold tracking-[0.16em] uppercase ${dark ? "text-white/60" : "text-ink/70"}`}>
      <span className="size-1.5 rounded-full bg-iris" />
      {children}
    </p>
  );
}

export default function WelcomePage() {
  return (
    <div className={`lp ${display.variable} ${body.variable} overflow-x-clip bg-paper text-ink`}>
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('motion-ready')" }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <LandingMotion />

      {/* ───────── Ticker + header ───────── */}
      <header data-header className="fixed inset-x-0 top-0 z-50 transition-all duration-300 [&.is-scrolled]:bg-paper/85 [&.is-scrolled]:shadow-[0_1px_0_var(--color-rule)] [&.is-scrolled]:backdrop-blur-xl">
        <div aria-hidden className="overflow-hidden bg-ink py-2 text-xs font-semibold text-white">
          <div data-marquee className="flex w-max whitespace-nowrap">
            {[0, 1].map((k) => (
              <div key={k} className="flex shrink-0">
                {TICKER.map((t) => (
                  <span key={`${k}-${t}`} className="inline-flex items-center gap-8 pr-8">
                    {t}
                    <span className="size-1 rounded-full bg-iris" />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div data-header-row className={`${WRAP} flex h-[4.5rem] items-center justify-between`}>
          <Link href="/welcome" className="flex items-center gap-2.5">
            <BayyanMark size={34} />
            <span className="display text-2xl">{BRAND}</span>
          </Link>
          <nav className="hidden items-center gap-8 text-[15px] text-ink/75 lg:flex">
            {NAV.map(([label, href]) => (
              <a key={href} href={href} className="transition hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="hidden h-11 items-center rounded-full border border-ink/12 px-5 text-sm font-semibold transition hover:bg-white sm:inline-flex">
              Sign in
            </Link>
            <Link href="/signup" data-magnetic className="inline-flex h-11 items-center rounded-full bg-iris px-5 text-sm font-semibold text-white transition hover:brightness-110">
              Start free
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* ───────── Hero ───────── */}
        <section className="relative isolate overflow-hidden pt-40 pb-20 sm:pt-44 lg:pb-28">
          <div aria-hidden className="absolute top-10 right-[-10%] -z-10 h-[34rem] w-[34rem] rounded-full bg-[radial-gradient(closest-side,rgb(108_71_245/0.16),transparent)]" />
          <div aria-hidden className="absolute bottom-0 left-[28%] -z-10 h-[22rem] w-[22rem] rounded-full bg-[radial-gradient(closest-side,rgb(255_207_92/0.22),transparent)]" />
          <div className={`${WRAP} grid items-center gap-16 lg:grid-cols-[1.2fr_1fr] lg:gap-10`}>
            <div className="relative">
              <p data-hero-in className="flex items-center gap-2 text-xs font-semibold tracking-[0.16em] uppercase">
                <span className="size-1.5 rounded-full bg-iris" />
                Built for pharma distributors in Pakistan
              </p>
              <p data-hero-in className="mt-5 text-lg text-ink/75">Pharma distribution, from company to pharmacy</p>
              <h1 data-split="hero" className="display mt-3 text-[3.3rem] leading-[0.98] sm:text-[4.4rem] lg:text-[4.6rem]">
                Every batch and every rupee, <span data-accent className="text-iris">accounted for.</span>
              </h1>
              <svg data-squiggle aria-hidden viewBox="0 0 300 14" preserveAspectRatio="none" className="pointer-events-none absolute left-0 w-[10rem] text-sun" style={{ top: 0, height: 14 }}>
                <path data-draw d="M3 9 C 30 2, 55 13, 85 7 S 140 2, 170 8 S 235 12, 297 5" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
              </svg>
              <p data-hero-in className="mt-8 max-w-[33rem] text-xl leading-relaxed text-ink/70">
                Know every batch in your godown, every rupee a pharmacy owes and every delivery on the road, from one set of books that never drifts.
              </p>
              <div data-hero-in className="mt-9 flex flex-wrap items-center gap-3">
                <Link href="/signup" data-magnetic className={PRIMARY}>
                  Start free
                  <ArrowRightIcon className="size-5" aria-hidden />
                </Link>
                <a href="#day" data-magnetic className={OUTLINE}>
                  See how a day runs
                </a>
              </div>
            </div>
            <div className="relative mx-auto w-full max-w-[32rem] lg:max-w-none">
              <LedgerCard hero />
              <div data-float className="display absolute -bottom-11 left-10 z-10 hidden rotate-[-5deg] rounded-xl bg-sun px-4 py-2.5 text-ink shadow-xl shadow-ink/10 sm:block">
                <div className="text-3xl leading-none">5 steps</div>
                <div className="mt-1 text-[11px] font-semibold tracking-wide">order to cash, all tracked</div>
              </div>
            </div>
          </div>
        </section>

        {/* ───────── Capabilities ───────── */}
        <section id="capabilities" className="scroll-mt-24 pb-24 sm:pb-32">
          <div className={WRAP}>
            <div className="grid items-end gap-6 lg:grid-cols-[1.3fr_1fr]">
              <div>
                <Eyebrow>Capabilities</Eyebrow>
                <h2 data-split className={`${H2} mt-5`}>
                  What can it run for you?
                </h2>
              </div>
              <p data-reveal className="max-w-md text-lg leading-relaxed text-ink/70 lg:justify-self-end">Ten jobs that used to live in registers, WhatsApp and memory, now kept in one set of books.</p>
            </div>
            <ol className="mt-12 border-t border-rule">
              {CAPABILITIES.map((c, i) => (
                <li key={c.title} data-reveal className="group border-b border-rule transition-colors hover:bg-white/60">
                  <div className="grid items-center gap-x-8 gap-y-2 py-7 sm:grid-cols-[3rem_1.1fr_1.2fr_3rem]">
                    <span className="text-xs font-semibold text-ink/50">{String(i + 1).padStart(2, "0")}</span>
                    <h3 className="display text-3xl leading-tight transition group-hover:translate-x-2 sm:text-[2.1rem]">{c.title}</h3>
                    <p className="max-w-md text-[15px] leading-relaxed text-ink/65">{c.text}</p>
                    <span className="hidden size-11 place-items-center rounded-full border border-ink/15 transition group-hover:border-iris group-hover:bg-iris group-hover:text-white sm:grid">
                      <ArrowUpRightIcon className="size-4" aria-hidden />
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ───────── The day (pinned on wide screens) ───────── */}
        <section id="day" data-story className="relative isolate overflow-hidden bg-ink py-24 text-white sm:py-32">
          <div aria-hidden className="absolute top-0 right-0 -z-10 h-[34rem] w-[34rem] rounded-full bg-[radial-gradient(closest-side,rgb(108_71_245/0.4),transparent)]" />
          <div className={`${WRAP} relative`}>
            <div className="max-w-4xl">
              <Eyebrow dark>The day, in order</Eyebrow>
              <h2 data-split className="display mt-5 text-[2.6rem] leading-[1] text-balance sm:text-5xl lg:text-[3.3rem]">
                One order, followed from the pharmacy counter to the khata.
              </h2>
            </div>
            <div className="mt-8 hidden grid-cols-5 gap-3 lg:grid">
              {DAY.map((d) => (
                <div key={d.no} data-story-tick className="opacity-40">
                  <div className="h-0.5 w-full rounded bg-white/20">
                    <div data-story-fill className="h-0.5 origin-left rounded bg-iris" />
                  </div>
                  <div className="mt-3 flex items-baseline gap-2.5 text-sm">
                    <span className="text-xs font-semibold text-white/50">{d.no}</span>
                    <span className="font-semibold">{d.label}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="story-stage mt-14 grid gap-20 lg:mt-8">
              {DAY.map((d, i) => {
                const Visual = VISUALS[i];
                return (
                  <div key={d.no} data-story-panel className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-20">
                    <div>
                      <span className="text-sm font-semibold text-white/50">
                        {d.no} · {d.label}
                      </span>
                      <h3 className="display mt-4 text-4xl leading-[1.02] text-balance lg:text-[2.7rem]">{d.title}</h3>
                      <p className="mt-4 max-w-md text-lg leading-relaxed text-white/65">{d.text}</p>
                    </div>
                    <div className="flex justify-start lg:justify-end">
                      <Visual />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ───────── Why ───────── */}
        <section className="py-24 sm:py-32">
          <div className={`${WRAP} grid gap-14 lg:grid-cols-[1fr_1.1fr] lg:gap-20`}>
            <div className="lg:pt-6">
              <Eyebrow>{`Why ${BRAND}`}</Eyebrow>
              <h2 data-split className={`${H2} mt-5`}>
                Software that keeps its books straight.
              </h2>
              <p data-reveal className="mt-6 max-w-md text-lg leading-relaxed text-ink/70">
                Most distribution problems start when a number is quietly changed. {BRAND} is built so that can&apos;t happen.
              </p>
            </div>
            <div className="space-y-4">
              {WHY.map((w, i) => {
                const Icon = WHY_ICONS[w.icon];
                const dark = i === 1;
                return (
                  <div key={w.title} data-reveal className={`flex items-start gap-5 rounded-3xl p-6 sm:p-7 ${dark ? "bg-ink text-white" : "bg-white shadow-[0_1px_0_var(--color-rule)]"}`}>
                    <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${dark ? "bg-iris text-white" : "bg-iris-soft text-iris"}`}>
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <div>
                      <h3 className="display text-2xl">{w.title}</h3>
                      <p className={`mt-1.5 leading-relaxed ${dark ? "text-white/70" : "text-ink/65"}`}>{w.text}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ───────── Your team ───────── */}
        <section id="team" className="scroll-mt-20 pb-24 sm:pb-32">
          <div className={WRAP}>
            <div className="max-w-3xl">
              <Eyebrow>Your team</Eyebrow>
              <h2 data-split className={`${H2} mt-5`}>
                Everyone sees exactly what their job needs.
              </h2>
            </div>
            <div className="mt-14 grid gap-5 lg:grid-cols-3">
              <article data-reveal className="grid gap-8 rounded-[2rem] bg-white p-8 sm:p-10 lg:col-span-2 lg:grid-cols-2 lg:items-center">
                <div>
                  <p className="text-xs font-semibold tracking-[0.16em] text-iris uppercase">{ROLES[0].who}</p>
                  <h3 className="display mt-4 text-4xl leading-[1.02] text-balance">{ROLES[0].title}</h3>
                  <p className="mt-4 leading-relaxed text-ink/65">{ROLES[0].text}</p>
                  <ul className="mt-6 space-y-2.5 text-[15px]">
                    {ROLES[0].points.map((p) => (
                      <li key={p} className="flex items-start gap-2.5">
                        <CheckIcon className="mt-1 size-4 shrink-0 text-iris" aria-hidden />
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
                <OwnerMock />
              </article>
              <article data-reveal className="flex flex-col rounded-[2rem] bg-ink p-8 text-white sm:p-10 lg:row-span-2">
                <p className="text-xs font-semibold tracking-[0.16em] text-[#b7a8ff] uppercase">{ROLES[1].who}</p>
                <h3 className="display mt-4 text-4xl leading-[1.02] text-balance">{ROLES[1].title}</h3>
                <p className="mt-4 leading-relaxed text-white/70">{ROLES[1].text}</p>
                <ul className="mt-6 space-y-2.5 text-[15px]">
                  {ROLES[1].points.map((p) => (
                    <li key={p} className="flex items-start gap-2.5">
                      <CheckIcon className="mt-1 size-4 shrink-0 text-[#b7a8ff]" aria-hidden />
                      {p}
                    </li>
                  ))}
                </ul>
                <div className="mt-auto pt-10">
                  <RepMock />
                </div>
              </article>
              <article data-reveal className="grid gap-8 rounded-[2rem] bg-white p-8 sm:p-10 lg:col-span-2 lg:grid-cols-[1fr_auto] lg:items-center lg:gap-14">
                <div>
                  <p className="text-xs font-semibold tracking-[0.16em] text-iris uppercase">{ROLES[2].who}</p>
                  <h3 className="display mt-4 text-4xl leading-[1.02] text-balance">{ROLES[2].title}</h3>
                  <p className="mt-4 max-w-md leading-relaxed text-ink/65">{ROLES[2].text}</p>
                  <ul className="mt-6 space-y-2.5 text-[15px]">
                    {ROLES[2].points.map((p) => (
                      <li key={p} className="flex items-start gap-2.5">
                        <CheckIcon className="mt-1 size-4 shrink-0 text-iris" aria-hidden />
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
                <RiderMock />
              </article>
            </div>
          </div>
        </section>

        {/* ───────── How it works ───────── */}
        <section className="pb-24 sm:pb-32">
          <div className={WRAP}>
            <div className="max-w-3xl">
              <Eyebrow>How it works</Eyebrow>
              <h2 data-split className={`${H2} mt-5`}>
                Four steps to your first delivery.
              </h2>
            </div>
            <div className="relative mt-14">
              <div aria-hidden className="absolute top-5 right-0 left-0 hidden h-0.5 bg-ink/10 lg:block">
                <div data-line className="h-full w-full bg-iris" />
              </div>
              <ol className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
                {STEPS.map((s, i) => (
                  <li key={s.title} data-reveal className="relative">
                    <span className="relative grid size-10 place-items-center rounded-full border-2 border-iris bg-paper text-sm font-bold">{i + 1}</span>
                    <h3 className="display mt-6 text-2xl leading-tight">{s.title}</h3>
                    <p className="mt-2 leading-relaxed text-ink/65">{s.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* ───────── Stats ───────── */}
        <section className="border-y border-rule bg-white">
          <div className={`${WRAP} grid grid-cols-2 lg:grid-cols-4`}>
            {STATS.map((s, i) => (
              <div key={s.label} data-reveal className={`px-2 py-10 sm:px-8 ${i > 0 ? "lg:border-l lg:border-rule" : ""} ${i % 2 === 1 ? "border-l border-rule lg:border-l" : ""}`}>
                <div className="display flex items-baseline text-6xl leading-none sm:text-7xl">
                  <span data-count={s.figure}>{s.figure}</span>
                  <span className="text-iris">{s.unit}</span>
                </div>
                <p className="mt-3 max-w-[12rem] text-sm leading-snug text-ink/60">{s.label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ───────── Pricing ───────── */}
        <section id="pricing" className="scroll-mt-20 py-24 sm:py-32">
          <div className={WRAP}>
            <div className="max-w-3xl">
              <Eyebrow>Pricing</Eyebrow>
              <h2 data-split className={`${H2} mt-5`}>
                One price for the business. Not per feature, not per bill.
              </h2>
            </div>
            <div className="mt-14 grid items-stretch gap-5 lg:grid-cols-3">
              {PLANS.map((p) => (
                <div key={p.name} data-reveal className={`flex flex-col rounded-[2rem] p-8 sm:p-9 ${p.featured ? "bg-ink text-white shadow-2xl shadow-iris/20" : "bg-white"}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold tracking-[0.16em] uppercase">{p.name}</h3>
                    {p.featured && <span className="rounded-full bg-sun px-3 py-1 text-[11px] font-bold text-ink">Most chosen</span>}
                  </div>
                  <div className="mt-7 flex items-baseline gap-2">
                    {/^\d/.test(p.price) && <span className={`text-base font-semibold ${p.featured ? "text-white/60" : "text-ink/55"}`}>Rs</span>}
                    <span className="display text-6xl leading-none">{p.price}</span>
                  </div>
                  <p className={`mt-2 text-sm ${p.featured ? "text-white/55" : "text-ink/55"}`}>{p.per}</p>
                  <p className={`mt-5 leading-relaxed ${p.featured ? "text-white/75" : "text-ink/65"}`}>{p.blurb}</p>
                  <ul className={`mt-7 flex-1 space-y-3 border-t pt-7 text-[15px] ${p.featured ? "border-white/15" : "border-rule"}`}>
                    {p.items.map((it) => (
                      <li key={it} className="flex items-start gap-3">
                        <CheckIcon className={`mt-1 size-4 shrink-0 ${p.featured ? "text-[#b7a8ff]" : "text-iris"}`} aria-hidden />
                        {it}
                      </li>
                    ))}
                  </ul>
                  <Link href={p.href} data-magnetic className={`${BTN} mt-9 w-full ${p.featured ? "bg-iris text-white hover:brightness-110" : "border border-ink/12 hover:bg-ink hover:text-white"}`}>
                    {p.cta}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ───────── FAQ ───────── */}
        <section id="faq" className="scroll-mt-20 pb-24 sm:pb-32">
          <div className={`${WRAP} grid gap-12 lg:grid-cols-[0.8fr_1.4fr] lg:gap-20`}>
            <div>
              <Eyebrow>FAQ</Eyebrow>
              <h2 data-split className={`${H2} mt-5`}>
                Questions, answered.
              </h2>
            </div>
            <div className="border-t border-rule">
              {FAQ.map((f) => (
                <details key={f.q} data-reveal className="group border-b border-rule [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-left">
                    <span className="display text-xl leading-snug sm:text-2xl">{f.q}</span>
                    <span className="grid size-9 shrink-0 place-items-center rounded-full border border-ink/15 transition group-open:rotate-45 group-open:border-iris group-open:bg-iris group-open:text-white">
                      <PlusIcon aria-hidden className="size-4" />
                    </span>
                  </summary>
                  <p className="max-w-2xl pb-7 leading-[1.7] text-ink/65">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ───────── Closing ───────── */}
        <section className="relative isolate overflow-hidden bg-iris py-24 text-white sm:py-32">
          <BayyanMark size={420} className="absolute -right-24 -bottom-24 -z-10 rotate-12 opacity-20" />
          <div className={WRAP}>
            <h2 data-split className="display max-w-3xl text-[3.2rem] leading-[0.98] text-balance sm:text-[5.5rem]">
              Close the registers. Open the books.
            </h2>
            <p data-reveal className="mt-6 max-w-lg text-lg text-white/80">Create your account, add your medicines and pharmacies, and run your first order today.</p>
            <div data-reveal className="mt-10 flex flex-wrap items-center gap-3">
              <Link href="/signup" data-magnetic className={`${BTN} bg-white text-ink hover:bg-white/90`}>
                Start free
                <ArrowRightIcon className="size-5" aria-hidden />
              </Link>
              <Link href="/login" className={`${BTN} border border-white/35 text-white hover:bg-white/10`}>
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* ───────── Footer ───────── */}
      <footer className="bg-ink pt-16 pb-10 text-white">
        <div className={WRAP}>
          <div className="flex flex-col items-start justify-between gap-8 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2.5">
                <BayyanMark size={34} />
                <span className="display text-2xl">{BRAND}</span>
              </div>
              <p className="mt-3 text-sm text-white/55">Distribution management for pharmaceutical distributors in Pakistan.</p>
            </div>
            <div className="flex gap-2">
              <Link href="/signup" className="inline-flex h-11 items-center rounded-full bg-iris px-5 text-sm font-semibold transition hover:brightness-110">
                Start free
              </Link>
              <Link href="/login" className="inline-flex h-11 items-center rounded-full border border-white/20 px-5 text-sm font-semibold transition hover:bg-white/10">
                Sign in
              </Link>
            </div>
          </div>
          <div className="mt-12 grid gap-10 border-t border-white/10 pt-10 text-sm sm:grid-cols-3">
            <div>
              <p className="text-white/45">Product</p>
              <ul className="mt-4 space-y-2.5">
                {NAV.map(([label, href]) => (
                  <li key={href}>
                    <a href={href} className="text-white/80 transition hover:text-white">
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-white/45">Who it&apos;s for</p>
              <ul className="mt-4 space-y-2.5 text-white/80">
                <li>Pharmaceutical distributors</li>
                <li>Medical store and hospital suppliers</li>
                <li>Van-sales and route teams</li>
              </ul>
            </div>
            <div>
              <p className="text-white/45">Account</p>
              <ul className="mt-4 space-y-2.5">
                <li>
                  <Link href="/signup" className="text-white/80 transition hover:text-white">
                    Create an account
                  </Link>
                </li>
                <li>
                  <Link href="/login" className="text-white/80 transition hover:text-white">
                    Sign in
                  </Link>
                </li>
              </ul>
            </div>
          </div>
          <p className="mt-12 text-xs text-white/40">© {new Date().getFullYear()} {BRAND}. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
