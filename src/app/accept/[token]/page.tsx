import { ArrowLeftIcon, LinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/AuthCard";
import { AcceptForm } from "@/components/AuthForms";
import { ROLE_LABEL } from "@/lib/roles";
import { peekToken } from "@/server/auth/service";

export const metadata: Metadata = { title: "Set your password · Bayyan", robots: { index: false } };

/** Landing page for the one-time link an administrator shares: set a password (invite) or choose a new one (reset). */
export default async function AcceptPage({ params }: PageProps<"/accept/[token]">) {
  const { token } = await params;
  const info = await peekToken(token);

  if (!info) {
    return (
      <AuthCard title="This link no longer works" subtitle="It may have expired, already been used, or been replaced by a newer one.">
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <LinkIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          Ask your administrator to send you a new link.
        </p>
        <Link href="/login" className="btn mt-4 h-10 w-full">
          <ArrowLeftIcon aria-hidden />
          Go to sign in
        </Link>
      </AuthCard>
    );
  }

  const invite = info.kind === "invite";
  return (
    <AuthCard
      title={invite ? `Welcome, ${info.name}` : "Choose a new password"}
      subtitle={
        <>
          {invite ? (
            <>
              You have been added to <b>{info.distributorName}</b> as {ROLE_LABEL[info.role].toLowerCase()}.
            </>
          ) : (
            <>Resetting the password for your {info.distributorName} login.</>
          )}{" "}
          Sign in with <b>{info.email}</b>.
        </>
      }
    >
      <AcceptForm token={token} cta={invite ? "Set password & sign in" : "Save password & sign in"} />
    </AuthCard>
  );
}
