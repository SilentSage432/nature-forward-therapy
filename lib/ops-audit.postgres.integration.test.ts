/**
 * NFT-STUDIO-010-E-C-B — disposable PostgreSQL verification of maintenance
 * and session-epoch audit transactions. Runs only against the owned H6-I
 * suite database.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";
import { DEFAULT_MAINTENANCE_MESSAGE } from "@/lib/system-settings-shared";

const rawUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";
const enabled = classifyStudioDatabaseUrl(rawUrl) === "suite";

if (enabled) {
  process.env.DATABASE_URL = rawUrl;
  process.env.DIRECT_URL = rawUrl;
  assertStudioSuiteDatabaseEnvironment(process.env);
}

const actor = {
  id: "010ecb-developer",
  email: "010ecb@example.test",
  role: "DEVELOPER",
};
const otherActor = {
  id: "010ecb-developer-b",
  email: "010ecb-b@example.test",
  role: "DEVELOPER",
};

const MAINTENANCE_KEY = "MAINTENANCE_MODE";
const EPOCH_KEY = "SESSION_EPOCH";

let probe: PrismaClient;
let holder: PrismaClient;
let settings: typeof import("@/lib/system-settings");
let savedMaintenance: string | null = null;
let savedEpoch: string | null = null;
let appPrismaDisconnect: (() => Promise<void>) | undefined;

async function readSetting(key: string): Promise<string | null> {
  const row = await probe.systemSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}

async function writeSetting(key: string, value: string) {
  await probe.systemSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

async function seedMaintenance(enabled: boolean, message = DEFAULT_MAINTENANCE_MESSAGE) {
  await writeSetting(
    MAINTENANCE_KEY,
    JSON.stringify({ enabled, message }),
  );
}

async function maintenanceState() {
  const raw = await readSetting(MAINTENANCE_KEY);
  return raw
    ? (JSON.parse(raw) as { enabled: boolean; message: string })
    : { enabled: false, message: DEFAULT_MAINTENANCE_MESSAGE };
}

async function epochValue() {
  const raw = await readSetting(EPOCH_KEY);
  const n = Number(raw ?? "0");
  return Number.isFinite(n) ? n : 0;
}

async function opsAudits() {
  return probe.auditLog.findMany({
    where: {
      userId: { in: [actor.id, otherActor.id] },
      action: {
        in: [
          "MAINTENANCE_ENABLED",
          "MAINTENANCE_DISABLED",
          "MAINTENANCE_MESSAGE_UPDATED",
          "SESSION_EPOCH_BUMPED",
        ],
      },
    },
    orderBy: { createdAt: "asc" },
  });
}

async function cleanupAudits() {
  await probe.auditLog.deleteMany({
    where: { userId: { in: [actor.id, otherActor.id] } },
  });
}

async function waitForLockWaiters(minimum: number, timeoutMs = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const rows = await probe.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND pid <> pg_backend_pid()
        AND wait_event_type = 'Lock'
    `;
    if (Number(rows[0]?.count ?? 0) >= minimum) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`timed out waiting for ${minimum} lock waiter(s)`);
}

async function dropFailureTriggers() {
  await probe.$executeRawUnsafe(
    `DROP TRIGGER IF EXISTS e_c_b_audit_fail ON "AuditLog"`,
  );
  await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS e_c_b_audit_fail()`);
  await probe.$executeRawUnsafe(
    `DROP TRIGGER IF EXISTS e_c_b_setting_fail ON "SystemSetting"`,
  );
  await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS e_c_b_setting_fail()`);
}

function assertSafeMetadata(raw: string | null) {
  assert.ok(raw);
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const serialized = JSON.stringify(parsed);
  assert.equal(serialized.includes("password"), false);
  assert.equal(serialized.includes("token"), false);
  assert.equal(serialized.includes("cookie"), false);
  assert.equal("message" in parsed, false);
  return parsed;
}

describe(
  "010-E-C-B maintenance and session-epoch audit (disposable local database only)",
  { skip: !enabled },
  () => {
    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      holder = new PrismaClient({
        datasourceUrl: `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}connection_limit=1`,
      });
      savedMaintenance = await readSetting(MAINTENANCE_KEY);
      savedEpoch = await readSetting(EPOCH_KEY);
      const prismaMod = await import("@/lib/prisma");
      appPrismaDisconnect = () => prismaMod.prisma.$disconnect();
      settings = await import("@/lib/system-settings");
      await cleanupAudits();
      await dropFailureTriggers();
    });

    after(async () => {
      await dropFailureTriggers().catch(() => undefined);
      await cleanupAudits().catch(() => undefined);
      if (savedMaintenance === null) {
        await probe.systemSetting.deleteMany({ where: { key: MAINTENANCE_KEY } });
      } else {
        await writeSetting(MAINTENANCE_KEY, savedMaintenance);
      }
      if (savedEpoch === null) {
        await probe.systemSetting.deleteMany({ where: { key: EPOCH_KEY } });
      } else {
        await writeSetting(EPOCH_KEY, savedEpoch);
      }
      await probe.$disconnect();
      await holder.$disconnect();
      if (appPrismaDisconnect) await appPrismaDisconnect();
    });

    it("A. maintenance enable creates one correct event", async () => {
      await cleanupAudits();
      await seedMaintenance(false);
      const next = await settings.setMaintenanceMode(
        true,
        DEFAULT_MAINTENANCE_MESSAGE,
        actor,
      );
      assert.equal(next.enabled, true);
      assert.equal((await maintenanceState()).enabled, true);
      const logs = await opsAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "MAINTENANCE_ENABLED");
      assert.equal(logs[0]?.entity, "SystemSetting");
      assert.equal(logs[0]?.entityId, MAINTENANCE_KEY);
      assert.equal(logs[0]?.previousState, null);
      assert.equal(logs[0]?.userId, actor.id);
      assert.equal(logs[0]?.userEmail, actor.email);
      const metadata = assertSafeMetadata(logs[0]?.newState ?? null);
      assert.equal(metadata.previousEnabled, false);
      assert.equal(metadata.enabled, true);
      assert.equal(metadata.messageChanged, false);
    });

    it("B. maintenance disable creates one correct event", async () => {
      await cleanupAudits();
      await seedMaintenance(true);
      const next = await settings.setMaintenanceMode(
        false,
        DEFAULT_MAINTENANCE_MESSAGE,
        actor,
      );
      assert.equal(next.enabled, false);
      const logs = await opsAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "MAINTENANCE_DISABLED");
      const metadata = assertSafeMetadata(logs[0]?.newState ?? null);
      assert.equal(metadata.previousEnabled, true);
      assert.equal(metadata.enabled, false);
    });

    it("C. maintenance message change creates one event", async () => {
      await cleanupAudits();
      await seedMaintenance(true, DEFAULT_MAINTENANCE_MESSAGE);
      await settings.setMaintenanceMode(true, "Updated holding text.", actor);
      const state = await maintenanceState();
      assert.equal(state.enabled, true);
      assert.equal(state.message, "Updated holding text.");
      const logs = await opsAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "MAINTENANCE_MESSAGE_UPDATED");
      const metadata = assertSafeMetadata(logs[0]?.newState ?? null);
      assert.equal(metadata.messageChanged, true);
      assert.equal(JSON.stringify(logs[0]).includes("Updated holding text."), false);
    });

    it("D. combined enabled and message change creates two events", async () => {
      await cleanupAudits();
      await seedMaintenance(false, DEFAULT_MAINTENANCE_MESSAGE);
      await settings.setMaintenanceMode(true, "Combined holding text.", actor);
      const logs = await opsAudits();
      assert.deepEqual(
        logs.map((log) => log.action),
        ["MAINTENANCE_ENABLED", "MAINTENANCE_MESSAGE_UPDATED"],
      );
      for (const log of logs) {
        const metadata = assertSafeMetadata(log.newState);
        assert.equal(metadata.messageChanged, true);
        assert.equal(log.previousState, null);
      }
    });

    it("E. identical no-op creates no event", async () => {
      await cleanupAudits();
      await seedMaintenance(false, DEFAULT_MAINTENANCE_MESSAGE);
      await settings.setMaintenanceMode(
        false,
        DEFAULT_MAINTENANCE_MESSAGE,
        actor,
      );
      assert.equal((await opsAudits()).length, 0);
      assert.deepEqual(await maintenanceState(), {
        enabled: false,
        message: DEFAULT_MAINTENANCE_MESSAGE,
      });
    });

    it("F. audit insert failure rolls back maintenance", async () => {
      await cleanupAudits();
      await seedMaintenance(false);
      await probe.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION e_c_b_audit_fail() RETURNS trigger AS $f$
        BEGIN
          IF NEW.action LIKE 'MAINTENANCE_%' THEN
            RAISE EXCEPTION 'forced audit failure';
          END IF;
          RETURN NEW;
        END;
        $f$ LANGUAGE plpgsql;
      `);
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS e_c_b_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`
        CREATE TRIGGER e_c_b_audit_fail
        BEFORE INSERT ON "AuditLog"
        FOR EACH ROW EXECUTE FUNCTION e_c_b_audit_fail();
      `);
      try {
        await assert.rejects(() =>
          settings.setMaintenanceMode(true, DEFAULT_MAINTENANCE_MESSAGE, actor),
        );
        assert.equal((await maintenanceState()).enabled, false);
        assert.equal((await opsAudits()).length, 0);
      } finally {
        await dropFailureTriggers();
      }
    });

    it("G. maintenance mutation failure creates no success event", async () => {
      await cleanupAudits();
      await seedMaintenance(false);
      await probe.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION e_c_b_setting_fail() RETURNS trigger AS $f$
        BEGIN
          IF NEW.key = 'MAINTENANCE_MODE' THEN
            RAISE EXCEPTION 'forced maintenance failure';
          END IF;
          RETURN NEW;
        END;
        $f$ LANGUAGE plpgsql;
      `);
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS e_c_b_setting_fail ON "SystemSetting"`);
      await probe.$executeRawUnsafe(`
        CREATE TRIGGER e_c_b_setting_fail
        BEFORE UPDATE ON "SystemSetting"
        FOR EACH ROW EXECUTE FUNCTION e_c_b_setting_fail();
      `);
      try {
        await assert.rejects(() =>
          settings.setMaintenanceMode(true, DEFAULT_MAINTENANCE_MESSAGE, actor),
        );
        assert.equal((await maintenanceState()).enabled, false);
        assert.equal((await opsAudits()).length, 0);
      } finally {
        await dropFailureTriggers();
      }
    });

    it("H. concurrent maintenance enables produce one truthful transition", async () => {
      await cleanupAudits();
      await seedMaintenance(false);
      let release!: () => void;
      let locked!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const lockAcquired = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const holding = holder.$transaction(
        async (tx) => {
          await tx.$executeRaw`
          SELECT 1 FROM "SystemSetting" WHERE "key" = ${MAINTENANCE_KEY} FOR UPDATE
        `;
          locked();
          await held;
        },
        { maxWait: 5000, timeout: 15000 },
      );
      await lockAcquired;
      const first = settings.setMaintenanceMode(
        true,
        DEFAULT_MAINTENANCE_MESSAGE,
        actor,
      );
      const second = settings.setMaintenanceMode(
        true,
        DEFAULT_MAINTENANCE_MESSAGE,
        otherActor,
      );
      await waitForLockWaiters(2);
      release();
      await holding;
      await Promise.all([first, second]);
      assert.equal((await maintenanceState()).enabled, true);
      const logs = await opsAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "MAINTENANCE_ENABLED");
    });

    it("I/N/O. session epoch increment creates one correct attributed event", async () => {
      await cleanupAudits();
      await writeSetting(EPOCH_KEY, "4");
      const next = await settings.bumpSessionEpoch(actor);
      assert.equal(next, 5);
      assert.equal(await epochValue(), 5);
      const logs = await opsAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "SESSION_EPOCH_BUMPED");
      assert.equal(logs[0]?.entityId, EPOCH_KEY);
      assert.equal(logs[0]?.userId, actor.id);
      assert.equal(logs[0]?.userEmail, actor.email);
      assert.equal(logs[0]?.previousState, null);
      const metadata = assertSafeMetadata(logs[0]?.newState ?? null);
      assert.equal(metadata.previousEpoch, 4);
      assert.equal(metadata.nextEpoch, 5);
      assert.equal(metadata.actorRole, "DEVELOPER");
    });

    it("J. audit insert failure rolls back epoch bump", async () => {
      await cleanupAudits();
      await writeSetting(EPOCH_KEY, "7");
      await probe.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION e_c_b_audit_fail() RETURNS trigger AS $f$
        BEGIN
          IF NEW.action = 'SESSION_EPOCH_BUMPED' THEN
            RAISE EXCEPTION 'forced audit failure';
          END IF;
          RETURN NEW;
        END;
        $f$ LANGUAGE plpgsql;
      `);
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS e_c_b_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`
        CREATE TRIGGER e_c_b_audit_fail
        BEFORE INSERT ON "AuditLog"
        FOR EACH ROW EXECUTE FUNCTION e_c_b_audit_fail();
      `);
      try {
        await assert.rejects(() => settings.bumpSessionEpoch(actor));
        assert.equal(await epochValue(), 7);
        assert.equal((await opsAudits()).length, 0);
      } finally {
        await dropFailureTriggers();
      }
    });

    it("K. concurrent epoch bumps preserve distinct increments and events", async () => {
      await cleanupAudits();
      await writeSetting(EPOCH_KEY, "10");
      let release!: () => void;
      let locked!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const lockAcquired = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const holding = holder.$transaction(
        async (tx) => {
          await tx.$executeRaw`
          SELECT 1 FROM "SystemSetting" WHERE "key" = ${EPOCH_KEY} FOR UPDATE
        `;
          locked();
          await held;
        },
        { maxWait: 5000, timeout: 15000 },
      );
      await lockAcquired;
      const first = settings.bumpSessionEpoch(actor);
      const second = settings.bumpSessionEpoch(otherActor);
      await waitForLockWaiters(2);
      release();
      await holding;
      const results = await Promise.all([first, second]);
      assert.deepEqual([...results].sort((a, b) => a - b), [11, 12]);
      assert.equal(await epochValue(), 12);
      const logs = await opsAudits();
      assert.equal(logs.length, 2);
      const pairs = logs
        .map((log) => {
          const metadata = JSON.parse(log.newState ?? "{}") as {
            previousEpoch: number;
            nextEpoch: number;
          };
          return `${metadata.previousEpoch}->${metadata.nextEpoch}`;
        })
        .sort();
      assert.deepEqual(pairs, ["10->11", "11->12"]);
    });
  },
);
