import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Flash } from "@/components/Flash";
import { NoAccess } from "@/components/NoAccess";
import { SubscriptionLock } from "@/components/SubscriptionLock";
import { NotificationBell } from "@/components/NotificationBell";
import { Sidebar } from "@/components/Sidebar";
import { UserMenu } from "@/components/UserMenu";
import { RoleShell } from "@/components/RoleShell";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { mayUseApp, subscriptionOf } from "@/lib/billing";
import { DELIVERY_HOME, deliveryMayVisit, isPublicPath, OWNER_HOME, ownerMayVisit, REP_HOME, repMayVisit } from "@/lib/roles";
import { canUseApp, getCurrentUser, isDriver, isOwner, isRep } from "@/server/auth/dal";
import { isSuperAdmin } from "@/server/auth/super";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Bayyan",
  description: "Bayyan – Distribution Management",
};

function Html({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full font-sans md:flex" suppressHydrationWarning>
        <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
        <Toaster />
      </body>
    </html>
  );
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();
  const target = (await headers()).get("x-pathname") ?? "/";

  // Login, sign-up and invite pages: no sidebar, no session needed.
  if (isPublicPath(target.split("?")[0])) {
    return (
      <Html>
        <main className="min-w-0 flex-1">{children}</main>
      </Html>
    );
  }

  // Cookie present but not valid (expired, signed out elsewhere, disabled): back to sign-in.
  if (!user) redirect(`/login${target === "/" ? "" : `?next=${encodeURIComponent(target)}`}`);

  // Trial over and nothing paid: nobody gets past the "please subscribe" alert, except the admin on the billing page.
  const sub = subscriptionOf({ trialEndsAt: user.trialEndsAt, paidUntil: user.paidUntil });
  const owner = isSuperAdmin(user);
  if (!mayUseApp(sub)) {
    // Only billing (admin) and the owner's /super page stay open; the owner can extend the trial from there.
    const path = target.split("?")[0];
    const onBilling = (user.role === "admin" && path === "/billing") || (owner && (path === "/super" || path.startsWith("/super/")));
    return (
      <Html>
        <main className="min-w-0 flex-1">
          {onBilling ? <div className="mx-auto max-w-5xl px-4 py-6">{children}</div> : <SubscriptionLock business={user.distributorName} isAdmin={user.role === "admin"} />}
        </main>
      </Html>
    );
  }

  // Salespeople get their own small app. Anything else sends them back home (pages also check for themselves).
  if (isRep(user.role)) {
    if (!repMayVisit(target.split("?")[0])) redirect(REP_HOME);
    return (
      <Html>
        <RoleShell
          user={{ name: user.name, email: user.email, role: user.role, roles: user.roles }}
          business={user.distributorName}
          home={REP_HOME}
          tabs={[
            { href: "/rep", label: "Home", exact: true, icon: "home" },
            { href: "/rep/orders", label: "Orders", icon: "list" },
            { href: "/rep/shops", label: "Shops", icon: "shop" },
          ]}
          action={{ href: "/rep/orders/new", label: "+ New order" }}
        >
          <Suspense fallback={null}>
            <Flash />
          </Suspense>
          {children}
        </RoleShell>
      </Html>
    );
  }

  // Delivery men get their own small app too.
  if (isDriver(user.role)) {
    if (!deliveryMayVisit(target.split("?")[0])) redirect(DELIVERY_HOME);
    return (
      <Html>
        <RoleShell
          user={{ name: user.name, email: user.email, role: user.role, roles: user.roles }}
          business={user.distributorName}
          home={DELIVERY_HOME}
          tabs={[{ href: "/delivery", label: "My deliveries", exact: true }]}
        >
          <Suspense fallback={null}>
            <Flash />
          </Suspense>
          {children}
        </RoleShell>
      </Html>
    );
  }

  // The owner sees the whole business, read-only, on their own screens.
  if (isOwner(user.role)) {
    if (!ownerMayVisit(target.split("?")[0])) redirect(OWNER_HOME);
    return (
      <Html>
        <RoleShell
          user={{ name: user.name, email: user.email, role: user.role, roles: user.roles }}
          business={user.distributorName}
          home={OWNER_HOME}
          wide
          tabs={[
            { href: "/owner", label: "Overview", exact: true, icon: "chart" },
            { href: "/owner/team", label: "Team", icon: "team" },
            { href: "/owner/products", label: "Products & shops", icon: "stock" },
          ]}
        >
          {children}
        </RoleShell>
      </Html>
    );
  }

  // Admin screens are not for anyone else.
  if (!canUseApp(user.role)) {
    return (
      <Html>
        <main className="min-w-0 flex-1">
          <NoAccess name={user.name} role={user.role} business={user.distributorName} />
        </main>
      </Html>
    );
  }

  return (
    <Html>
      <Suspense fallback={<aside className="hidden h-screen w-60 shrink-0 border-r border-slate-800 bg-slate-900 md:block" />}>
        <Sidebar />
      </Suspense>
      <main className="min-w-0 flex-1 px-4 pb-8 pt-5 md:px-8 md:pt-0">
        {/* Desktop top bar: notifications + who is signed in (phone has its own bar in the Sidebar) */}
        <header className="no-print sticky top-0 z-30 -mx-8 mb-6 hidden h-16 items-center justify-end gap-2 border-b bg-background/80 px-8 backdrop-blur-md supports-[backdrop-filter]:bg-background/65 md:flex">
          <span className="mr-auto flex min-w-0 items-center gap-2 text-sm font-medium text-muted-foreground">
            <span className="size-2 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_0_3px] shadow-emerald-500/15" aria-hidden />
            <span className="truncate text-foreground">{user.distributorName}</span>
          </span>
          {owner && (
            <Link href="/super" className="rounded-full bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-700">
              All businesses
            </Link>
          )}
          {(sub.status === "trial" || sub.daysLeft <= 7) && (
            <Link href="/billing" className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-600/25 ring-inset hover:bg-amber-100">
              {sub.status === "trial" ? `Free trial · ${sub.daysLeft} days left` : `Subscription ends in ${sub.daysLeft} days`}
            </Link>
          )}
          <Suspense fallback={<span className="size-9" />}>
            <NotificationBell />
          </Suspense>
          <span className="mx-1 h-6 w-px bg-border" aria-hidden />
          <UserMenu name={user.name} role={user.role} email={user.email} />
        </header>
        <Suspense fallback={null}>
          <Flash />
        </Suspense>
        {children}
      </main>
    </Html>
  );
}
