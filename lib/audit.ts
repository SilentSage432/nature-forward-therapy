import {
  evaluateRuntimeRollbackEligibility,
  evaluateStaticRollbackEligibility,
  parseAuditSnapshot,
} from "@/lib/audit-rollback-eligibility";
import { resolveOptionalSnapshotContactField } from "@/lib/profile-contact";
// NOTE: canonical-epoch imports `writeAuditLogTx` from this module. The cycle is
// safe because both sides only call each other's exports at call time, never at
// module-evaluation time.
import { runHomepageCmsMutation } from "@/lib/homepage-studio/canonical-epoch";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export type AuditActor = {
  id: string;
  email: string;
};

export type WriteAuditInput = {
  actor: AuditActor;
  action: string;
  entity: string;
  entityId?: string | null;
  previousState?: unknown;
  newState?: unknown;
};

export type AuditLogRecord = {
  id: string;
  userId: string;
  userEmail: string;
  action: string;
  entity: string;
  entityId: string | null;
  previousState: string | null;
  newState: string | null;
  createdAt: string;
};

function snapshot(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

function auditCreateData(input: WriteAuditInput) {
  return {
    userId: input.actor.id,
    userEmail: input.actor.email,
    action: input.action,
    entity: input.entity,
    entityId: input.entityId ?? null,
    previousState: snapshot(input.previousState),
    newState: snapshot(input.newState),
  };
}

/**
 * Minimal transaction client surface for durable in-TX audit writes.
 * Compatible with Prisma interactive transaction clients.
 */
export type AuditTransactionClient = {
  auditLog: {
    create: (args: {
      data: ReturnType<typeof auditCreateData>;
    }) => Promise<unknown>;
  };
};

/**
 * Transaction-compatible audit writer for unified Studio publication.
 *
 * - Uses only the provided transaction client (never the global prisma singleton).
 * - Propagates database failures so the surrounding transaction can roll back.
 * - Does not swallow exceptions.
 *
 * Existing `writeAuditLog` remains best-effort for legacy callers.
 */
export async function writeAuditLogTx(
  tx: AuditTransactionClient,
  input: WriteAuditInput,
): Promise<void> {
  await tx.auditLog.create({
    data: auditCreateData(input),
  });
}

/** Best-effort audit helper for legacy CMS/ops paths. Failures are logged only. */
export async function writeAuditLog(input: WriteAuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: auditCreateData(input),
    });
  } catch (error) {
    console.error("[audit-log]", error);
  }
}

export async function listAuditLogs(options?: {
  q?: string;
  entity?: string;
  limit?: number;
}): Promise<AuditLogRecord[]> {
  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
  const q = options?.q?.trim();
  const entity = options?.entity?.trim();

  const rows = await prisma.auditLog.findMany({
    where: {
      AND: [
        entity ? { entity } : {},
        q
          ? {
              OR: [
                { action: { contains: q, mode: "insensitive" } },
                { entity: { contains: q, mode: "insensitive" } },
                { userEmail: { contains: q, mode: "insensitive" } },
                { entityId: { contains: q, mode: "insensitive" } },
              ],
            }
          : {},
      ],
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    userEmail: row.userEmail,
    action: row.action,
    entity: row.entity,
    entityId: row.entityId,
    previousState: row.previousState,
    newState: row.newState,
    createdAt: row.createdAt.toISOString(),
  }));
}

type JsonRecord = Record<string, unknown>;

function stripMeta(record: JsonRecord): JsonRecord {
  const next = { ...record };
  delete next.id;
  delete next.createdAt;
  delete next.updatedAt;
  return next;
}

function asPlainRecord(value: unknown): JsonRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as JsonRecord;
}

class RollbackGuardError extends Error {
  readonly operatorMessage: string;

  constructor(message: string) {
    super(message);
    this.name = "RollbackGuardError";
    this.operatorMessage = message;
  }
}

type RollbackDb = Prisma.TransactionClient;

const ROLLBACK_TX = { maxWait: 10_000, timeout: 15_000 } as const;

