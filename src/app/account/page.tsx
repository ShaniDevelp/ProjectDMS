import type { Metadata } from "next";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { Card, PageHeader } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/roles";
import { requireUser } from "@/server/auth/dal";

export const metadata: Metadata = { title: "Account · Bayyan" };

export default async function AccountPage() {
  const me = await requireUser();
  const rows: [string, string][] = [
    ["Name", me.name],
    ["Email", me.email],
    ["Role", ROLE_LABEL[me.role]],
    ["Business", me.distributorName],
  ];
  return (
    <div className="max-w-xl">
      <PageHeader title="Account" subtitle="Your login and password" />
      <Card title="Profile" className="mb-5">
        <div className="flex items-center gap-3 border-b px-4 py-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-base font-semibold text-white shadow-sm">
            {me.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-medium text-foreground">{me.name}</span>
            <span className="block truncate text-sm text-muted-foreground">{me.email}</span>
          </span>
        </div>
        <dl className="grid grid-cols-[6.5rem_1fr] gap-y-2.5 px-4 py-4 text-sm sm:grid-cols-[8rem_1fr]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 break-words font-medium text-foreground">{v}</dd>
            </div>
          ))}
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
