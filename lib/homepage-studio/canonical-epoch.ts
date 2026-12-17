import type { Prisma } from "@prisma/client";
import {
  writeAuditLogTx,
  type AuditActor,
  type WriteAuditInput,
} from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { isHomepageCanonicalEpochWritesEnabled } from "@/lib/homepage-studio/flags";

/**
 * Canonical epoch + homepage CMS mutation transaction contract (NFT-STUDIO-009-H2).
 *
 * LOCK ORDER (required, always this sequence when epoch writes are active):
 * 1. pg_advisory_xact_lock(HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY)
 * 2. HomepageCanonicalEpoch singleton row FOR UPDATE
 * 3. Caller domain row locks (PractitionerProfile / PracticeDetail FOR UPDATE)
 * 4. Collection replace / field updates
 * 5. Epoch bump (epoch = epoch + 1)
 * 6. Durable audit insert (ALWAYS, inside the same transaction — H5.4)
 *
 * Advisory lock serializes collection replacements that lack stable row locks.
 * Epoch row lock + bump provides the concurrency token for Studio publish.
 *
 * When HOMEPAGE_CANONICAL_EPOCH_WRITES is unset/off:
 * - Mutations still run in a Prisma interactive transaction for atomic writes
 * - Step 1 (the advisory lock) STILL applies. It needs no table, so it is safe
 *   before H0 SQL is applied, and it is what stops two concurrent collection
 *   replacements (deleteMany + createMany) from interleaving into duplicated
 *   rows (found against real PostgreSQL in NFT-STUDIO-009-H5.3; the same race
 *   existed in the pre-H2 route code).
 * - Epoch table is not touched (safe before H0 SQL apply)
 *
 * AUDIT ATOMICITY (NFT-STUDIO-009-H5.4):
 * The audit row is ALWAYS written with `writeAuditLogTx` in the same
 * transaction as the content write, whether or not epoch writes are on. If the
 * audit insert fails, the content write (and any epoch bump) rolls back and the
 * error propagates to the caller. The former `best-effort` mode (commit first,
 * swallow audit failure) was removed: it let canonical content change with no
 * audit record, which unified publication cannot tolerate.
 */

export const HOMEPAGE_CANONICAL_EPOCH_KEY = "default" as const;

/** Stable signed 32-bit key space for homepage Studio advisory locks. */
export const HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY = 909_004_001;

export type HomepageCmsTx = Prisma.TransactionClient;

export type HomepageCmsMutationAudit = Omit<WriteAuditInput, "actor">;

export type RunHomepageCmsMutationInput<T> = {
  actor: AuditActor;
  /**
   * Build audit payload after the domain write succeeds (still inside the TX).
   */
  resolveAudit: (result: T) => HomepageCmsMutationAudit;
  run: (tx: HomepageCmsTx) => Promise<T>;
};

export type RunHomepageCmsMutationResult<T> = {
  data: T;
  /** Null when epoch participation is inactive for this request. */
  canonicalEpoch: number | null;
};

export class HomepageCanonicalEpochError extends Error {
  readonly code:
    | "EPOCH_TABLE_MISSING"
    | "EPOCH_ROW_MISSING"
    | "EPOCH_BUMP_FAILED";

  constructor(
    code: HomepageCanonicalEpochError["code"],
    message: string,
  ) {
    super(message);
    this.name = "HomepageCanonicalEpochError";
    this.code = code;
  }
}

function isMissingRelationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code?: unknown }).code) : "";
  if (code === "P2021" || code === "42P01") return true;
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return /HomepageCanonicalEpoch|does not exist|relation .* does not exist/i.test(
    message,
  );
}

/**
 * Step 1 only — transaction-scoped advisory lock. Table-free, so it is valid
 * before H0 SQL is applied and while epoch writes are inactive.
 */
