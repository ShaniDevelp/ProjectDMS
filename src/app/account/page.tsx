import type { Metadata } from "next";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { Card, PageHeader } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/roles";
import { requireUser } from "@/server/auth/dal";

export const metadata: Metadata = { title: "Account · DMS" };

export default async function AccountPage() {
  const me = await requireUser();
  return (
    <div className="max-w-xl">
      <PageHeader title="Account" subtitle="Your login and password" />
      <Card title="Profile" className="mb-5">
        <dl className="grid grid-cols-[8rem_1fr] gap-y-2 px-4 py-3 text-sm">
          <dt className="text-slate-500">Name</dt>
          <dd>{me.name}</dd>
          <dt className="text-slate-500">Email</dt>
          <dd>{me.email}</dd>
          <dt className="text-slate-500">Role</dt>
          <dd>{ROLE_LABEL[me.role]}</dd>
          <dt className="text-slate-500">Business</dt>
          <dd>{me.distributorName}</dd>
        </dl>
      </Card>
      <Card title="Change password">
        <div className="px-4 py-4">
          <ChangePasswordForm />
        </div>
      </Card>
    </div>
  );
}
