import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { territories } from "@/db/schema";
import { TeamHub } from "@/components/TeamHub";
import { requireUser } from "@/server/auth/dal";
import { listPeople } from "@/server/auth/team";

export const metadata: Metadata = { title: "Team · Bayyan" };

/** Everyone who works for the business and their logins, on one page. */
export default async function TeamPage() {
  const me = await requireUser();
  if (me.role !== "admin") notFound();
  const [people, areas] = await Promise.all([
    listPeople(me),
    db.select({ id: territories.id, name: territories.name, parent_id: territories.parentId }).from(territories).orderBy(asc(territories.name)),
  ]);
  return (
    <TeamHub
      meId={me.id}
      areas={areas}
      people={people.map((p) => ({
        ...p,
        login: p.login
          ? { ...p.login, lastLoginAt: p.login.lastLoginAt?.toISOString() ?? null, linkExpiresAt: p.login.linkExpiresAt?.toISOString() ?? null }
          : null,
      }))}
    />
  );
}
