"use client";

import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CalculatorIcon,
  Columns3Icon,
  DownloadIcon,
  GiftIcon,
  GripVerticalIcon,
  HandCoinsIcon,
  InfoIcon,
  LandmarkIcon,
  Loader2Icon,
  LockIcon,
  PencilIcon,
  Settings2Icon,
  PlusIcon,
  RotateCcwIcon,
  TagIcon,
  Trash2Icon,
  TruckIcon,
  UploadIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import {
  applyTemplateAction,
  deleteFieldAction,
  exportColumnsAction,
  importColumnsAction,
  resetLayoutAction,
  saveFieldAction,
  saveLayoutAction,
  setFieldActiveAction,
} from "@/app/columns-actions";
import { Checkbox } from "@/components/ui/checkbox";
import {
  BASES,
  calcHeader,
  calcLine,
  FIELD_DOC_KINDS,
  FIELD_DOC_LABEL,
  FIELD_ROLES,
  FIELD_TYPES,
  fmtValue,
  hasPrintLayout,
  HEADER_VARS,
  LINE_VARS,
  resolveColumns,
  ROLE_TYPES,
  TEMPLATES,
  type DocField,
  type DocLayout,
  type FieldBase,
  type FieldDocKind,
  type FieldRole,
  type FieldType,
  type LayoutMode,
  type ResolvedCol,
  type CustomValues,
} from "@/lib/doc-fields";
import { checkFormula } from "@/lib/formula";
import { fmtMoney } from "@/lib/docs-meta";
import { toast, toastResult } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { CUSTOMER_TYPE_SUGGESTIONS } from "./MasterForm";
import { Modal } from "./Modal";
import { HEADER_FIELDS_ON } from "@/lib/features";

const ROLE_ICON: Record<FieldRole, LucideIcon> = {
  info: InfoIcon,
  discount: TagIcon,
  tax: LandmarkIcon,
  charge: TruckIcon,
  free_qty: GiftIcon,
  commission: HandCoinsIcon,
};
const ROLE_TONE: Record<FieldRole, string> = {
  info: "bg-slate-100 text-slate-700",
  discount: "bg-amber-50 text-amber-700",
  tax: "bg-sky-50 text-sky-700",
  charge: "bg-violet-50 text-violet-700",
  free_qty: "bg-emerald-50 text-emerald-700",
  commission: "bg-rose-50 text-rose-700",
};

type Col = ResolvedCol & { defLabel: string };
const toCols = (rs: ResolvedCol[]): Col[] =>
  rs.map((c) => ({
    ...c,
    defLabel: c.builtin?.label ?? c.field?.label ?? c.key,
  }));

