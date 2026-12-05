import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { salespersons } from "@/db/schema";
import { TeamManager } from "@/components/TeamManager";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/server/auth/dal";
import { listTeam } from "@/server/auth/team";

export const metadata: Metadata = { title: "Team · Bayyan" };

export default async function TeamPage() {
  const me = await requireUser();
  if (me.role !== "admin") notFound();
  const [team, sp] = await Promise.all([
    listTeam(me),
    db
      .select({ id: salespersons.id, name: salespersons.name, role: salespersons.role, active: salespersons.active })
      .from(salespersons)
      .orderBy(asc(salespersons.name)),
  ]);
  return (
    <div>
      <PageHeader title="Team & logins" subtitle="Give your employees a login. Pick the role, then the employee. They set their own password from a one-time link you share." />
      <TeamManager
        meId={me.id}
        members={team.map((t) => ({
          ...t,
          lastLoginAt: t.lastLoginAt?.toISOString() ?? null,
          linkExpiresAt: t.linkExpiresAt?.toISOString() ?? null,
          createdAt: t.createdAt.toISOString(),
        }))}
        salespeople={sp.map((p) => ({ ...p, userId: team.find((t) => t.salespersonId === p.id)?.id ?? null }))}
      />
    </div>
  );
}
