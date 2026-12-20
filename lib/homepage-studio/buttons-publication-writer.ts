/**
 * Private buttons-only publication writer (NFT-STUDIO-009-H6-D).
 *
 * One PostgreSQL transaction replaces the link snapshot, increments
 * buttonPublicationGeneration by one, bumps the canonical epoch, and writes
 * one audit row. A failure rolls all of those back.
 *
 * This module does not authenticate, read a feature flag, or expose a server
 * action. A future authenticated boundary must supply the actor.
 *
 * There is no durable operation id. A retry that still carries the old
 * generation or epoch is rejected. A later call with the new values is a
 * new publication, not a replay. AuditLog cannot enforce exactly-once.
 *
 * Fault points are for the disposable test harness. They are refused when
 * NODE_ENV is production.
 */

import type { Prisma } from "@prisma/client";
import { writeAuditLogTx } from "@/lib/audit";
import { planButtonsPublication } from "@/lib/homepage-studio/buttons-publication-plan";
import { BUTTON_PUBLICATION_GENERATION_MAX } from "@/lib/homepage-studio/button-publication-generation";
import {
  acquireHomepageCanonicalEpochLock,
  bumpHomepageCanonicalEpoch,
  HomepageCanonicalEpochError,
} from "@/lib/homepage-studio/canonical-epoch";
import { prisma } from "@/lib/prisma";
import { HOMEPAGE_STUDIO_STATE_KEY, type StudioActor } from "@/lib/homepage-studio/types";

export const BUTTONS_PUBLICATION_AUDIT_ACTION = "COMMIT_HOMEPAGE_STUDIO_BUTTONS";

export type ButtonsPublicationFaultPoint =
  | "after-placements-deleted"
  | "after-destinations-deleted"
  | "during-insertion"
  | "before-generation"
  | "before-epoch"
  | "before-audit";

export class ButtonsPublicationFaultStop extends Error {
  readonly point: ButtonsPublicationFaultPoint;

  constructor(point: ButtonsPublicationFaultPoint) {
    super(`Buttons publication fault stop: ${point}`);
    this.name = "ButtonsPublicationFaultStop";
    this.point = point;
  }
}

export type ButtonsPublicationInput = {
  actor: StudioActor;
  workspaceKey: string;
  expectedDraftRevision: number;
  expectedCanonicalEpoch: number;
  expectedGeneration: number;
};

export type ButtonsPublicationSuccess = {
  ok: true;
  workspaceKey: typeof HOMEPAGE_STUDIO_STATE_KEY;
  draftRevision: number;
  previousGeneration: number;
  generation: number;
  previousCanonicalEpoch: number;
  canonicalEpoch: number;
  destinationCount: number;
  placementCount: number;
};

export type ButtonsPublicationFailureCode =
  | "ACTOR_REQUIRED"
  | "WORKSPACE_KEY"
  | "WORKSPACE_MISSING"
  | "EPOCH_UNAVAILABLE"
  | "STALE_REVISION"
  | "STALE_GENERATION"
  | "STALE_EPOCH"
  | "INVALID_DRAFT"
  | "GENERATION_OVERFLOW"
  | "CONFLICT";

export type ButtonsPublicationFailure = {
  ok: false;
  code: ButtonsPublicationFailureCode;
  message: string;
  issues?: string[];
};

export type ButtonsPublicationResult = ButtonsPublicationSuccess | ButtonsPublicationFailure;

type LockedWorkspace = {
  draftRevision: number;
  draftJson: Prisma.JsonValue;
  buttonPublicationGeneration: number;
};

