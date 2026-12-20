/**
 * Generation-aware button interpretation (NFT-STUDIO-009-H6-E, H6-J).
 *
 * This module has no database client. The SQL reader lives beside the
 * studio publication code and calls `interpretPublishedButtonSnapshot`
 * on one statement's rows. Public pages pass the resulting surfaces down.
 * Preview frames use `generationZeroPublishedButtons` from the profile
 * they are already showing. They do not read the committed snapshot.
 *
 * Generation 0 returns the buttons Hero, Contact, and the article
 * consultation link show today. A greater generation returns only the
 * committed link rows, including a surface with no buttons. A missing
 * workspace is not generation 0. An unreadable generation is not legacy.
 */

import {
  EXTERNAL_LINK_EMPHASES,
  EXTERNAL_LINK_LABEL_MAX,
  EXTERNAL_LINK_SURFACES,
  EXTERNAL_LINK_VISIBLE_CAPS,
  readExternalLinkUrl,
  type ExternalLinkEmphasis,
  type ExternalLinkSurface,
} from "@/lib/external-links";
import { readButtonPublicationGeneration } from "@/lib/homepage-studio/button-publication-generation";
import {
  LEGACY_HEADWAY_DESTINATION_ID,
  LEGACY_PLACEMENT_IDS,
  LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID,
  LEGACY_PUBLIC_LINK_LABELS,
} from "@/lib/legacy-link-projection";
export const PUBLISHED_BUTTON_SNAPSHOT = "single-statement" as const;

export const PUBLISHED_BUTTON_DIAGNOSTICS = [
  "PROFILE_MISSING",
  "INVALID_URL",
  "MISSING_DESTINATION",
  "INVALID_EMPHASIS",
  "INVALID_SURFACE",
  "INVALID_LABEL",
  "INVALID_ORDER",
  "VISIBLE_CAP",
  "DUPLICATE_ORDER",
  "DUPLICATE_PRIMARY",
] as const;

export type PublishedButtonDiagnostic = (typeof PUBLISHED_BUTTON_DIAGNOSTICS)[number];

export type PublishedButton = {
  id: string;
  destinationId: string;
  surface: ExternalLinkSurface;
  label: string;
  href: string;
  emphasis: ExternalLinkEmphasis;
  sortOrder: number;
  visible: true;
  openInNewTab: true;
  rel: "noopener noreferrer";
};

export type PublishedButtonSurface = {
  surface: ExternalLinkSurface;
  renderable: boolean;
  buttons: PublishedButton[];
};

export type PublishedButtonsReady = {
  status: "ready";
  source: "LEGACY" | "STUDIO";
  generation: number;
  surfaces: PublishedButtonSurface[];
  diagnostics: PublishedButtonDiagnostic[];
  snapshot: typeof PUBLISHED_BUTTON_SNAPSHOT;
};

export type PublishedButtonsUnavailable = {
  status: "unavailable";
  reason: "workspace-missing" | "workspace-ambiguous" | "generation-invalid" | "snapshot-unreadable";
  snapshot: typeof PUBLISHED_BUTTON_SNAPSHOT;
};

export type PublishedButtonsRead = PublishedButtonsReady | PublishedButtonsUnavailable;

export type PublishedButtonDestinationRow = {
  id: string;
  url: string;
  enabled: boolean;
};

export type PublishedButtonPlacementRow = {
  id: string;
  linkId: string;
  surface: string;
  label: string;
  sortOrder: number;
  visible: boolean;
  emphasis: string;
};

/** One committed view of the columns the reader is allowed to interpret. */
export type PublishedButtonSnapshot = {
  workspaceCount: number;
  generation: number | null;
  profileCount: number;
  headwayUrl: string | null;
  psychologyTodayUrl: string | null;
  destinations: PublishedButtonDestinationRow[];
  placements: PublishedButtonPlacementRow[];
};

export type RawPublishedButtonSnapshotRow = {
  workspaceCount: unknown;
  generation: unknown;
  profileCount: unknown;
  headwayUrl: unknown;
  psychologyTodayUrl: unknown;
  destinations: unknown;
  placements: unknown;
};

