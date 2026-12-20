import { LEGACY_LINK_ID_PREFIX } from "@/lib/legacy-link-projection";
import {
  EXTERNAL_LINK_ID_MAX,
  ExternalLinkValidationError,
  normalizeExternalLinkUrl,
} from "@/lib/external-links";
import {
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import { usagePhrase } from "@/lib/homepage-studio/buttons-tool";

/**
 * Edits to web addresses on the open version 2 draft (H5.6-O).
 *
 * A destination stays `id`, `url`, `purpose`, and `enabled`. Button words,
 * visibility, style, and order stay on placements. This module does not write
 * the database, create placements, or mint `legacy-` ids.
 */

export const ADD_WEB_ADDRESS_NOTE =
  "Adding a web address does not place a button on your website yet.";

export const NEW_DESTINATION_ENABLED = true;

export const NEW_DESTINATION_PURPOSE = "resource" as const;

export const REMOVE_UNUSED_CONFIRM =
  "Remove this web address? It is not used by any buttons. Nothing is saved until you choose Save Draft.";

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export type DestinationEdit =
  | { kind: "add"; url: string; id?: string }
  | { kind: "set-url"; destinationId: string; url: string }
  | { kind: "set-enabled"; destinationId: string; enabled: boolean }
  | { kind: "remove"; destinationId: string };

export type PreparedDestinationEdit =
  | { ok: true; document: HomepageStudioDocumentV2 }
  | { ok: false; message: string };

export function urlImpactMessage(count: number): string {
  if (count <= 0) {
    return "This web address is not used by any buttons. Changing it does not move any buttons.";
  }
  if (count === 1) {
    return "This web address is used by 1 button. Changing it will update where that button leads.";
  }
  return `This web address is used by ${count} buttons. Changing it will update where all ${count} lead.`;
}

export function enabledImpactMessage(count: number, enabled: boolean): string {
  if (count === 0) {
    return enabled
      ? "This address is On. It is not used by any buttons."
      : "This address is Off. It is not used by any buttons.";
  }
  if (!enabled) {
    return count === 1
      ? "This address is Off, so the button that uses it is hidden in the preview. The button is still saved."
      : `This address is Off, so the ${count} buttons that use it are hidden in the preview. Those buttons are still saved.`;
  }
  return count === 1
    ? "Turning this address Off hides the button that uses it in the preview. The button stays on its section."
    : `Turning this address Off hides the ${count} buttons that use it in the preview. Those buttons stay on their sections.`;
}

export function removalBlockedMessage(count: number, usage: string): string {
  const buttons = count === 1 ? "1 button" : `${count} buttons`;
  return `This web address is used by ${buttons}. ${usage}. It stays until those buttons no longer use it.`;
}

function urlMessage(error: unknown): string {
  const raw =
    error instanceof ExternalLinkValidationError
      ? error.message
      : "Enter an absolute http or https web address.";
  return raw.replaceAll("Destination", "Web address");
}

function operatorIssue(issue: string): string {
  const message = issue.replace(/^links\.[^:]+:\s*/, "");
  return message
    .replace(/^hero\b/, "Hero")
    .replace(/^contact\b/, "Contact")
    .replace(/^article\b/, "Articles");
}

function takenIds(document: HomepageStudioDocumentV2): Set<string> {
  return new Set([
    ...document.links.destinations.map((destination) => destination.id),
    ...document.links.placements.map((placement) => placement.id),
  ]);
}

function referenceCount(document: HomepageStudioDocumentV2, destinationId: string): number {
  return document.links.placements.filter((placement) => placement.linkId === destinationId).length;
}

function usageFor(document: HomepageStudioDocumentV2, destinationId: string): string {
  const surfaces = document.links.placements
    .filter((placement) => placement.linkId === destinationId)
    .map((placement) => placement.surface);
  return usagePhrase(surfaces);
}

/** A new id is random, never taken from the address, and never `legacy-`. */
export function mintDestinationId(taken: ReadonlySet<string>): string | null {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.getRandomValues) return null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const bytes = new Uint8Array(12);
    cryptoObj.getRandomValues(bytes);
    const id = `addr_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    if (id.startsWith(LEGACY_LINK_ID_PREFIX) || taken.has(id)) continue;
    if (!ID_PATTERN.test(id) || id.length > EXTERNAL_LINK_ID_MAX) continue;
    return id;
  }
  return null;
}

function acceptNewId(id: string, taken: ReadonlySet<string>): string | null {
  if (
    id.startsWith(LEGACY_LINK_ID_PREFIX) ||
    !ID_PATTERN.test(id) ||
    id.length > EXTERNAL_LINK_ID_MAX ||
    taken.has(id)
  ) {
    return null;
  }
  return id;
}

function validated(next: HomepageStudioDocumentV2): PreparedDestinationEdit {
  const parsed = parseHomepageStudioDocumentV2(next);
  if (!parsed.ok) {
    const issue = parsed.issues?.[0] ?? parsed.reason;
    return { ok: false, message: operatorIssue(issue) };
  }
  return { ok: true, document: next };
}

function readUrl(raw: string): { ok: true; url: string } | { ok: false; message: string } {
  try {
    return { ok: true, url: normalizeExternalLinkUrl(raw) };
  } catch (error) {
    return { ok: false, message: urlMessage(error) };
  }
}

/**
 * Returns the next working document, or a message. An invalid edit does not
 * rewrite the document that was passed in.
 */
export function prepareDestinationEdit(
  document: HomepageStudioDocumentV2,
  edit: DestinationEdit,
): PreparedDestinationEdit {
  switch (edit.kind) {
    case "add": {
      const url = readUrl(edit.url);
      if (!url.ok) return url;
      const taken = takenIds(document);
      const id = edit.id === undefined ? mintDestinationId(taken) : acceptNewId(edit.id, taken);
      if (!id) {
        return { ok: false, message: "That web address could not be added." };
      }
      return validated({
        ...document,
        links: {
          destinations: [
            ...document.links.destinations,
            {
              id,
              url: url.url,
              purpose: NEW_DESTINATION_PURPOSE,
              enabled: NEW_DESTINATION_ENABLED,
            },
          ],
          placements: document.links.placements,
        },
      });
    }
    case "set-url": {
      const current = document.links.destinations.find(
        (destination) => destination.id === edit.destinationId,
      );
      if (!current) return { ok: false, message: "That web address is not on this draft." };
      const url = readUrl(edit.url);
      if (!url.ok) return url;
      return validated({
        ...document,
        links: {
          destinations: document.links.destinations.map((destination) =>
            destination.id === current.id ? { ...destination, url: url.url } : destination,
          ),
          placements: document.links.placements,
        },
      });
    }
    case "set-enabled": {
      if (typeof edit.enabled !== "boolean") {
        return { ok: false, message: "Choose On or Off for this web address." };
      }
      const current = document.links.destinations.find(
        (destination) => destination.id === edit.destinationId,
      );
      if (!current) return { ok: false, message: "That web address is not on this draft." };
      return validated({
        ...document,
        links: {
          destinations: document.links.destinations.map((destination) =>
            destination.id === current.id ? { ...destination, enabled: edit.enabled } : destination,
          ),
          placements: document.links.placements,
        },
      });
    }
    case "remove": {
      const current = document.links.destinations.find(
        (destination) => destination.id === edit.destinationId,
      );
      if (!current) return { ok: false, message: "That web address is not on this draft." };
      const count = referenceCount(document, current.id);
      if (count > 0) {
        return {
          ok: false,
          message: removalBlockedMessage(count, usageFor(document, current.id)),
        };
      }
      return validated({
        ...document,
        links: {
          destinations: document.links.destinations.filter(
            (destination) => destination.id !== current.id,
          ),
          placements: document.links.placements,
        },
      });
    }
    default:
      return { ok: false, message: "That change could not be applied." };
  }
}

export function applyDestinationEdit(
  document: HomepageStudioDocumentV2,
  edit: DestinationEdit,
): HomepageStudioDocumentV2 | null {
  const prepared = prepareDestinationEdit(document, edit);
  return prepared.ok ? prepared.document : null;
}