function wholeNumber(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function acceptedActor(actor: StudioActor | null | undefined): StudioActor | null {
  if (!actor?.id || !actor.email) return null;
  if (actor.id.trim() !== actor.id || actor.email.trim() !== actor.email) return null;
  return actor;
}

function fail(
  code: ButtonsPublicationFailureCode,
  message: string,
  issues?: string[],
): ButtonsPublicationFailure {
  return { ok: false, code, message, issues };
}

function stop(
  fault: ButtonsPublicationFaultPoint | undefined,
  point: ButtonsPublicationFaultPoint,
): void {
  if (fault === point) throw new ButtonsPublicationFaultStop(point);
}

/**
 * Publish the stored version 2 draft's buttons.
 * The draft argument is the database row read inside the transaction.
 */
export async function commitButtonsPublication(
  input: ButtonsPublicationInput,
  options?: { fault?: ButtonsPublicationFaultPoint },
): Promise<ButtonsPublicationResult> {
  if (options?.fault && process.env.NODE_ENV === "production") {
    throw new Error("Buttons publication fault injection is not available in production.");
  }

  const actor = acceptedActor(input.actor);
  if (!actor) {
    return fail("ACTOR_REQUIRED", "Buttons publication requires a trusted actor id and email.");
  }
  if (input.workspaceKey !== HOMEPAGE_STUDIO_STATE_KEY) {
    return fail("WORKSPACE_KEY", "Buttons publication uses the default Studio workspace only.");
  }
  if (
    !wholeNumber(input.expectedDraftRevision) ||
    !wholeNumber(input.expectedCanonicalEpoch) ||
    !wholeNumber(input.expectedGeneration)
  ) {
    return fail("STALE_REVISION", "Expected revision, epoch, and generation must be whole numbers.");
  }
  if (input.expectedGeneration >= BUTTON_PUBLICATION_GENERATION_MAX) {
    return fail(
      "GENERATION_OVERFLOW",
      "Button publication generation cannot advance past 2147483647. Nothing was written.",
    );
  }

  const fault = options?.fault;

  return prisma.$transaction(
    async (tx) => {
      let lockedEpoch: { id: string; epoch: number };
      try {
        lockedEpoch = await acquireHomepageCanonicalEpochLock(tx);
      } catch (error) {
        if (error instanceof HomepageCanonicalEpochError) {
          return fail("EPOCH_UNAVAILABLE", error.message);
        }
        throw error;
      }

      const workspaces = await tx.$queryRaw<LockedWorkspace[]>`
        SELECT
          "draftRevision",
          "draftJson",
          "buttonPublicationGeneration"
        FROM "HomepageStudioState"
        WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
        FOR UPDATE
      `;
      const workspace = workspaces[0];
      if (!workspace) {
        return fail("WORKSPACE_MISSING", "Homepage Studio workspace was not found. Nothing was written.");
      }
      if (workspace.draftRevision !== input.expectedDraftRevision) {
        return fail(
          "STALE_REVISION",
          "Draft revision does not match the stored workspace. Nothing was written.",
        );
      }
      if (workspace.buttonPublicationGeneration !== input.expectedGeneration) {
        return fail(
          "STALE_GENERATION",
          "Button publication generation does not match the stored workspace. Nothing was written.",
        );
      }
      if (lockedEpoch.epoch !== input.expectedCanonicalEpoch) {
        return fail(
          "STALE_EPOCH",
          "Canonical epoch does not match the stored epoch. Nothing was written.",
        );
      }
      if (workspace.buttonPublicationGeneration >= BUTTON_PUBLICATION_GENERATION_MAX) {
        return fail(
          "GENERATION_OVERFLOW",
          "Button publication generation cannot advance past 2147483647. Nothing was written.",
        );
      }

      const planned = planButtonsPublication(workspace.draftJson);
      if (!planned.ok) {
        return fail("INVALID_DRAFT", planned.reason, planned.issues);
      }
      const plan = planned.plan;
      const deleteOrder = plan.replacement.deleteOrder;
      const insertOrder = plan.replacement.insertOrder;
      if (
        deleteOrder[0] !== "placements" ||
        deleteOrder[1] !== "destinations" ||
        insertOrder[0] !== "destinations" ||
        insertOrder[1] !== "placements"
      ) {
        throw new Error("Buttons publication replacement order is not the restrict-safe order.");
      }

      await tx.externalLinkPlacement.deleteMany({});
      stop(fault, "after-placements-deleted");
      await tx.externalLink.deleteMany({});
      stop(fault, "after-destinations-deleted");

      let inserted = false;
      for (const destination of plan.destinations) {
        await tx.externalLink.create({
          data: {
            id: destination.id,
            url: destination.url,
            purpose: destination.purpose,
            enabled: destination.enabled,
          },
        });
        inserted = true;
        stop(fault, "during-insertion");
      }
      if (!inserted) stop(fault, "during-insertion");
      for (const placement of plan.placements) {
        await tx.externalLinkPlacement.create({
          data: {
            id: placement.id,
            linkId: placement.linkId,
            surface: placement.surface,
            label: placement.label,
            sortOrder: placement.sortOrder,
            visible: placement.visible,
            emphasis: placement.emphasis,
          },
        });
      }

      stop(fault, "before-generation");
      const generationRows = await tx.$queryRaw<Array<{ buttonPublicationGeneration: number }>>`
        UPDATE "HomepageStudioState"
        SET "buttonPublicationGeneration" = "buttonPublicationGeneration" + 1
        WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
          AND "draftRevision" = ${input.expectedDraftRevision}
          AND "buttonPublicationGeneration" = ${input.expectedGeneration}
          AND "buttonPublicationGeneration" < ${BUTTON_PUBLICATION_GENERATION_MAX}
        RETURNING "buttonPublicationGeneration"
      `;
      const generation = generationRows[0]?.buttonPublicationGeneration;
      if (generation !== input.expectedGeneration + 1) {
        throw new Error("Button publication generation did not advance by one.");
      }

      stop(fault, "before-epoch");
      const canonicalEpoch = await bumpHomepageCanonicalEpoch(tx);
      if (canonicalEpoch !== lockedEpoch.epoch + 1) {
        throw new Error("Canonical epoch did not advance by one.");
      }

      stop(fault, "before-audit");
      await writeAuditLogTx(tx, {
        actor,
        action: BUTTONS_PUBLICATION_AUDIT_ACTION,
        entity: "HomepageStudioState",
        entityId: HOMEPAGE_STUDIO_STATE_KEY,
        previousState: {
          draftRevision: workspace.draftRevision,
          generation: input.expectedGeneration,
          canonicalEpoch: lockedEpoch.epoch,
        },
        newState: {
          outcome: "committed",
          draftRevision: workspace.draftRevision,
          generation,
          canonicalEpoch,
          destinationCount: plan.destinations.length,
          placementCount: plan.placements.length,
          omittedUnreferencedDestinationIds: plan.omittedUnreferencedDestinationIds,
          surfaces: plan.surfaces.map((surface) => ({
            surface: surface.surface,
            visiblePlacementCount: surface.visiblePlacementCount,
            intentionallyEmpty: surface.intentionallyEmpty,
          })),
        },
      });

      return {
        ok: true as const,
        workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
        draftRevision: workspace.draftRevision,
        previousGeneration: input.expectedGeneration,
        generation,
        previousCanonicalEpoch: lockedEpoch.epoch,
        canonicalEpoch,
        destinationCount: plan.destinations.length,
        placementCount: plan.placements.length,
      };
    },
    { maxWait: 15_000, timeout: 20_000 },
  );
}
