"use server";

import { revalidatePath } from "next/cache";
import { toError, type ActionResult } from "@/server/action-result";
import { authorize } from "@/server/auth/dal";
import {
  applyTemplate,
  deleteField,
  exportColumns,
  importColumns,
  resetLayout,
  saveField,
  saveLayout,
  setFieldActive,
  type ColumnsExport,
} from "@/server/doc-fields";

/** Every document screen reads the columns: refresh them all after a change. */
const done = (): ActionResult => {
  revalidatePath("/", "layout");
  return { ok: true };
};

export async function saveFieldAction(input: unknown): Promise<ActionResult> {
  try {
    await authorize("admin");
    const f = await saveField(input);
    revalidatePath("/", "layout");
    return { ok: true, id: f.id };
  } catch (e) {
    return toError(e);
  }
}

export async function setFieldActiveAction(id: number, active: boolean): Promise<ActionResult> {
  try {
    await authorize("admin");
    await setFieldActive(id, active);
    return done();
  } catch (e) {
    return toError(e);
  }
}

export async function deleteFieldAction(id: number): Promise<ActionResult> {
  try {
    await authorize("admin");
    await deleteField(id);
    return done();
  } catch (e) {
    return toError(e);
  }
}

export async function saveLayoutAction(kind: string, layout: unknown): Promise<ActionResult> {
  try {
    await authorize("admin");
    await saveLayout(kind, layout);
    return done();
  } catch (e) {
    return toError(e);
  }
}

export async function resetLayoutAction(kind: string): Promise<ActionResult> {
  try {
    await authorize("admin");
    await resetLayout(kind);
    return done();
  } catch (e) {
    return toError(e);
  }
}

export async function applyTemplateAction(name: string): Promise<ActionResult> {
  try {
    await authorize("admin");
    await applyTemplate(name);
    return done();
  } catch (e) {
    return toError(e);
  }
}

export async function exportColumnsAction(): Promise<{ ok: true; data: ColumnsExport } | { ok: false; error: string }> {
  try {
    await authorize("admin");
    return { ok: true, data: await exportColumns() };
  } catch (e) {
    const r = toError(e);
    return { ok: false, error: r.ok ? "Could not export" : r.error };
  }
}

export async function importColumnsAction(data: unknown): Promise<ActionResult> {
  try {
    await authorize("admin");
    await importColumns(data);
    return done();
  } catch (e) {
    return toError(e);
  }
}