export function unavailablePublishedButtons(
  reason: PublishedButtonsUnavailable["reason"],
): PublishedButtonsUnavailable {
  return { status: "unavailable", reason, snapshot: PUBLISHED_BUTTON_SNAPSHOT };
}

function unavailable(reason: PublishedButtonsUnavailable["reason"]): PublishedButtonsUnavailable {
  return unavailablePublishedButtons(reason);
}

function sortedDiagnostics(codes: Iterable<PublishedButtonDiagnostic>): PublishedButtonDiagnostic[] {
  return [...codes].sort((left, right) => left.localeCompare(right));
}

function isSurface(value: string): value is ExternalLinkSurface {
  return (EXTERNAL_LINK_SURFACES as readonly string[]).includes(value);
}

function isEmphasis(value: string): value is ExternalLinkEmphasis {
  return (EXTERNAL_LINK_EMPHASES as readonly string[]).includes(value);
}

function plainLabel(raw: string): string | null {
  if (!raw || raw !== raw.trim() || raw.length > EXTERNAL_LINK_LABEL_MAX) return null;
  if (/[<>]/.test(raw) || /[\u0000-\u001F\u007F]/.test(raw)) return null;
  return raw;
}

function button(
  id: string,
  destinationId: string,
  surface: ExternalLinkSurface,
  label: string,
  href: string,
  emphasis: ExternalLinkEmphasis,
  sortOrder: number,
): PublishedButton {
  return {
    id,
    destinationId,
    surface,
    label,
    href,
    emphasis,
    sortOrder,
    visible: true,
    openInNewTab: true,
    rel: "noopener noreferrer",
  };
}

function legacyRead(snapshot: PublishedButtonSnapshot): PublishedButtonsReady {
  const diagnostics = new Set<PublishedButtonDiagnostic>();
  if (snapshot.profileCount === 0) diagnostics.add("PROFILE_MISSING");

  const headway = snapshot.profileCount === 0 ? null : readExternalLinkUrl(snapshot.headwayUrl);
  const psychologyToday =
    snapshot.profileCount === 0 ? null : readExternalLinkUrl(snapshot.psychologyTodayUrl);
  const hero: PublishedButton[] = [];
  const contact: PublishedButton[] = [];
  const article: PublishedButton[] = [];

  if (headway) {
    hero.push(
      button(
        LEGACY_PLACEMENT_IDS.headwayHero,
        LEGACY_HEADWAY_DESTINATION_ID,
        "hero",
        LEGACY_PUBLIC_LINK_LABELS.heroHeadway,
        headway,
        "primary",
        0,
      ),
    );
    contact.push(
      button(
        LEGACY_PLACEMENT_IDS.headwayContact,
        LEGACY_HEADWAY_DESTINATION_ID,
        "contact",
        LEGACY_PUBLIC_LINK_LABELS.contactHeadway,
        headway,
        "primary",
        1,
      ),
    );
    article.push(
      button(
        LEGACY_PLACEMENT_IDS.headwayArticle,
        LEGACY_HEADWAY_DESTINATION_ID,
        "article",
        LEGACY_PUBLIC_LINK_LABELS.articleHeadway,
        headway,
        "primary",
        0,
      ),
    );
  }
  if (psychologyToday) {
    hero.push(
      button(
        LEGACY_PLACEMENT_IDS.psychologyTodayHero,
        LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID,
        "hero",
        LEGACY_PUBLIC_LINK_LABELS.heroPsychologyToday,
        psychologyToday,
        "secondary",
        1,
      ),
    );
    contact.push(
      button(
        LEGACY_PLACEMENT_IDS.psychologyTodayContact,
        LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID,
        "contact",
        LEGACY_PUBLIC_LINK_LABELS.contactPsychologyToday,
        psychologyToday,
        "secondary",
        0,
      ),
    );
  }

  const order = (left: PublishedButton, right: PublishedButton) =>
    left.sortOrder - right.sortOrder || left.id.localeCompare(right.id);
  hero.sort(order);
  contact.sort(order);
  article.sort(order);

  return {
    status: "ready",
    source: "LEGACY",
    generation: 0,
    surfaces: [
      { surface: "hero", renderable: true, buttons: hero },
      { surface: "contact", renderable: true, buttons: contact },
      { surface: "article", renderable: true, buttons: article },
    ],
    diagnostics: sortedDiagnostics(diagnostics),
    snapshot: PUBLISHED_BUTTON_SNAPSHOT,
  };
}

