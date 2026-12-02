"use client";

import { MoreHorizontalIcon, PencilIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { DialogLink } from "./DialogLink";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteMasterAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MASTER_TITLES, type MasterKind } from "@/lib/docs-meta";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "./ConfirmDialog";
import { flashHref } from "./Flash";

const SINGULAR: Record<MasterKind, string> = {
  customers: "customer",
  items: "item",
  suppliers: "supplier",
  warehouses: "warehouse",
  salespersons: "salesperson",
  territories: "area",
};

/** Delete confirmation for a Setup row (controlled). Records already used in documents are refused by the server with a reason. */
function MasterDeleteDialog({
  kind,
  id,
  name,
  open,
  onClose,
}: {
  kind: MasterKind;
  id: number;
  name: string;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const confirm = () =>
    start(async () => {
      setError(null);
      const res = await deleteMasterAction(kind, id);
      if (!res.ok) {
        toast.error(res.error);
        return setError(res.error);
      }
      onClose();
      // The ?msg= flash shows the success toast.
      router.replace(flashHref(`/masters/${kind}`, `${name} deleted from ${MASTER_TITLES[kind]}.`), { scroll: false });
      router.refresh();
    });

  return (
    <ConfirmDialog
      open={open}
      title={`Delete ${SINGULAR[kind]} “${name}”?`}
      confirmLabel="Delete"
      tone="danger"
      pending={pending}
      error={error}
      onConfirm={confirm}
      onClose={() => {
        setError(null);
        onClose();
      }}
    >
      <p>It will be removed from {MASTER_TITLES[kind]} permanently.</p>
      <p className="text-xs text-muted-foreground">
        Only records that were never used can be deleted. If it appears on any order, invoice or stock entry, you’ll be told how to retire it instead.
      </p>
    </ConfirmDialog>
  );
}

/** Delete button for a Setup row. */
export function MasterRowDelete({ kind, id, name }: { kind: MasterKind; id: number; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        title={`Delete ${name}`}
        aria-label={`Delete ${name}`}
        onClick={() => setOpen(true)}
        className="text-muted-foreground hover:bg-red-50 hover:text-red-600"
      >
        <Trash2Icon />
      </Button>
      <MasterDeleteDialog kind={kind} id={id} name={name} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * Row actions for a Setup list: a quick Edit button plus a "⋯" menu with the row's links, Edit and Delete.
 * `editHref` opens the edit popup (URL driven, keeps the list's filters).
 */
export function MasterRowActions({
  kind,
  id,
  name,
  editHref,
  links = [],
}: {
  kind: MasterKind;
  id: number;
  name: string;
  editHref: string;
  links?: { label: string; href: string }[];
}) {
  const [deleting, setDeleting] = useState(false);
  return (
    <span className="inline-flex items-center gap-0.5">
      <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-sky-700 hover:bg-sky-50 hover:text-sky-800">
        <DialogLink href={editHref}>
          <PencilIcon className="size-3.5" />
          Edit
        </DialogLink>
      </Button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" className="size-7 text-muted-foreground" aria-label={`More actions for ${name}`} title="More actions">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">{name}</DropdownMenuLabel>
          {links.map((a) => (
            <DropdownMenuItem key={a.label} asChild>
              <Link href={a.href}>{a.label}</Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem asChild>
            <DialogLink href={editHref}>
              <PencilIcon />
              Edit
            </DialogLink>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
            <Trash2Icon />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <MasterDeleteDialog kind={kind} id={id} name={name} open={deleting} onClose={() => setDeleting(false)} />
    </span>
  );
}
