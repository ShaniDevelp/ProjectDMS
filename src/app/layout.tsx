import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Flash } from "@/components/Flash";
import { NoAccess } from "@/components/NoAccess";
import { NotificationBell } from "@/components/NotificationBell";
import { Sidebar } from "@/components/Sidebar";
import { UserMenu } from "@/components/UserMenu";
import { RoleShell } from "@/components/RoleShell";
import { DELIVERY_HOME, deliveryMayVisit, isPublicPath, REP_HOME, repMayVisit } from "@/lib/roles";
import { canUseApp, getCurrentUser, isDriver, isRep } from "@/server/auth/dal";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "DMS",
  description: "Distribution Management System",
};

function Html({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full font-sans md:flex" suppressHydrationWarning>
        {children}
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

  // Salespeople get their own small app. Anything else sends them back home (pages also check for themselves).
  if (isRep(user.role)) {
    if (!repMayVisit(target.split("?")[0])) redirect(REP_HOME);
    return (
      <Html>
        <RoleShell
          user={{ name: user.name, email: user.email, role: user.role }}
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
          user={{ name: user.name, email: user.email, role: user.role }}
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
      <Suspense fallback={<aside className="hidden w-60 shrink-0 bg-slate-900 md:block" />}>
        <Sidebar />
      </Suspense>
      <main className="min-w-0 flex-1 px-4 pb-5 pt-5 md:px-8 md:pt-0">
        {/* Desktop top bar: notifications + who is signed in (phone has its own bar in the Sidebar) */}
        <header className="no-print sticky top-0 z-30 -mx-8 mb-5 hidden h-14 items-center justify-end gap-2 border-b border-slate-200 bg-white/90 px-8 backdrop-blur md:flex">
          <span className="mr-auto truncate text-sm font-medium text-slate-600">{user.distributorName}</span>
          <Suspense fallback={<span className="h-9 w-9" />}>
            <NotificationBell />
          </Suspense>
          <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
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
