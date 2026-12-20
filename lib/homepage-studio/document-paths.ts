import type { HomepageStudioDocumentVersioned } from "@/lib/homepage-studio/document-version";

/**
 * Immutable dotted-path access for HomepageStudioDocument edits.
 *
 * Paths are canonical document paths (e.g. `content.profile.name`). Writers in
 * the canvas workspace must additionally pass `isHomepageStudioEditablePath`
 * (see inspector-fields.ts) so the UI cannot invent fields outside V1.
 */

const SEGMENT = /^[A-Za-z][A-Za-z0-9]*$|^\d+$/;
const FORBIDDEN_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

export function parseDocumentPath(path: string): string[] | null {
  if (typeof path !== "string" || path.length === 0 || path.length > 200) {
    return null;
  }
  const segments = path.split(".");
  for (const segment of segments) {
    if (!SEGMENT.test(segment) || FORBIDDEN_SEGMENTS.has(segment)) return null;
  }
  return segments;
}

export function getAtDocumentPath(
  document: HomepageStudioDocumentVersioned,
  path: string,
): unknown {
  const segments = parseDocumentPath(path);
  if (!segments) return undefined;
  let current: unknown = document;
  for (const segment of segments) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function setRecursive(
  node: unknown,
  segments: string[],
  index: number,
  value: unknown,
): unknown {
  const segment = segments[index];
  const isLast = index === segments.length - 1;

  if (Array.isArray(node)) {
    const position = Number(segment);
    if (!Number.isInteger(position) || position < 0 || position >= node.length) {
      throw new Error(`Path segment out of range: ${segment}`);
    }
    const copy = node.slice();
    copy[position] = isLast
      ? value
      : setRecursive(node[position], segments, index + 1, value);
    return copy;
  }

  if (node && typeof node === "object") {
    const record = node as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, segment)) {
      throw new Error(`Unknown document path segment: ${segment}`);
    }
    return {
      ...record,
      [segment]: isLast
        ? value
        : setRecursive(record[segment], segments, index + 1, value),
    };
  }

  throw new Error(`Cannot traverse path segment: ${segment}`);
}

export type SetDocumentPathResult<T extends HomepageStudioDocumentVersioned> =
  | { ok: true; document: T }
  | { ok: false; reason: string };

/**
 * Return a new document with `value` written at an EXISTING path. Never adds
 * unknown keys — structural additions happen by replacing a whole list root.
 * Other keys, including a version 2 links section, stay on the copy.
 */
export function setAtDocumentPath<T extends HomepageStudioDocumentVersioned>(
  document: T,
  path: string,
  value: unknown,
): SetDocumentPathResult<T> {
  const segments = parseDocumentPath(path);
  if (!segments) return { ok: false, reason: "Invalid document path." };
  try {
    return {
      ok: true,
      document: setRecursive(document, segments, 0, value) as T,
    };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Unable to set path.",
    };
  }
}