async function lockRollbackTarget(
  tx: RollbackDb,
  entity: string,
  entityId: string,
): Promise<void> {
  if (entity === "BlogPost") {
    await tx.$executeRaw`SELECT 1 FROM "BlogPost" WHERE "id" = ${entityId} FOR UPDATE`;
    return;
  }
  if (entity === "BookshelfItem") {
    await tx.$executeRaw`SELECT 1 FROM "BookshelfItem" WHERE "id" = ${entityId} FOR UPDATE`;
    return;
  }
  if (entity === "PractitionerProfile") {
    await tx.$executeRaw`SELECT 1 FROM "PractitionerProfile" WHERE "id" = ${entityId} FOR UPDATE`;
    return;
  }
  if (entity === "AnnouncementBanner") {
    await tx.$executeRaw`SELECT 1 FROM "AnnouncementBanner" WHERE "id" = ${entityId} FOR UPDATE`;
    return;
  }
  if (entity === "SiteConfig") {
    await tx.$executeRaw`SELECT 1 FROM "SiteConfig" WHERE "id" = ${entityId} FOR UPDATE`;
    return;
  }
  if (entity === "PracticeDetail") {
    await tx.$executeRaw`SELECT 1 FROM "PracticeDetail" WHERE "id" = ${entityId} FOR UPDATE`;
    // SHARE ROW EXCLUSIVE blocks concurrent insurance INSERT/UPDATE/DELETE
    // while still allowing ordinary reads. Practice writers already serialize
    // on the PracticeDetail row; this also covers the insurance collection.
    await tx.$executeRaw`LOCK TABLE "Insurance" IN SHARE ROW EXCLUSIVE MODE`;
  }
}

async function loadCurrentRollbackTarget(
  db: RollbackDb,
  entity: string,
  entityId: string,
): Promise<JsonRecord | null> {
  if (entity === "BlogPost") {
    const row = await db.blogPost.findUnique({ where: { id: entityId } });
    return asPlainRecord(row);
  }
  if (entity === "BookshelfItem") {
    const row = await db.bookshelfItem.findUnique({
      where: { id: entityId },
    });
    return asPlainRecord(row);
  }
  if (entity === "PractitionerProfile") {
    const row = await db.practitionerProfile.findUnique({
      where: { id: entityId },
    });
    return asPlainRecord(row);
  }
  if (entity === "AnnouncementBanner") {
    const row = await db.announcementBanner.findUnique({
      where: { id: entityId },
    });
    return asPlainRecord(row);
  }
  if (entity === "SiteConfig") {
    const row = await db.siteConfig.findUnique({ where: { id: entityId } });
    return asPlainRecord(row);
  }
  if (entity === "PracticeDetail") {
    const row = await db.practiceDetail.findUnique({
      where: { id: entityId },
    });
    if (!row) return null;
    const insurances = await db.insurance.findMany({
      orderBy: { sortOrder: "asc" },
    });
    return { ...row, insurances };
  }
  return null;
}

async function assertRuntimeRollbackSafe(
  tx: RollbackDb,
  log: {
    id: string;
    entity: string;
    createdAt: Date;
    newState: string | null;
  },
  eligibility: {
    entity:
      | "BlogPost"
      | "BookshelfItem"
      | "PractitionerProfile"
      | "AnnouncementBanner"
      | "SiteConfig"
      | "PracticeDetail";
    entityId: string;
    previous: Record<string, unknown>;
  },
): Promise<void> {
  await lockRollbackTarget(tx, log.entity, eligibility.entityId);
  const current = await loadCurrentRollbackTarget(
    tx,
    log.entity,
    eligibility.entityId,
  );
  const laterAudit = await tx.auditLog.findFirst({
    where: {
      entity: log.entity,
      entityId: eligibility.entityId,
      id: { not: log.id },
      createdAt: { gt: log.createdAt },
    },
    select: { id: true },
  });
  const runtime = evaluateRuntimeRollbackEligibility({
    entity: eligibility.entity,
    previous: eligibility.previous,
    newStateRaw: log.newState,
    current,
    laterAuditExists: Boolean(laterAudit),
  });
  if (!runtime.eligible) {
    throw new RollbackGuardError(runtime.message);
  }
}