function studioRead(snapshot: PublishedButtonSnapshot, generation: number): PublishedButtonsReady {
  const diagnostics = new Set<PublishedButtonDiagnostic>();
  const destinations = new Map(snapshot.destinations.map((row) => [row.id, row]));
  const grouped = new Map<ExternalLinkSurface, PublishedButtonPlacementRow[]>(
    EXTERNAL_LINK_SURFACES.map((surface) => [surface, []]),
  );

  for (const placement of snapshot.placements) {
    if (!isSurface(placement.surface)) {
      diagnostics.add("INVALID_SURFACE");
      continue;
    }
    grouped.get(placement.surface)?.push(placement);
  }

  const surfaces = EXTERNAL_LINK_SURFACES.map((surface) => {
    const rows = grouped.get(surface) ?? [];
    let blocked = false;
    const orders = new Set<number>();
    let primaryCount = 0;

    for (const row of rows) {
      if (!Number.isInteger(row.sortOrder) || row.sortOrder < 0) {
        diagnostics.add("INVALID_ORDER");
        blocked = true;
        continue;
      }
      if (orders.has(row.sortOrder)) {
        diagnostics.add("DUPLICATE_ORDER");
        blocked = true;
      }
      orders.add(row.sortOrder);
      if (row.emphasis === "primary") primaryCount += 1;
      else if (!isEmphasis(row.emphasis)) diagnostics.add("INVALID_EMPHASIS");
    }
    if (primaryCount > 1) {
      diagnostics.add("DUPLICATE_PRIMARY");
      blocked = true;
    }
    if (blocked) return { surface, renderable: false, buttons: [] as PublishedButton[] };

    const buttons: PublishedButton[] = [];
    for (const row of rows) {
      if (row.visible !== true) continue;
      if (!isEmphasis(row.emphasis)) continue;
      const label = plainLabel(row.label);
      if (!label) {
        diagnostics.add("INVALID_LABEL");
        continue;
      }
      const destination = destinations.get(row.linkId);
      if (!destination) {
        diagnostics.add("MISSING_DESTINATION");
        continue;
      }
      if (!destination.enabled) continue;
      const href = readExternalLinkUrl(destination.url);
      if (!href) {
        diagnostics.add("INVALID_URL");
        continue;
      }
      buttons.push(button(row.id, row.linkId, surface, label, href, row.emphasis, row.sortOrder));
    }

    buttons.sort((left, right) => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id));
    if (buttons.length > EXTERNAL_LINK_VISIBLE_CAPS[surface]) {
      diagnostics.add("VISIBLE_CAP");
      return { surface, renderable: false, buttons: [] as PublishedButton[] };
    }
    return { surface, renderable: true, buttons };
  });

  return {
    status: "ready",
    source: "STUDIO",
    generation,
    surfaces,
    diagnostics: sortedDiagnostics(diagnostics),
    snapshot: PUBLISHED_BUTTON_SNAPSHOT,
  };
}

/**
 * Interpret one already-loaded snapshot. Generation 0 does not read the
 * link rows. A greater generation does not read the profile URL columns.
 */