export async function acquireHomepageStudioAdvisoryLock(
  tx: HomepageCmsTx,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY})`;
}

/** Acquire advisory lock then lock the epoch singleton (steps 1–2). */
export async function acquireHomepageCanonicalEpochLock(
  tx: HomepageCmsTx,
): Promise<{ id: string; epoch: number }> {
  await acquireHomepageStudioAdvisoryLock(tx);

  try {
    const rows = await tx.$queryRaw<Array<{ id: string; epoch: number }>>`
      SELECT "id", "epoch"
      FROM "HomepageCanonicalEpoch"
      WHERE "key" = ${HOMEPAGE_CANONICAL_EPOCH_KEY}
      FOR UPDATE
    `;

    if (!rows[0]) {
      throw new HomepageCanonicalEpochError(
        "EPOCH_ROW_MISSING",
        'HomepageCanonicalEpoch row for key "default" is missing. Re-apply H0 SQL seed before enabling HOMEPAGE_CANONICAL_EPOCH_WRITES.',
      );
    }

    return rows[0];
  } catch (error) {
    if (error instanceof HomepageCanonicalEpochError) throw error;
    if (isMissingRelationError(error)) {
      throw new HomepageCanonicalEpochError(
        "EPOCH_TABLE_MISSING",
        "HomepageCanonicalEpoch table is missing. Apply H0 SQL before enabling HOMEPAGE_CANONICAL_EPOCH_WRITES.",
      );
    }
    throw error;
  }
}

/** Step 5 — bump epoch after successful domain writes. */
export async function bumpHomepageCanonicalEpoch(
  tx: HomepageCmsTx,
): Promise<number> {
  try {
    const rows = await tx.$queryRaw<Array<{ epoch: number }>>`
      UPDATE "HomepageCanonicalEpoch"
      SET
        "epoch" = "epoch" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
      WHERE "key" = ${HOMEPAGE_CANONICAL_EPOCH_KEY}
      RETURNING "epoch"
    `;

    if (!rows[0] || typeof rows[0].epoch !== "number") {
      throw new HomepageCanonicalEpochError(
        "EPOCH_BUMP_FAILED",
        "HomepageCanonicalEpoch bump did not return a new epoch.",
      );
    }

    return rows[0].epoch;
  } catch (error) {
    if (error instanceof HomepageCanonicalEpochError) throw error;
    if (isMissingRelationError(error)) {
      throw new HomepageCanonicalEpochError(
        "EPOCH_TABLE_MISSING",
        "HomepageCanonicalEpoch table is missing during epoch bump.",
      );
    }
    throw error;
  }
}

/** Read-only probe for publish readiness (no lock / no bump). */
export async function probeHomepageCanonicalEpochTable(
  client: { $queryRaw: HomepageCmsTx["$queryRaw"] } = prisma,
): Promise<{ ok: true; epoch: number } | { ok: false; reason: string }> {
  try {
    const rows = await client.$queryRaw<Array<{ epoch: number }>>`
      SELECT "epoch"
      FROM "HomepageCanonicalEpoch"
      WHERE "key" = ${HOMEPAGE_CANONICAL_EPOCH_KEY}
      LIMIT 1
    `;
    if (!rows[0] || typeof rows[0].epoch !== "number") {
      return {
        ok: false,
        reason:
          'HomepageCanonicalEpoch singleton row for key "default" was not found.',
      };
    }
    return { ok: true, epoch: rows[0].epoch };
  } catch (error) {
    if (isMissingRelationError(error)) {
      return {
        ok: false,
        reason: "HomepageCanonicalEpoch table does not exist (H0 SQL not applied).",
      };
    }
    return {
      ok: false,
      reason:
        error instanceof Error
          ? error.message
          : "Unknown error probing HomepageCanonicalEpoch.",
    };
  }
}

/**
 * Run a supported homepage CMS mutation under the H2 transaction contract.
 */
export async function runHomepageCmsMutation<T>(
  input: RunHomepageCmsMutationInput<T>,
): Promise<RunHomepageCmsMutationResult<T>> {
  const epochWritesEnabled = isHomepageCanonicalEpochWritesEnabled();

  const committed = await prisma.$transaction(async (tx) => {
    if (epochWritesEnabled) {
      await acquireHomepageCanonicalEpochLock(tx);
    } else {
      await acquireHomepageStudioAdvisoryLock(tx);
    }

    const data = await input.run(tx);
    const audit = input.resolveAudit(data);

    let canonicalEpoch: number | null = null;
    if (epochWritesEnabled) {
      canonicalEpoch = await bumpHomepageCanonicalEpoch(tx);
    }

    // Durable and atomic: a failure here rolls back the content write + bump.
    await writeAuditLogTx(tx, {
      actor: input.actor,
      ...audit,
    });

    return { data, canonicalEpoch };
  });

  return {
    data: committed.data,
    canonicalEpoch: committed.canonicalEpoch,
  };
}