export async function rollbackAuditLog(
  auditId: string,
  actor: AuditActor,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  try {
    const log = await prisma.auditLog.findUnique({ where: { id: auditId } });
    if (!log) {
      return { ok: false, message: "Audit entry not found." };
    }

    const eligibility = evaluateStaticRollbackEligibility(log);
    if (!eligibility.eligible) {
      return { ok: false, message: eligibility.message };
    }

    const { entityId, previous, snapshot } = eligibility;
    const priorNew: unknown = parseAuditSnapshot(log.newState);

    switch (log.entity) {
      case "BlogPost": {
        const data = stripMeta(snapshot);
        await prisma.$transaction(async (tx) => {
          await assertRuntimeRollbackSafe(tx, log, eligibility);
          const restored = await tx.blogPost.update({
            where: { id: entityId },
            data: {
              title: String(data.title ?? ""),
              slug: String(data.slug ?? ""),
              excerpt: String(data.excerpt ?? ""),
              content: String(data.content ?? ""),
              category: String(data.category ?? ""),
              coverImage:
                data.coverImage === null || data.coverImage === undefined
                  ? null
                  : String(data.coverImage),
              published: Boolean(data.published),
              publishedAt: data.publishedAt
                ? new Date(String(data.publishedAt))
                : null,
            },
          });
          await writeAuditLogTx(tx, {
            actor,
            action: "ROLLBACK",
            entity: log.entity,
            entityId,
            previousState: priorNew,
            newState: restored,
          });
        }, ROLLBACK_TX);
        break;
      }
      case "BookshelfItem": {
        const data = stripMeta(snapshot);
        await prisma.$transaction(async (tx) => {
          await assertRuntimeRollbackSafe(tx, log, eligibility);
          const restored = await tx.bookshelfItem.update({
            where: { id: entityId },
            data: {
              title: String(data.title ?? ""),
              author: String(data.author ?? ""),
              type: String(data.type ?? "Book"),
              category: String(data.category ?? ""),
              coverImage:
                data.coverImage === null || data.coverImage === undefined
                  ? null
                  : String(data.coverImage),
              personalNote: String(data.personalNote ?? ""),
              externalUrl:
                data.externalUrl === null || data.externalUrl === undefined
                  ? null
                  : String(data.externalUrl),
              published: Boolean(data.published ?? true),
            },
          });
          await writeAuditLogTx(tx, {
            actor,
            action: "ROLLBACK",
            entity: log.entity,
            entityId,
            previousState: priorNew,
            newState: restored,
          });
        }, ROLLBACK_TX);
        break;
      }
      case "PractitionerProfile": {
        const data = stripMeta(snapshot);
        const updateData: Prisma.PractitionerProfileUpdateInput = {
          name: String(data.name ?? ""),
          credentials: String(data.credentials ?? ""),
          location: String(data.location ?? ""),
          tagline: String(data.tagline ?? ""),
          bio: String(data.bio ?? ""),
          bioHighlight: String(data.bioHighlight ?? ""),
          headshotPath: String(data.headshotPath ?? ""),
          headwayUrl: String(data.headwayUrl ?? ""),
          psychologyTodayUrl: String(data.psychologyTodayUrl ?? ""),
          heroBackgroundUrl: String(data.heroBackgroundUrl ?? ""),
          aboutImageUrl: String(data.aboutImageUrl ?? ""),
          specialtiesImageUrl: String(data.specialtiesImageUrl ?? ""),
          contactImageUrl: String(data.contactImageUrl ?? ""),
          footerCredit: String(data.footerCredit ?? ""),
        };

        // Historical snapshots may omit contact fields. Absent ≠ null:
        // only write phone/fax/publicEmail when the snapshot owns the key.
        for (const key of ["phone", "fax", "publicEmail"] as const) {
          const resolved = resolveOptionalSnapshotContactField(data, key);
          if (resolved.present) {
            updateData[key] = resolved.value;
          }
        }

        // H5.4: canonical homepage write → shared mutation contract (advisory
        // lock, epoch bump when enabled, durable ROLLBACK audit in the same TX).
        // Runtime eligibility is re-checked only after those locks are held.
        const profileId = entityId;
        await runHomepageCmsMutation({
          actor,
          run: async (tx) => {
            await tx.$executeRaw`
              SELECT 1 FROM "PractitionerProfile" WHERE "id" = ${profileId} FOR UPDATE
            `;
            await assertRuntimeRollbackSafe(tx, log, eligibility);
            return tx.practitionerProfile.update({
              where: { id: profileId },
              data: updateData,
            });
          },
          resolveAudit: (updated) => ({
            action: "ROLLBACK",
            entity: log.entity,
            entityId: profileId,
            previousState: priorNew,
            newState: updated,
          }),
        });
        break;
      }
      case "AnnouncementBanner": {
        const data = stripMeta(snapshot);
        await prisma.$transaction(async (tx) => {
          await assertRuntimeRollbackSafe(tx, log, eligibility);
          const restored = await tx.announcementBanner.update({
            where: { id: entityId },
            data: {
              text: String(data.text ?? ""),
              link:
                data.link === null || data.link === undefined
                  ? null
                  : String(data.link),
              linkText:
                data.linkText === null || data.linkText === undefined
                  ? null
                  : String(data.linkText),
              isActive: Boolean(data.isActive),
              isDismissible: Boolean(data.isDismissible),
              alignment: String(data.alignment ?? "center"),
              theme: String(data.theme ?? "amber"),
              fontStyle: String(data.fontStyle ?? "sans"),
            },
          });
          await writeAuditLogTx(tx, {
            actor,
            action: "ROLLBACK",
            entity: log.entity,
            entityId,
            previousState: priorNew,
            newState: restored,
          });
        }, ROLLBACK_TX);
        break;
      }
      case "SiteConfig": {
        const data = stripMeta(snapshot);
        await prisma.$transaction(async (tx) => {
          await assertRuntimeRollbackSafe(tx, log, eligibility);
          const restored = await tx.siteConfig.update({
            where: { id: entityId },
            data: {
              siteTitle: String(data.siteTitle ?? ""),
              siteDescription: String(data.siteDescription ?? ""),
            },
          });
          await writeAuditLogTx(tx, {
            actor,
            action: "ROLLBACK",
            entity: log.entity,
            entityId,
            previousState: priorNew,
            newState: restored,
          });
        }, ROLLBACK_TX);
        break;
      }
      case "PracticeDetail": {
        const data = stripMeta(snapshot);
        // H5.4: canonical homepage write → shared mutation contract. The
        // insurance collection is replaced atomically with the practice row.
        const practiceId = entityId;
        const practiceData = {
          expertise: (data.expertise as object) ?? [],
          paymentMethods: (data.paymentMethods as object) ?? [],
          therapyTypes: (data.therapyTypes as object) ?? [],
          processSteps: (data.processSteps as object) ?? [],
        };
        const insuranceRows = Array.isArray(previous.insurances)
          ? previous.insurances
              .map((row, index) => {
                if (typeof row === "string") {
                  return { name: row, sortOrder: index };
                }
                if (row && typeof row === "object" && "name" in row) {
                  return {
                    name: String((row as { name: unknown }).name),
                    sortOrder:
                      typeof (row as { sortOrder?: unknown }).sortOrder ===
                      "number"
                        ? (row as { sortOrder: number }).sortOrder
                        : index,
                  };
                }
                return null;
              })
              .filter((row): row is { name: string; sortOrder: number } =>
                Boolean(row?.name),
              )
          : null;

        await runHomepageCmsMutation({
          actor,
          run: async (tx) => {
            await tx.$executeRaw`
              SELECT 1 FROM "PracticeDetail" WHERE "id" = ${practiceId} FOR UPDATE
            `;
            await assertRuntimeRollbackSafe(tx, log, eligibility);
            const updated = await tx.practiceDetail.update({
              where: { id: practiceId },
              data: practiceData,
            });

            // Restore insurance list only when the snapshot includes it.
            if (insuranceRows) {
              await tx.insurance.deleteMany();
              if (insuranceRows.length > 0) {
                await tx.insurance.createMany({ data: insuranceRows });
              }
            }
            return updated;
          },
          resolveAudit: (updated) => ({
            action: "ROLLBACK",
            entity: log.entity,
            entityId: practiceId,
            previousState: priorNew,
            newState: updated,
          }),
        });
        break;
      }
      default:
        return {
          ok: false,
          message: `Rollback is not supported for entity “${log.entity}”.`,
        };
    }

    return {
      ok: true,
      message: `Reverted ${log.entity} to the prior snapshot.`,
    };
  } catch (error) {
    if (error instanceof RollbackGuardError) {
      return { ok: false, message: error.operatorMessage };
    }
    console.error("[audit-rollback]", error);
    return {
      ok: false,
      message: "Rollback failed.",
    };
  }
}
