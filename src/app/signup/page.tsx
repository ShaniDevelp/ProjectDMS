import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/AuthCard";
import { SignUpForm } from "@/components/AuthForms";
import { getCurrentUser } from "@/server/auth/dal";

export const metadata: Metadata = { title: "Create account · Bayyan" };

export default async function SignUpPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <AuthCard
      title="Create your distributor account"
      subtitle="Set up your business. You will be its administrator."
      footer={
        <>
          Already have a login?{" "}
          <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <SignUpForm />
    </AuthCard>
  );
}
