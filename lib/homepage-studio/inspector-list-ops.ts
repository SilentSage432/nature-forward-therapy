import type { InspectorField } from "@/lib/homepage-studio/inspector-fields";

/**
 * Pure list edits for inspector list fields. Each returns a NEW array that the
 * workspace writes back at the field's canonical list-root path.
 */

type Row = Record<string, string | number>;

export function appendObjectListItem(
  list: readonly Row[],
  field: InspectorField,
): Row[] {
  if (field.maxItems != null && list.length >= field.maxItems) {
    return list.map((row) => ({ ...row }));
  }
  const next: Row = { ...(field.newItem ?? {}) };
  if ("sortOrder" in next) {
    const max = list.reduce(
      (acc, row) =>
        typeof row.sortOrder === "number" ? Math.max(acc, row.sortOrder) : acc,
      -1,
    );
    next.sortOrder = max + 1;
  }
  return [...list.map((row) => ({ ...row })), next];
}

export function removeListItem<T>(list: readonly T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}

export function updateObjectListItem(
  list: readonly Row[],
  index: number,
  key: string,
  value: string,
): Row[] {
  return list.map((row, i) => (i === index ? { ...row, [key]: value } : { ...row }));
}

export function appendStringListItem(
  list: readonly string[],
  field: InspectorField,
): string[] {
  if (field.maxItems != null && list.length >= field.maxItems) return [...list];
  return [...list, ""];
}

export function updateStringListItem(
  list: readonly string[],
  index: number,
  value: string,
): string[] {
  return list.map((item, i) => (i === index ? value : item));
}

export function toggleAllowlistValue(
  current: readonly string[],
  option: string,
  checked: boolean,
  orderedOptions: readonly string[],
): string[] {
  const set = new Set(current);
  if (checked) set.add(option);
  else set.delete(option);
  // Preserve curated option order for deterministic documents.
  return orderedOptions.filter((value) => set.has(value));
}
