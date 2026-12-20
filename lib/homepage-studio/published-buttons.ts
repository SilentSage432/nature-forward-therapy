/**
 * Generation-aware public button reader (NFT-STUDIO-009-H6-E, wired in H6-J).
 *
 * One SQL statement reads the workspace generation, the legacy profile URL
 * columns, and the committed external-link rows. PostgreSQL gives that
 * statement one snapshot, so the result cannot mix a generation from one
 * committed publication with links from another.
 *
 * Public pages call this once and pass the surfaces down. They do not
 * interpret generation themselves. A second call is a new statement and
 * may observe a later commit.
 */

import type { Prisma, PrismaClient } from "@prisma/client";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";
import {
  normalizePublishedButtonSnapshot,
  type RawPublishedButtonSnapshotRow,
} from "@/lib/public-booking-buttons";
import { prisma } from "@/lib/prisma";

export {
  PUBLISHED_BUTTON_DIAGNOSTICS,
  PUBLISHED_BUTTON_SNAPSHOT,
  generationZeroPublishedButtons,
  interpretPublishedButtonSnapshot,
  normalizePublishedButtonSnapshot,
  publishedButtonsOnSurface,
  unavailablePublishedButtons,
  type PublishedButton,
  type PublishedButtonDestinationRow,
  type PublishedButtonDiagnostic,
  type PublishedButtonPlacementRow,
  type PublishedButtonSnapshot,
  type PublishedButtonSurface,
  type PublishedButtonsRead,
  type PublishedButtonsReady,
  type PublishedButtonsUnavailable,
  type RawPublishedButtonSnapshotRow,
} from "@/lib/public-booking-buttons";

import {
  interpretPublishedButtonSnapshot,
  unavailablePublishedButtons,
  type PublishedButtonsRead,
} from "@/lib/public-booking-buttons";

type PublishedButtonQueryClient = Pick<PrismaClient | Prisma.TransactionClient, "$queryRaw">;

/**
 * Read one coherent button snapshot. Pass a transaction client only when
 * the caller already owns that transaction. The default client issues one
 * statement and does not open a transaction of its own.
 */
export async function readPublishedButtons(
  client: PublishedButtonQueryClient = prisma,
): Promise<PublishedButtonsRead> {
  const key = HOMEPAGE_STUDIO_STATE_KEY;
  const rows = await client.$queryRaw<RawPublishedButtonSnapshotRow[]>`
      SELECT
        (SELECT COUNT(*)::int FROM public."HomepageStudioState" WHERE "key" = ${key}) AS "workspaceCount",
        (SELECT "buttonPublicationGeneration" FROM public."HomepageStudioState" WHERE "key" = ${key}) AS "generation",
        (SELECT COUNT(*)::int FROM (
          SELECT 1 FROM public."PractitionerProfile" ORDER BY "createdAt" ASC LIMIT 1
        ) profile_row) AS "profileCount",
        (SELECT "headwayUrl" FROM public."PractitionerProfile" ORDER BY "createdAt" ASC LIMIT 1) AS "headwayUrl",
        (SELECT "psychologyTodayUrl" FROM public."PractitionerProfile" ORDER BY "createdAt" ASC LIMIT 1) AS "psychologyTodayUrl",
        COALESCE((
          SELECT json_agg(json_build_object(
            'id', destination.id,
            'url', destination.url,
            'enabled', destination.enabled
          ) ORDER BY destination.id)
          FROM public."ExternalLink" destination
        ), '[]'::json) AS "destinations",
        COALESCE((
          SELECT json_agg(json_build_object(
            'id', placement.id,
            'linkId', placement."linkId",
            'surface', placement.surface::text,
            'label', placement.label,
            'sortOrder', placement."sortOrder",
            'visible', placement.visible,
            'emphasis', placement.emphasis::text
          ) ORDER BY placement.surface::text, placement."sortOrder", placement.id)
          FROM public."ExternalLinkPlacement" placement
      ), '[]'::json) AS "placements"
  `;

  const row = rows[0];
  if (!row) return unavailablePublishedButtons("snapshot-unreadable");
  const snapshot = normalizePublishedButtonSnapshot(row);
  if (!snapshot) return unavailablePublishedButtons("snapshot-unreadable");
  return interpretPublishedButtonSnapshot(snapshot);
}