export function interpretPublishedButtonSnapshot(snapshot: PublishedButtonSnapshot): PublishedButtonsRead {
  if (!Number.isInteger(snapshot.workspaceCount) || snapshot.workspaceCount < 0) {
    return unavailable("snapshot-unreadable");
  }
  if (!Number.isInteger(snapshot.profileCount) || snapshot.profileCount < 0) {
    return unavailable("snapshot-unreadable");
  }
  if (!Array.isArray(snapshot.destinations) || !Array.isArray(snapshot.placements)) {
    return unavailable("snapshot-unreadable");
  }
  if (snapshot.workspaceCount === 0) return unavailable("workspace-missing");
  if (snapshot.workspaceCount !== 1) return unavailable("workspace-ambiguous");

  const generationRead = readButtonPublicationGeneration(
    snapshot.generation == null
      ? { buttonPublicationGeneration: Number.NaN }
      : { buttonPublicationGeneration: snapshot.generation },
  );
  if (generationRead.status !== "present") return unavailable("generation-invalid");
  if (generationRead.generation === 0) return legacyRead(snapshot);
  return studioRead(snapshot, generationRead.generation);
}

function wholeNumber(value: unknown): number | null {
  if (typeof value === "bigint") {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) return null;
    return Number(value);
  }
  if (typeof value === "number" && Number.isInteger(value)) return value;
  return null;
}

function nullableText(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value === "string") return value;
  return undefined;
}

function asRecordArray(value: unknown): Record<string, unknown>[] | null {
  let parsed = value;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed)) return null;
  const records: Record<string, unknown>[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    records.push(entry as Record<string, unknown>);
  }
  return records;
}

export function normalizePublishedButtonSnapshot(row: RawPublishedButtonSnapshotRow): PublishedButtonSnapshot | null {
  const workspaceCount = wholeNumber(row.workspaceCount);
  const profileCount = wholeNumber(row.profileCount);
  const headwayUrl = nullableText(row.headwayUrl);
  const psychologyTodayUrl = nullableText(row.psychologyTodayUrl);
  const destinationRecords = asRecordArray(row.destinations);
  const placementRecords = asRecordArray(row.placements);
  if (
    workspaceCount == null ||
    profileCount == null ||
    headwayUrl === undefined ||
    psychologyTodayUrl === undefined ||
    !destinationRecords ||
    !placementRecords
  ) {
    return null;
  }

  const generation = row.generation == null ? null : wholeNumber(row.generation);
  if (row.generation != null && generation == null) return null;

  const destinations: PublishedButtonDestinationRow[] = [];
  for (const record of destinationRecords) {
    if (typeof record.id !== "string" || typeof record.url !== "string" || typeof record.enabled !== "boolean") {
      return null;
    }
    destinations.push({ id: record.id, url: record.url, enabled: record.enabled });
  }

  const placements: PublishedButtonPlacementRow[] = [];
  for (const record of placementRecords) {
    const sortOrder = wholeNumber(record.sortOrder);
    if (
      typeof record.id !== "string" ||
      typeof record.linkId !== "string" ||
      typeof record.surface !== "string" ||
      typeof record.label !== "string" ||
      sortOrder == null ||
      typeof record.visible !== "boolean" ||
      typeof record.emphasis !== "string"
    ) {
      return null;
    }
    placements.push({
      id: record.id,
      linkId: record.linkId,
      surface: record.surface,
      label: record.label,
      sortOrder,
      visible: record.visible,
      emphasis: record.emphasis,
    });
  }

  return {
    workspaceCount,
    generation,
    profileCount,
    headwayUrl,
    psychologyTodayUrl,
    destinations,
    placements,
  };
}

/** Generation 0 buttons from profile columns. Preview frames use this. Public pages use `readPublishedButtons`. */
export function generationZeroPublishedButtons(profile: {
  headwayUrl?: string | null;
  psychologyTodayUrl?: string | null;
}): PublishedButtonsRead {
  return interpretPublishedButtonSnapshot({
    workspaceCount: 1,
    generation: 0,
    profileCount: 1,
    headwayUrl: profile.headwayUrl ?? null,
    psychologyTodayUrl: profile.psychologyTodayUrl ?? null,
    destinations: [],
    placements: [],
  });
}

/** Buttons for one surface. An unavailable read renders nothing and does not become generation 0. */
export function publishedButtonsOnSurface(
  read: PublishedButtonsRead,
  surface: ExternalLinkSurface,
): PublishedButton[] {
  if (read.status !== "ready") return [];
  const found = read.surfaces.find((item) => item.surface === surface);
  if (!found?.renderable) return [];
  return found.buttons;
}
