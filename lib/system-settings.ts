import { unstable_cache, unstable_noStore as noStore } from "next/cache";
import { connection } from "next/server";
import type { Prisma } from "@prisma/client";
import { writeAuditLogTx, type AuditActor } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import {
  CACHE_TAGS,
  MAINTENANCE_REVALIDATE_SECONDS,
} from "@/lib/public-cache-shared";
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  SETTING_KEYS,
  type MaintenanceState,
} from "@/lib/system-settings-shared";

export type OpsAuditActor = AuditActor & {
  role: string;
};

export {
  DEFAULT_MAINTENANCE_MESSAGE,
  SETTING_KEYS,
  isMaintenanceExemptPath,
  isPublicContentPath,
  shouldRedirectInactiveMaintenanceVisit,
  type MaintenanceState,
} from "@/lib/system-settings-shared";

function parseEnabledFlag(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1" || normalized === "yes";
  }
  return false;
}

function parseMaintenanceRaw(raw: string | null | undefined): MaintenanceState {
  if (!raw) {
    return { enabled: false, message: DEFAULT_MAINTENANCE_MESSAGE };
  }

  try {
    const parsed = JSON.parse(raw) as {
      enabled?: unknown;
      message?: unknown;
    };
    const message =
      typeof parsed.message === "string" && parsed.message.trim()
        ? parsed.message.trim()
        : DEFAULT_MAINTENANCE_MESSAGE;
    return {
      enabled: parseEnabledFlag(parsed.enabled),
      message,
    };
  } catch {
    return {
      enabled: parseEnabledFlag(raw),
      message: DEFAULT_MAINTENANCE_MESSAGE,
    };
  }
}

export async function getSystemSetting(key: string): Promise<string | null> {
  noStore();
  await connection();
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}

export async function setSystemSetting(
  key: string,
  value: string,
): Promise<void> {
  noStore();
  await connection();
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

async function readMaintenanceModeFromDb(): Promise<MaintenanceState> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: SETTING_KEYS.MAINTENANCE_MODE },
  });
  return parseMaintenanceRaw(row?.value);
}

/**
 * Cross-request cached maintenance flag for proxy / public enforcement.
 * Invalidated via revalidateTag(CACHE_TAGS.maintenance) on toggle.
 */
export const getMaintenanceModeCached = unstable_cache(
  readMaintenanceModeFromDb,
  ["maintenance-mode"],
  {
    revalidate: MAINTENANCE_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.maintenance],
  },
);

/** Uncached read for admin control plane UIs that need immediate accuracy. */
export async function getMaintenanceMode(): Promise<MaintenanceState> {
  noStore();
  await connection();
  return readMaintenanceModeFromDb();
}

const DEFAULT_MAINTENANCE_STATE: MaintenanceState = {
  enabled: false,
  message: DEFAULT_MAINTENANCE_MESSAGE,
};

async function lockSystemSetting(
  tx: Prisma.TransactionClient,
  key: string,
  initialValue: string,
): Promise<string> {
  await tx.$executeRaw`
    INSERT INTO "SystemSetting" ("key", "value", "updatedAt")
    VALUES (${key}, ${initialValue}, NOW())
    ON CONFLICT ("key") DO NOTHING
  `;

  const rows = await tx.$queryRaw<Array<{ value: string }>>`
    SELECT "value"
    FROM "SystemSetting"
    WHERE "key" = ${key}
    FOR UPDATE
  `;

  if (!rows[0]) {
    throw new Error("System setting lock failed.");
  }

  return rows[0].value;
}

function parseSessionEpoch(raw: string | null | undefined): number {
  const n = Number(raw ?? "0");
  return Number.isFinite(n) ? n : 0;
}

export async function setMaintenanceMode(
  enabled: boolean,
  message: string | undefined,
  actor: OpsAuditActor,
): Promise<MaintenanceState> {
  return prisma.$transaction(async (tx) => {
    const current = parseMaintenanceRaw(
      await lockSystemSetting(
        tx,
        SETTING_KEYS.MAINTENANCE_MODE,
        JSON.stringify(DEFAULT_MAINTENANCE_STATE),
      ),
    );
    const next: MaintenanceState = {
      // Preserve explicit false — never coerce via truthiness alone.
      enabled: enabled === true,
      message:
        (typeof message === "string" && message.trim()) ||
        current.message ||
        DEFAULT_MAINTENANCE_MESSAGE,
    };

    const enabledChanged = current.enabled !== next.enabled;
    const messageChanged = current.message !== next.message;

    if (!enabledChanged && !messageChanged) {
      return current;
    }

    await tx.systemSetting.update({
      where: { key: SETTING_KEYS.MAINTENANCE_MODE },
      data: { value: JSON.stringify(next) },
    });

    const metadata = {
      previousEnabled: current.enabled,
      enabled: next.enabled,
      messageChanged,
      actorRole: actor.role,
    };

    if (enabledChanged) {
      await writeAuditLogTx(tx, {
        actor,
        action: next.enabled ? "MAINTENANCE_ENABLED" : "MAINTENANCE_DISABLED",
        entity: "SystemSetting",
        entityId: SETTING_KEYS.MAINTENANCE_MODE,
        newState: metadata,
      });
    }

    if (messageChanged) {
      await writeAuditLogTx(tx, {
        actor,
        action: "MAINTENANCE_MESSAGE_UPDATED",
        entity: "SystemSetting",
        entityId: SETTING_KEYS.MAINTENANCE_MODE,
        newState: metadata,
      });
    }

    return next;
  });
}

export async function getSessionEpoch(): Promise<number> {
  noStore();
  const raw = await getSystemSetting(SETTING_KEYS.SESSION_EPOCH);
  const n = Number(raw ?? "0");
  return Number.isFinite(n) ? n : 0;
}

let sessionEpochCache: { value: number; at: number } | null = null;

/** Short TTL cache so JWT callbacks don't hit Postgres on every request. */
export async function getSessionEpochCached(): Promise<number> {
  const now = Date.now();
  if (sessionEpochCache && now - sessionEpochCache.at < 5000) {
    return sessionEpochCache.value;
  }
  const value = await getSessionEpoch();
  sessionEpochCache = { value, at: now };
  return value;
}

export async function bumpSessionEpoch(actor: OpsAuditActor): Promise<number> {
  const next = await prisma.$transaction(async (tx) => {
    const previousEpoch = parseSessionEpoch(
      await lockSystemSetting(tx, SETTING_KEYS.SESSION_EPOCH, "0"),
    );
    const nextEpoch = previousEpoch + 1;

    await tx.systemSetting.update({
      where: { key: SETTING_KEYS.SESSION_EPOCH },
      data: { value: String(nextEpoch) },
    });

    await writeAuditLogTx(tx, {
      actor,
      action: "SESSION_EPOCH_BUMPED",
      entity: "SystemSetting",
      entityId: SETTING_KEYS.SESSION_EPOCH,
      newState: {
        previousEpoch,
        nextEpoch,
        actorRole: actor.role,
      },
    });

    return nextEpoch;
  });

  sessionEpochCache = { value: next, at: Date.now() };
  return next;
}

export async function getDevAnnouncement(): Promise<string> {
  return (await getSystemSetting(SETTING_KEYS.DEV_ANNOUNCEMENT)) ?? "";
}

export async function setDevAnnouncement(value: string): Promise<string> {
  const trimmed = value.trim();
  await setSystemSetting(SETTING_KEYS.DEV_ANNOUNCEMENT, trimmed);
  return trimmed;
}
