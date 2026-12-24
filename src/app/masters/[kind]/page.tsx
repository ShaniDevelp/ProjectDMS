import { notFound, redirect } from "next/navigation";
import { isMasterKind } from "@/lib/docs-meta";
import { formOptions, mastersList } from "@/server/queries";
import { CustomersSetup } from "./CustomersSetup";
import { setupConfig } from "./setups";
import { SetupView } from "./SetupView";

export default async function MastersPage({ params, searchParams }: PageProps<"/masters/[kind]">) {
  const { kind } = await params;
  if (!isMasterKind(kind)) notFound();
  const sp = await searchParams;
  if (kind === "customers") return <CustomersSetup sp={sp} />;
  // Employees and their logins live together on the Team page.
  if (kind === "salespersons") redirect("/team");

  const [rows, opts] = await Promise.all([mastersList(kind), formOptions()]);
  return (
    <SetupView
      config={setupConfig(kind, { territories: opts.territories })}
      rows={rows}
      sp={sp}
      territories={opts.territories}
      salespersons={opts.salespersons}
      suppliers={opts.suppliers}
    />
  );
}