export function ColumnsManager({
  kind,
  fields,
  layouts,
  customerTypes,
}: {
  kind: FieldDocKind;
  fields: DocField[];
  layouts: Partial<Record<FieldDocKind, DocLayout>>;
  customerTypes: string[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const printable = hasPrintLayout(kind);
  const [mode, setMode] = useState<LayoutMode>("screen");
  const initial = useMemo(
    () => ({
      screen: toCols(resolveColumns(kind, "screen", layouts[kind], fields)),
      print: printable
        ? toCols(resolveColumns(kind, "print", layouts[kind], fields))
        : [],
    }),
    [kind, layouts, fields, printable],
  );
  const [draft, setDraft] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [base, setBase] = useState(initial);
  if (base !== initial) {
    setBase(initial);
    setDraft((d) => ({
      screen: mergeCols(d.screen, initial.screen),
      print: mergeCols(d.print, initial.print),
    }));
  }
  const [editing, setEditing] = useState<DocField | "line" | "header" | null>(
    null,
  );
  const file = useRef<HTMLInputElement>(null);

  const cols = draft[mode];
  const setCols = (next: Col[]) => {
    setDraft((d) => ({ ...d, [mode]: next }));
    setDirty(true);
  };

  const run = (fn: () => Promise<unknown>, ok: string) =>
    start(async () => {
      const r = await fn();
      if (!toastResult(r, ok)) {
        setDirty(false);
        router.refresh();
      }
    });

  const saveLayout = () =>
    run(
      () =>
        saveLayoutAction(kind, {
          screen: draft.screen.map((c) => ({
            key: c.key,
            label: c.label !== c.defLabel ? c.label : undefined,
            show: c.show,
          })),
          print: draft.print.map((c) => ({
            key: c.key,
            label: c.label !== c.defLabel ? c.label : undefined,
            show: c.show,
          })),
        }),
      "Columns saved",
    );

  const doExport = () =>
    start(async () => {
      const r = await exportColumnsAction();
      if (!r.ok) return void toast.error(r.error);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(r.data, null, 2)], {
          type: "application/json",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "bayyan-columns.json";
      a.click();
      URL.revokeObjectURL(url);
    });
  const doImport = (f: File | undefined) => {
    if (!f) return;
    start(async () => {
      try {
        const data = JSON.parse(await f.text());
        const r = await importColumnsAction(data);
        if (!toastResult(r, "Columns imported")) router.refresh();
      } catch {
        toast.error("That file is not a columns export");
      }
      if (file.current) file.current.value = "";
    });
  };

  const forKind = fields.filter((f) => (f.docKinds as string[]).includes(kind));
  const headerFlds = HEADER_FIELDS_ON
    ? forKind.filter((f) => f.scope === "header" && f.active)
    : [];
  const archived = forKind.filter(
    (f) => !f.active && (HEADER_FIELDS_ON || f.scope !== "header"),
  );

  return (
    <div className="space-y-4">
      {/* Document tabs + tools */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1">
          {FIELD_DOC_KINDS.map((k) => (
            <Link
              key={k}
              href={`/settings/columns?doc=${k}`}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium",
                k === kind
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {FIELD_DOC_LABEL[k]}
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]).map((t) => (
            <button
              key={t}
              type="button"
              className="btn"
              disabled={pending}
              onClick={() =>
                run(
                  () => applyTemplateAction(t),
                  `${TEMPLATES[t].name} columns added`,
                )
              }
            >
              {TEMPLATES[t].name}
            </button>
          ))}
          <button
            type="button"
            className="btn"
            disabled={pending}
            onClick={doExport}
          >
            <DownloadIcon className="size-4" /> Export
          </button>
          <button
            type="button"
            className="btn"
            disabled={pending}
            onClick={() => file.current?.click()}
          >
            <UploadIcon className="size-4" /> Import
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => doImport(e.target.files?.[0])}
          />
        </div>
      </div>

      {/* Line columns */}
      <section className="rounded-xl border bg-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Item columns</h2>
          <div className="flex flex-wrap items-center gap-2">
            {printable && (
              <div
                className="flex rounded-md border p-0.5 text-sm"
                role="tablist"
              >
                {(["screen", "print"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={mode === m}
                    onClick={() => setMode(m)}
                    className={cn(
                      "rounded px-3 py-1 font-medium",
                      mode === m
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {m === "screen" ? "Screen" : "Print"}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => setEditing("line")}
            >
              <PlusIcon className="size-4" /> Add column
            </button>
          </div>
        </div>
        <ColList
          cols={cols}
          setCols={setCols}
          pending={pending}
          onEdit={setEditing}
          onArchive={(f) =>
            run(() => setFieldActiveAction(f.id, false), "Column archived")
          }
        />
        <div className="flex flex-wrap justify-end gap-2 border-t px-4 py-3">
          <button
            type="button"
            className="btn"
            disabled={pending}
            onClick={() => run(() => resetLayoutAction(kind), "Columns reset")}
          >
            <RotateCcwIcon className="size-4" /> Reset
          </button>
          <button
            type="button"
            className="btn-primary px-4"
            disabled={pending || !dirty}
            onClick={saveLayout}
          >
            {pending && <Loader2Icon className="size-4 animate-spin" />} Save
            columns
          </button>
        </div>
      </section>

      {/* Document (header) fields */}
      {HEADER_FIELDS_ON && (
        <section className="rounded-xl border bg-card shadow-xs">
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Document fields</h2>
            <button
              type="button"
              className="btn"
              onClick={() => setEditing("header")}
            >
              <PlusIcon className="size-4" /> Add field
            </button>
          </div>
          {headerFlds.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">
              None yet.
            </p>
          ) : (
            <ul className="divide-y">
              {headerFlds.map((f) => (
                <FieldRow key={f.id} f={f}>
                  <IconBtn
                    label="Edit field"
                    onClick={() => setEditing(f)}
                    icon={PencilIcon}
                  />
                  <IconBtn
                    label="Archive field"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => setFieldActiveAction(f.id, false),
                        "Field archived",
                      )
                    }
                    icon={ArchiveIcon}
                  />
                </FieldRow>
              ))}
            </ul>
          )}
        </section>
      )}

      {archived.length > 0 && (
        <section className="rounded-xl border bg-card shadow-xs">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Archived</h2>
          <ul className="divide-y">
            {archived.map((f) => (
              <FieldRow key={f.id} f={f}>
                <IconBtn
                  label="Restore"
                  disabled={pending}
                  onClick={() =>
                    run(() => setFieldActiveAction(f.id, true), "Restored")
                  }
                  icon={ArchiveRestoreIcon}
                />
                <IconBtn
                  label="Delete"
                  disabled={pending}
                  onClick={() => run(() => deleteFieldAction(f.id), "Deleted")}
                  icon={Trash2Icon}
                  danger
                />
              </FieldRow>
            ))}
          </ul>
        </section>
      )}

      {editing && (
        <FieldWizard
          kind={kind}
          field={typeof editing === "string" ? null : editing}
          scope={typeof editing === "string" ? editing : editing.scope}
          fields={fields}
          customerTypes={customerTypes}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

/** Keep the user's unsaved order/names, take in columns that appeared or disappeared. */
function mergeCols(draft: Col[], fresh: Col[]): Col[] {
  const byKey = new Map(fresh.map((c) => [c.key, c]));
  const kept = draft
    .filter((c) => byKey.has(c.key))
    .map((c) => ({ ...byKey.get(c.key)!, label: c.label, show: c.show }));
  const have = new Set(kept.map((c) => c.key));
  for (const c of fresh) {
    if (have.has(c.key)) continue;
    const endAt = kept.findIndex((k) => k.builtin?.end);
    kept.splice(endAt < 0 ? kept.length : endAt, 0, c);
  }
  return kept;
}

function ColList({
  cols,
  setCols,
  pending,
  onEdit,
  onArchive,
}: {
  cols: Col[];
  setCols: (c: Col[]) => void;
  pending: boolean;
  onEdit: (f: DocField) => void;
  onArchive: (f: DocField) => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const movable = (c: Col) => c.builtin?.lock !== "fixed";
  const move = (from: number, to: number) => {
    if (
      to < 0 ||
      to >= cols.length ||
      !movable(cols[from]) ||
      !movable(cols[to])
    )
      return;
    const next = [...cols];
    const [c] = next.splice(from, 1);
    next.splice(to, 0, c);
    setCols(next);
  };
  const patchCol = (i: number, p: Partial<Col>) =>
    setCols(cols.map((c, j) => (j === i ? { ...c, ...p } : c)));
  return (
    <ul className="divide-y">
      {cols.map((c, i) => {
        const Icon = c.field ? ROLE_ICON[c.field.role] : null;
        return (
          <li
            key={c.key}
            draggable={movable(c)}
            onDragStart={() => setDrag(i)}
            onDragOver={(e) => movable(c) && e.preventDefault()}
            onDrop={() => {
              if (drag !== null) move(drag, i);
              setDrag(null);
            }}
            className={cn(
              "flex flex-wrap items-center gap-3 px-4 py-2",
              drag === i && "opacity-50",
              !c.show && "bg-muted/40",
            )}
          >
            <span
              className={cn(
                "text-muted-foreground",
                movable(c) ? "cursor-grab" : "opacity-40",
              )}
            >
              {movable(c) ? (
                <GripVerticalIcon className="size-4" />
              ) : (
                <LockIcon className="size-3.5" />
              )}
            </span>
            <input
              className="input h-8 w-52"
              aria-label={`Name of ${c.defLabel}`}
              value={c.label}
              maxLength={40}
              onChange={(e) => patchCol(i, { label: e.target.value })}
              onBlur={() =>
                !c.label.trim() && patchCol(i, { label: c.defLabel })
              }
            />
            {c.label !== c.defLabel && (
              <span className="text-xs text-muted-foreground line-through">
                {c.defLabel}
              </span>
            )}
            {c.field && Icon && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium",
                  ROLE_TONE[c.field.role],
                )}
              >
                <Icon className="size-3" />
                {FIELD_ROLES[c.field.role]} · {FIELD_TYPES[c.field.type]}
                {c.field.type === "percent" && c.field.config.base
                  ? ` · ${BASES[c.field.config.base]}`
                  : ""}
              </span>
            )}
            <span className="ml-auto flex items-center gap-1">
              <label
                className={cn(
                  "mr-2 flex items-center gap-1.5 text-sm",
                  c.builtin?.lock && "opacity-50",
                )}
              >
                <Checkbox
                  checked={c.show}
                  disabled={!!c.builtin?.lock}
                  onCheckedChange={(v) => patchCol(i, { show: v === true })}
                  aria-label={`Show ${c.label}`}
                />
                Show
              </label>
              <IconBtn
                label="Move up"
                disabled={!movable(c) || i === 0 || !movable(cols[i - 1])}
                onClick={() => move(i, i - 1)}
                icon={ArrowUpIcon}
              />
              <IconBtn
                label="Move down"
                disabled={
                  !movable(c) || i === cols.length - 1 || !movable(cols[i + 1])
                }
                onClick={() => move(i, i + 1)}
                icon={ArrowDownIcon}
              />
              {c.field && (
                <IconBtn
                  label="Edit column"
                  onClick={() => onEdit(c.field!)}
                  icon={PencilIcon}
                />
              )}
              {c.field && (
                <IconBtn
                  label="Archive column"
                  disabled={pending}
                  onClick={() => onArchive(c.field!)}
                  icon={ArchiveIcon}
                />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** "Columns" button on a document form: same column list, without leaving the page. */
export function ColumnsButton({
  kind,
  fields,
  layout,
  customerTypes,
}: {
  kind: FieldDocKind;
  fields: DocField[];
  layout: DocLayout | null;
  customerTypes: string[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="btn shrink-0"
        onClick={() => setOpen(true)}
      >
        <Columns3Icon className="size-4" /> Columns
      </button>
      {open && (
        <QuickColumns
          kind={kind}
          fields={fields}
          layout={layout}
          customerTypes={customerTypes}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function QuickColumns({
  kind,
  fields,
  layout,
  customerTypes,
  onClose,
}: {
  kind: FieldDocKind;
  fields: DocField[];
  layout: DocLayout | null;
  customerTypes: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const initial = useMemo(
    () => toCols(resolveColumns(kind, "screen", layout, fields)),
    [kind, layout, fields],
  );
  const [cols, setColsState] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [base, setBase] = useState(initial);
  const [editing, setEditing] = useState<DocField | "line" | "header" | null>(
    null,
  );
  if (base !== initial) {
    setBase(initial);
    setColsState((c) => mergeCols(c, initial));
  }
  const setCols = (c: Col[]) => {
    setColsState(c);
    setDirty(true);
  };
  const headerFlds = HEADER_FIELDS_ON
    ? fields.filter((f) => f.scope === "header" && f.active)
    : [];
  const run = (fn: () => Promise<unknown>, ok: string, close = false) =>
    start(async () => {
      const r = await fn();
      if (!toastResult(r, ok)) {
        if (close) onClose();
        router.refresh();
      }
    });
  const save = () =>
    run(
      () =>
        saveLayoutAction(kind, {
          screen: cols.map((c) => ({
            key: c.key,
            label: c.label !== c.defLabel ? c.label : undefined,
            show: c.show,
          })),
          print: layout?.print ?? [],
        }),
      "Columns saved",
      true,
    );

  return (
    <>
      <Modal
        open={!editing}
        title={`${FIELD_DOC_LABEL[kind]} columns`}
        onClose={onClose}
        wide
      >
        <div className="flex-1 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-end gap-2 border-b px-4 py-2.5">
            <button
              type="button"
              className="btn"
              onClick={() => setEditing("line")}
            >
              <PlusIcon className="size-4" /> Add column
            </button>
            {HEADER_FIELDS_ON && (
              <button
                type="button"
                className="btn"
                onClick={() => setEditing("header")}
              >
                <PlusIcon className="size-4" /> Add document field
              </button>
            )}
          </div>
          <ColList
            cols={cols}
            setCols={setCols}
            pending={pending}
            onEdit={setEditing}
            onArchive={(f) =>
              run(() => setFieldActiveAction(f.id, false), "Column archived")
            }
          />
          {headerFlds.length > 0 && (
            <>
              <h3 className="border-y bg-muted/40 px-4 py-2 text-xs font-semibold uppercase text-muted-foreground">
                Document fields
              </h3>
              <ul className="divide-y">
                {headerFlds.map((f) => (
                  <FieldRow key={f.id} f={f}>
                    <IconBtn
                      label="Edit field"
                      onClick={() => setEditing(f)}
                      icon={PencilIcon}
                    />
                    <IconBtn
                      label="Archive field"
                      disabled={pending}
                      onClick={() =>
                        run(
                          () => setFieldActiveAction(f.id, false),
                          "Field archived",
                        )
                      }
                      icon={ArchiveIcon}
                    />
                  </FieldRow>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
          <Link href={`/settings/columns?doc=${kind}`} className="btn">
            <Settings2Icon className="size-4" /> All settings
          </Link>
          <button
            type="button"
            className="btn ml-auto"
            disabled={pending}
            onClick={() =>
              run(() => resetLayoutAction(kind), "Columns reset", true)
            }
          >
            <RotateCcwIcon className="size-4" /> Reset
          </button>
          <button
            type="button"
            className="btn-primary px-4"
            disabled={pending || !dirty}
            onClick={save}
          >
            {pending && <Loader2Icon className="size-4 animate-spin" />} Save
            columns
          </button>
        </div>
      </Modal>
      {editing && (
        <FieldWizard
          kind={kind}
          field={typeof editing === "string" ? null : editing}
          scope={typeof editing === "string" ? editing : editing.scope}
          fields={fields}
          customerTypes={customerTypes}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

function FieldRow({ f, children }: { f: DocField; children: React.ReactNode }) {
  const Icon = ROLE_ICON[f.role];
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-2.5">
      <span className="text-sm font-medium">{f.label}</span>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium",
          ROLE_TONE[f.role],
        )}
      >
        <Icon className="size-3" />
        {FIELD_ROLES[f.role]} · {FIELD_TYPES[f.type]}
      </span>
      <span className="text-xs text-muted-foreground">
        {f.docKinds.map((k) => FIELD_DOC_LABEL[k]).join(", ")}
      </span>
      <span className="ml-auto flex gap-1">{children}</span>
    </li>
  );
}

function IconBtn({
  label,
  icon: Icon,
  onClick,
  disabled,
  danger,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-30",
        danger && "hover:bg-red-50 hover:text-red-600",
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}

// ───────────────────────── add / edit wizard ─────────────────────────

type Draft = {
  label: string;
  scope: "line" | "header";
  docKinds: FieldDocKind[];
  role: FieldRole;
  type: FieldType;
  decimals: string;
  options: string;
  base: FieldBase;
  per: "piece" | "line";
  def: string;
  formula: string;
  required: boolean;
  customerTypes: string[];
};

const STEPS = ["Name", "What it does", "Type", "Check"] as const;

function FieldWizard({
  kind,
  field,
  scope,
  fields,
  customerTypes,
  onClose,
  onSaved,
}: {
  kind: FieldDocKind;
  field: DocField | null;
  scope: "line" | "header";
  fields: DocField[];
  customerTypes: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [step, setStep] = useState(0);
  const [pending, start] = useTransition();
  const [d, setD] = useState<Draft>(() => ({
    label: field?.label ?? "",
    scope: field?.scope ?? scope,
    docKinds: field?.docKinds ?? [kind],
    role: field?.role ?? "info",
    type: field?.type ?? "text",
    decimals: String(field?.config.decimals ?? 2),
    options: (field?.config.options ?? []).join("\n"),
    base: field?.config.base ?? "net",
    per: field?.config.per ?? "piece",
    def:
      field?.config.default === undefined || field?.config.default === null
        ? ""
        : String(field.config.default),
    formula: field?.config.formula ?? "",
    required: field?.required ?? false,
    customerTypes: field?.config.customerTypes ?? [],
  }));
  const up = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const typeChoices = useMemo(() => {
    const seen = new Set<string>();
    return [
      ...(field?.config.customerTypes ?? []),
      ...customerTypes,
      ...CUSTOMER_TYPE_SUGGESTIONS,
    ].filter((t) => {
      const k = t.trim().toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [customerTypes, field]);
  const types = ROLE_TYPES[d.scope][d.role];
  const roles = (Object.keys(FIELD_ROLES) as FieldRole[]).filter(
    (r) => ROLE_TYPES[d.scope][r].length > 0,
  );
  const sales = d.docKinds.some(
    (k) => k === "sales_order" || k === "sales_invoice",
  );
  const money = d.role !== "info";
  const names = [
    ...(d.scope === "line" ? LINE_VARS : HEADER_VARS),
    ...fields
      .filter((f) => f.active && f.scope === d.scope && f.id !== field?.id)
      .map((f) => f.key),
  ];
  const formulaErr =
    d.type === "formula" && d.formula.trim()
      ? checkFormula(d.formula, names)
      : null;

  const config = () => ({
    ...(d.type === "decimal" ? { decimals: Number(d.decimals) || 0 } : {}),
    ...(d.type === "select"
      ? {
          options: d.options
            .split(/[\n,]/)
            .map((o) => o.trim())
            .filter(Boolean),
        }
      : {}),
    ...(d.type === "percent" && money ? { base: d.base } : {}),
    ...(d.type === "money" && money && d.scope === "line"
      ? { per: d.per }
      : {}),
    ...(d.type === "formula" ? { formula: d.formula } : {}),
    ...(d.type !== "formula" && d.def !== ""
      ? { default: d.type === "bool" ? d.def === "true" : d.def }
      : {}),
    ...(sales && d.customerTypes.length
      ? { customerTypes: d.customerTypes }
      : {}),
  });

  const probe: DocField = {
    id: -1,
    key: "this",
    label: d.label || "Column",
    docKinds: d.docKinds,
    scope: d.scope,
    type: d.type,
    role: d.role,
    config: config(),
    required: d.required,
    active: true,
  };
  const sample =
    d.type === "percent"
      ? 5
      : d.type === "money"
        ? 2
        : d.type === "int"
          ? 1
          : d.type === "bool"
            ? true
            : d.type === "date"
              ? "2026-12-31"
              : d.type === "select"
                ? (config().options?.[0] ?? "")
                : "Sample";
  const val =
    d.type === "formula"
      ? null
      : d.def !== ""
        ? d.type === "bool"
          ? d.def === "true"
          : d.def
        : sample;

  const canNext = [
    d.label.trim() && d.docKinds.length > 0,
    true,
    types.includes(d.type) &&
      !formulaErr &&
      (d.type !== "formula" || d.formula.trim()) &&
      (d.type !== "select" || config().options?.length),
    true,
  ][step];

  const save = () =>
    start(async () => {
      const r = await saveFieldAction({
        id: field?.id ?? null,
        label: d.label,
        docKinds: d.docKinds,
        scope: d.scope,
        type: d.type,
        role: d.role,
        config: config(),
        required: d.required,
      });
      if (!toastResult(r, field ? "Column updated" : "Column added")) onSaved();
    });

  return (
    <Modal
      open
      title={field ? `Edit ${field.label}` : "New column"}
      onClose={onClose}
      wide
    >
      <div className="flex gap-1 border-b px-5 py-3">
        {STEPS.map((s, i) => (
          <button
            key={s}
            type="button"
            disabled={i > step && !canNext}
            onClick={() => i <= step && setStep(i)}
            className={cn(
              "flex-1 rounded-md px-2 py-1.5 text-xs font-medium",
              i === step
                ? "bg-primary text-primary-foreground"
                : i < step
                  ? "bg-primary/10 text-primary"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {i + 1}. {s}
          </button>
        ))}
      </div>

      <div className="min-h-72 space-y-4 overflow-y-auto px-5 py-4">
        {step === 0 && (
          <>
            <div>
              <label className="label">Name *</label>
              <input
                className="input"
                autoFocus
                maxLength={40}
                value={d.label}
                onChange={(e) => up({ label: e.target.value })}
              />
            </div>
            {(HEADER_FIELDS_ON || field?.scope === "header") && (
              <div>
                <label className="label">Where</label>
                <div className="grid grid-cols-2 gap-2">
                  {(["line", "header"] as const).map((s) => (
                    <Choice
                      key={s}
                      on={d.scope === s}
                      disabled={!!field && field.scope !== s}
                      onClick={() =>
                        up({
                          scope: s,
                          role: ROLE_TYPES[s][d.role].length ? d.role : "info",
                        })
                      }
                    >
                      {s === "line"
                        ? "Column on each item"
                        : "Field on the document"}
                    </Choice>
                  ))}
                </div>
              </div>
            )}
            <div>
              <label className="label">Documents</label>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {FIELD_DOC_KINDS.map((k) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={d.docKinds.includes(k)}
                      onCheckedChange={(c) =>
                        up({
                          docKinds:
                            c === true
                              ? [...d.docKinds, k]
                              : d.docKinds.filter((x) => x !== k),
                        })
                      }
                    />
                    {FIELD_DOC_LABEL[k]}
                  </label>
                ))}
              </div>
            </div>
          </>
        )}

        {step === 1 && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {roles.map((r) => {
              const Icon = ROLE_ICON[r];
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() =>
                    up({
                      role: r,
                      type: ROLE_TYPES[d.scope][r].includes(d.type)
                        ? d.type
                        : ROLE_TYPES[d.scope][r][0],
                    })
                  }
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-xl border p-4 text-sm font-medium transition-colors",
                    d.role === r
                      ? "border-primary bg-primary/5 text-primary ring-2 ring-primary/20"
                      : "hover:bg-accent",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-10 items-center justify-center rounded-full",
                      ROLE_TONE[r],
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  {FIELD_ROLES[r]}
                </button>
              );
            })}
          </div>
        )}

        {step === 2 && (
          <>
            <div>
              <label className="label">Type</label>
              <div className="flex flex-wrap gap-2">
                {types.map((t) => (
                  <Choice
                    key={t}
                    on={d.type === t}
                    onClick={() => up({ type: t })}
                  >
                    {t === "formula" ? (
                      <span className="inline-flex items-center gap-1">
                        <CalculatorIcon className="size-3.5" /> {FIELD_TYPES[t]}
                      </span>
                    ) : (
                      FIELD_TYPES[t]
                    )}
                  </Choice>
                ))}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {d.type === "decimal" && (
                <div>
                  <label className="label">Decimal places</label>
                  <select
                    className="input"
                    value={d.decimals}
                    onChange={(e) => up({ decimals: e.target.value })}
                  >
                    {[0, 1, 2, 3, 4].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </div>
              )}
              {d.type === "percent" && money && (
                <div>
                  <label className="label">% of</label>
                  <select
                    className="input"
                    value={d.base}
                    onChange={(e) => up({ base: e.target.value as FieldBase })}
                  >
                    {(Object.keys(BASES) as FieldBase[]).map((b) => (
                      <option key={b} value={b}>
                        {d.scope === "header"
                          ? b === "net_tax"
                            ? "Running total"
                            : "Items total"
                          : BASES[b]}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {d.type === "money" && money && d.scope === "line" && (
                <div>
                  <label className="label">Amount is</label>
                  <select
                    className="input"
                    value={d.per}
                    onChange={(e) =>
                      up({ per: e.target.value as "piece" | "line" })
                    }
                  >
                    <option value="piece">Per piece</option>
                    <option value="line">For the whole line</option>
                  </select>
                </div>
              )}
              {d.type === "select" && (
                <div className="sm:col-span-2">
                  <label className="label">Choices (one per line)</label>
                  <textarea
                    className="input min-h-24"
                    value={d.options}
                    onChange={(e) => up({ options: e.target.value })}
                  />
                </div>
              )}
              {d.type === "formula" ? (
                <div className="sm:col-span-2">
                  <label className="label">Formula</label>
                  <textarea
                    className={cn(
                      "input min-h-20 font-mono text-sm",
                      formulaErr && "border-red-400 bg-red-50",
                    )}
                    value={d.formula}
                    placeholder="if(qty >= 100, net * 2 / 100, 0)"
                    onChange={(e) => up({ formula: e.target.value })}
                  />
                  {formulaErr && (
                    <p className="mt-1 text-xs font-medium text-red-600">
                      {formulaErr}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {names.map((n) => (
                      <button
                        key={n}
                        type="button"
                        className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs hover:bg-accent"
                        onClick={() =>
                          up({
                            formula: `${d.formula}${d.formula && !d.formula.endsWith(" ") ? " " : ""}${n}`,
                          })
                        }
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="label">Starting value</label>
                  {d.type === "bool" ? (
                    <select
                      className="input"
                      value={d.def}
                      onChange={(e) => up({ def: e.target.value })}
                    >
                      <option value="">No</option>
                      <option value="true">Yes</option>
                    </select>
                  ) : d.type === "select" ? (
                    <select
                      className="input"
                      value={d.def}
                      onChange={(e) => up({ def: e.target.value })}
                    >
                      <option value="">—</option>
                      {(config().options ?? []).map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="input"
                      type={d.type === "date" ? "date" : "text"}
                      inputMode={d.type === "text" ? undefined : "decimal"}
                      value={d.def}
                      onChange={(e) => up({ def: e.target.value })}
                    />
                  )}
                </div>
              )}
              {d.type !== "formula" && d.type !== "bool" && (
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <Checkbox
                    checked={d.required}
                    onCheckedChange={(c) => up({ required: c === true })}
                  />
                  Required
                </label>
              )}
              {sales && (
                <div className="sm:col-span-2">
                  <label className="label">Only for customer types</label>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {typeChoices.map((t) => (
                      <label
                        key={t}
                        className="flex items-center gap-2 text-sm"
                      >
                        <Checkbox
                          checked={d.customerTypes.includes(t)}
                          onCheckedChange={(c) =>
                            up({
                              customerTypes:
                                c === true
                                  ? [...d.customerTypes, t]
                                  : d.customerTypes.filter((x) => x !== t),
                            })
                          }
                        />
                        {t}
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {step === 3 && <Preview field={probe} value={val} />}
      </div>

      <div className="flex justify-between gap-2 border-t px-5 py-3">
        <button
          type="button"
          className="btn"
          onClick={() => (step ? setStep(step - 1) : onClose())}
        >
          {step ? "Back" : "Cancel"}
        </button>
        {step < STEPS.length - 1 ? (
          <button
            type="button"
            className="btn-primary px-4"
            disabled={!canNext}
            onClick={() => setStep(step + 1)}
          >
            Next
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary px-4"
            disabled={pending}
            onClick={save}
          >
            {pending && <Loader2Icon className="size-4 animate-spin" />} Save
            column
          </button>
        )}
      </div>
    </Modal>
  );
}

function Choice({
  on,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-40",
        on
          ? "border-primary bg-primary/5 text-primary ring-2 ring-primary/20"
          : "hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

/** A sample line (10 pcs × Rs 100) or document (Rs 10,000) with the new column applied. */
function Preview({
  field,
  value,
}: {
  field: DocField;
  value: string | number | boolean | null;
}) {
  const vals: CustomValues = value === null ? {} : { "-1": value };
  const rows: [string, string][] = [];
  if (field.scope === "line") {
    const before = calcLine({ qty: 10, rate: 100, sales: false }, [], {});
    const after = calcLine({ qty: 10, rate: 100, sales: false }, [field], vals);
    rows.push(["Qty × Rate", "10 × 100"], ["Gross", fmtMoney(before.gross)]);
    const c = after.customs[0];
    if (field.role === "info" || field.role === "free_qty")
      rows.push([field.label, fmtValue(field, after.values["-1"] ?? value)]);
    else if (c)
      rows.push([
        `${field.label}${c.pct !== null ? ` (${c.pct}%)` : ""}`,
        `${field.role === "discount" ? "−" : field.role === "commission" ? "" : "+"} ${fmtMoney(c.amount)}`,
      ]);
    rows.push(["Amount", fmtMoney(after.amount)]);
    if (field.role === "commission" && c)
      rows.push(["Commission", fmtMoney(c.amount)]);
  } else {
    const after = calcHeader(10000, 10, [field], vals);
    rows.push(["Items total", fmtMoney(10000)]);
    const c = after.customs[0];
    if (field.role === "info")
      rows.push([field.label, fmtValue(field, after.values["-1"] ?? value)]);
    else if (c)
      rows.push([
        `${field.label}${c.pct !== null ? ` (${c.pct}%)` : ""}`,
        `${field.role === "discount" ? "−" : "+"} ${fmtMoney(c.amount)}`,
      ]);
    rows.push(["Total", fmtMoney(after.total)]);
  }
  return (
    <dl className="mx-auto max-w-sm divide-y rounded-xl border text-sm">
      {rows.map(([k, v], i) => (
        <div
          key={k}
          className={cn(
            "flex justify-between gap-4 px-4 py-2",
            i === rows.length - 1 && "font-semibold",
            k.startsWith(field.label) && "bg-primary/5 text-primary",
          )}
        >
          <dt>{k}</dt>
          <dd className="tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
