import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/AuthCard";
import { LoginForm } from "@/components/AuthForms";
import { safeNext } from "@/lib/roles";
import { getCurrentUser } from "@/server/auth/dal";

export const metadata: Metadata = { title: "Sign in · Bayyan" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const raw = (await searchParams).next;
  const next = safeNext(typeof raw === "string" ? raw : undefined);
  if (await getCurrentUser()) redirect(next);
  return (
    <AuthCard
      title="Sign in"
      subtitle="Use the email and password for your Bayyan login."
      footer={
        <>
          New distributor?{" "}
          <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <LoginForm next={next} />
    </AuthCard>
  );
}
