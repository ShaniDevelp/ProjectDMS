"use client";

import {
  ChevronDownIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type GroupProps = {
  label: string;
  count: number;
  colSpan: number;
  /** Extra pills after the count (e.g. "3 out of stock"). */
  meta?: ReactNode;
  /** Show the first letter of the label in a circle. */
  avatar?: boolean;
  children: ReactNode;
};

/** One group of a list: a full-width heading row that opens / closes the rows under it. */
export function GroupRows(p: GroupProps) {
  const [open, setOpen] = useState(true);
  return <GroupBody {...p} open={open} onToggle={() => setOpen((o) => !o)} />;
}

function GroupBody({
  label,
  count,
  colSpan,
  meta,
  avatar,
  children,
  open,
  onToggle,
}: GroupProps & { open: boolean; onToggle: () => void }) {
  return (
    <tbody>
      <tr className="bg-muted/40 hover:bg-muted/70">
        <td colSpan={colSpan} className="border-y border-border p-0">
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className="flex w-full flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-4 py-2 text-sm"
          >
            <ChevronDownIcon
              className={cn(
                "size-4 text-muted-foreground transition-transform",
                !open && "-rotate-90",
              )}
            />
            {avatar && (
              <span
                className="grid size-6 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary uppercase"
                aria-hidden
              >
                {label.trim().charAt(0) || "?"}
              </span>
            )}
            <span className="font-semibold text-foreground">{label}</span>
            <span className="rounded-full bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums ring-1 ring-border">
              {count}
            </span>
            {meta}
          </button>
        </td>
      </tr>
      {open && children}
    </tbody>
  );
}

/** A table whose rows sit under collapsible group headings, with one button to open or close them all. */
export function GroupedTable({
  head,
  groups,
  colSpan,
  className,
}: {
  head: ReactNode;
  groups: { label: string; count: number; meta?: ReactNode; body: ReactNode }[];
  colSpan: number;
  className?: string;
}) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const allClosed =
    groups.length > 0 && groups.every((g) => closed.has(g.label));
  const toggle = (label: string) =>
    setClosed((c) => {
      const next = new Set(c);
      if (!next.delete(label)) next.add(label);
      return next;
    });
  return (
    <table className={cn("tbl", className)}>
      <thead>
        <tr>
          {head}
          <th className="text-right">
            <button
              type="button"
              aria-label={allClosed ? "Open all groups" : "Close all groups"}
              onClick={() =>
                setClosed(
                  allClosed ? new Set() : new Set(groups.map((g) => g.label)),
                )
              }
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {allClosed ? (
                <ChevronsUpDownIcon className="size-4" />
              ) : (
                <ChevronsDownUpIcon className="size-4" />
              )}
            </button>
          </th>
        </tr>
      </thead>
      {groups.map((g) => (
        <GroupBody
          key={g.label}
          label={g.label}
          count={g.count}
          meta={g.meta}
          avatar
          colSpan={colSpan}
          open={!closed.has(g.label)}
          onToggle={() => toggle(g.label)}
        >
          {g.body}
        </GroupBody>
      ))}
    </table>
  );
}
