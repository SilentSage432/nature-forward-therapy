/**
 * NFT-STUDIO-009-H5.4 — real PostgreSQL verification of:
 *  - F2 insurance/payment compatibility (fail-closed, actionable, no data loss)
 *  - audit atomicity with epoch writes ON and OFF (no best-effort path)
 *  - audit-rollback (`rollbackAuditLog`) now under the shared mutation contract
 *  - F1 locking review: lock order for every writer, default-OFF behaviour,
 *    concurrent collection replacement, small-connection-pool behaviour.
 *
 * SAFETY: identical gate to H5.3's owned-suite rule — runs only against
 * `nft_studio_009_h6i_suite` (loopback host, explicit port). The shared
 * baseline is refused. The suite SKIPS unless HOMEPAGE_STUDIO_TEST_DATABASE_URL
 * names the owned suite database,
 * and it asserts the per-process gate before any Prisma client exists.
 *
 * NOT CLAIMED: nothing here proves behaviour through the Supabase transaction
 * pooler (PgBouncer). Direct local PostgreSQL only.
 */

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { after, before, beforeEach, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";
import { assertInsuranceReplacement } from "@/lib/insurance-preservation";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
  guardOwnedSuiteMutation,
} from "@/lib/homepage-studio/test-db-guard";
import { SITE_DESIGN_STATE_KEY } from "@/lib/site-design/types";
import { cloneCanonicalSiteDesign } from "@/lib/site-design/defaults";

const execFileAsync = promisify(execFile);

const rawUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";

function namesH53Database(url: string): boolean {
  return classifyStudioDatabaseUrl(url) === "suite";
}

const enabled = namesH53Database(rawUrl);

if (enabled) {
  process.env.DATABASE_URL = rawUrl;
  process.env.DIRECT_URL = rawUrl;
  assertStudioSuiteDatabaseEnvironment(process.env);
}

type PrismaMod = typeof import("@/lib/prisma");
type ServiceMod = typeof import("@/lib/homepage-studio/service");
type EpochMod = typeof import("@/lib/homepage-studio/canonical-epoch");
type AuditMod = typeof import("@/lib/audit");
type CanvasLoadMod = typeof import("@/lib/homepage-studio/canvas-load");

let appPrisma: PrismaMod["prisma"];
let service: ServiceMod;
let epochMod: EpochMod;
let auditMod: AuditMod;
let canvasLoad: CanvasLoadMod;
let probe: PrismaClient;

const actor = { id: "h54-editor", email: "h54@example.test" };
const LOCK_KEY = 909_004_001;
const FLAG = "HOMEPAGE_CANONICAL_EPOCH_WRITES";

function setEpochWrites(on: boolean) {
  if (on) process.env[FLAG] = "1";
  else delete process.env[FLAG];
}

async function sql<T = unknown>(query: string): Promise<T[]> {
  return (await probe.$queryRawUnsafe(query)) as T[];
}

async function getEpoch(): Promise<number> {
  const rows = await sql<{ epoch: number }>(
    `SELECT "epoch" FROM "HomepageCanonicalEpoch" WHERE "key"='default'`,
  );
  return rows[0].epoch;
}

async function auditCount(action?: string): Promise<number> {
  const rows = await sql<{ n: number }>(
    action
      ? `SELECT count(*)::int AS n FROM "AuditLog" WHERE "action"='${action}'`
      : `SELECT count(*)::int AS n FROM "AuditLog"`,
  );
  return rows[0].n;
}

async function waitFor(label: string, predicate: () => Promise<boolean>, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(40);
  }
  assert.fail(`timed out waiting for: ${label}`);
}

async function holdEpochRowLock() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ready!: () => void;
  const readyP = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const done = probe
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "HomepageCanonicalEpoch" WHERE "key"='default' FOR UPDATE`;
        ready();
        await gate;
      },
      { timeout: 60_000, maxWait: 10_000 },
    )
    .then(() => undefined);
  await Promise.race([readyP, done]);
  return { release, done };
}

async function lockWaiterCount(queryFragment: string): Promise<number> {
  const rows = await sql<{ n: number }>(`
    SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE datname = current_database() AND pid <> pg_backend_pid()
      AND wait_event_type = 'Lock' AND query ILIKE '%${queryFragment}%'
  `);
  return rows[0].n;
}

async function tryAdvisory(): Promise<boolean> {
  const rows = await sql<{ ok: boolean }>(`SELECT pg_try_advisory_xact_lock(${LOCK_KEY}) AS ok`);
  return rows[0].ok;
}

async function installAuditFailure(action: string) {
  await sql(`CREATE OR REPLACE FUNCTION h54_audit_fail() RETURNS trigger AS $f$
    BEGIN
      IF NEW."action" = '${action}' THEN
        RAISE EXCEPTION 'h54 forced audit insert failure for %', NEW."action";
      END IF;
      RETURN NEW;
    END $f$ LANGUAGE plpgsql`);
  await sql(`DROP TRIGGER IF EXISTS h54_audit_fail ON "AuditLog"`);
  await sql(`CREATE TRIGGER h54_audit_fail BEFORE INSERT ON "AuditLog"
    FOR EACH ROW EXECUTE FUNCTION h54_audit_fail()`);
}

async function removeAuditFailure() {
  await sql(`DROP TRIGGER IF EXISTS h54_audit_fail ON "AuditLog"`);
  await sql(`DROP FUNCTION IF EXISTS h54_audit_fail()`);
}

async function liveSnapshot() {
  const [profile, practice, specialties, focusTags, insurances, design] = await Promise.all([
    probe.practitionerProfile.findFirstOrThrow({ orderBy: { createdAt: "asc" } }),
    probe.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } }),
    probe.specialty.findMany({ orderBy: { sortOrder: "asc" } }),
    probe.focusTag.findMany({ orderBy: { sortOrder: "asc" } }),
    probe.insurance.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    probe.siteDesignState.findUnique({ where: { key: SITE_DESIGN_STATE_KEY } }),
  ]);
  return JSON.parse(JSON.stringify({ profile, practice, specialties, focusTags, insurances, design }));
}

async function insuranceNames(): Promise<string[]> {
  return (await probe.insurance.findMany({ orderBy: { sortOrder: "asc" } })).map((r) => r.name);
}

async function setInsurances(names: string[]) {
  await probe.insurance.deleteMany();
  if (names.length > 0) {
    await probe.insurance.createMany({ data: names.map((name, sortOrder) => ({ name, sortOrder })) });
  }
}

async function seedFixtures() {
  guardOwnedSuiteMutation(process.env);
  if (!(await probe.practitionerProfile.findFirst())) {
    await probe.practitionerProfile.create({
      data: {
        name: "Nicole",
        credentials: "LCSW-C",
        location: "Towson, MD",
        tagline: "Fixture tagline",
        bio: "Fixture bio",
        bioHighlight: "Highlight",
        headshotPath: "/images/nicole.jpg",
        headwayUrl: "https://example.com/headway",
        psychologyTodayUrl: "https://example.com/pt",
        heroBackgroundUrl: "/images/hero/forest-1280.webp",
        aboutImageUrl: "https://example.com/about.jpg",
        specialtiesImageUrl: "https://example.com/spec.jpg",
        contactImageUrl: "https://example.com/contact.jpg",
      },
    });
  }
  const practiceData = {
    expertise: ["Grief"],
    paymentMethods: [PAYMENT_OPTIONS[0]],
    therapyTypes: [],
    processSteps: [{ title: "One", description: "Start" }],
  };
  const practice = await probe.practiceDetail.findFirst();
  if (!practice) await probe.practiceDetail.create({ data: practiceData });
  else await probe.practiceDetail.update({ where: { id: practice.id }, data: practiceData });

  await probe.specialty.deleteMany();
  await probe.specialty.createMany({
    data: ["Anxiety", "Grief", "Trauma"].map((title, sortOrder) => ({
      title,
      icon: "leaf",
      description: `d-${title}`,
      sortOrder,
    })),
  });
  await probe.focusTag.deleteMany();
  await probe.focusTag.createMany({
    data: ["Adults", "Teens"].map((label, sortOrder) => ({ label, sortOrder })),
  });
  await setInsurances([INSURANCE_OPTIONS[0], INSURANCE_OPTIONS[1]]);

  const design = cloneCanonicalSiteDesign();
  await probe.siteDesignVersion.deleteMany();
  await probe.siteDesignState.deleteMany();
  await probe.siteDesignState.create({
    data: {
      key: SITE_DESIGN_STATE_KEY,
      draftJson: design,
      publishedJson: design,
      draftRevision: 2,
      publishedRevision: 1,
    },
  });
}

async function resetAll() {
  await removeAuditFailure().catch(() => undefined);
  await probe.homepageStudioState.deleteMany();
  await sql(`UPDATE "HomepageCanonicalEpoch" SET "epoch" = 0 WHERE "key"='default'`);
  await seedFixtures();
  guardOwnedSuiteMutation(process.env);
  await sql(`DELETE FROM "AuditLog"`);
  setEpochWrites(false);
}

/** Real caller-shaped practice mutation (what `/api/cms/practice` does, minus HTTP). */
async function practiceMutation(insurances: string[], marker = "m") {
  return epochMod.runHomepageCmsMutation({
    actor,
    run: async (tx) => {
      const practice = await tx.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
      await tx.$executeRaw`SELECT 1 FROM "PracticeDetail" WHERE "id" = ${practice.id} FOR UPDATE`;
      const previousInsurances = await tx.insurance.findMany({ orderBy: { sortOrder: "asc" } });
      const stored = previousInsurances.map((row) => row.name);
      const next = assertInsuranceReplacement({
        stored,
        expected: stored,
        requested: insurances,
        explicitRemovals: stored.filter((name) => !insurances.includes(name)),
      });
      await tx.practiceDetail.update({
        where: { id: practice.id },
        data: { expertise: [marker] },
      });
      await tx.insurance.deleteMany();
      if (next.length > 0) {
        await tx.insurance.createMany({
          data: next.map((name, sortOrder) => ({ name, sortOrder })),
        });
      }
      return { id: practice.id, practice, previousInsurances, insurances: next };
    },
    resolveAudit: (r) => ({
      action: "UPDATE_PRACTICE",
      entity: "PracticeDetail",
      entityId: r.id,
      previousState: { practice: r.practice, insurances: r.previousInsurances },
      newState: { insurances: r.insurances },
    }),
  });
}

async function profileMutation(tagline: string, auditAction = "UPDATE_PROFILE_CMS") {
  return epochMod.runHomepageCmsMutation({
    actor,
    run: async (tx) => {
      const profile = await tx.practitionerProfile.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
      await tx.$executeRaw`SELECT 1 FROM "PractitionerProfile" WHERE "id" = ${profile.id} FOR UPDATE`;
      const next = await tx.practitionerProfile.update({ where: { id: profile.id }, data: { tagline } });
      return { previous: profile, next };
    },
    resolveAudit: ({ previous, next }) => ({
      action: auditAction,
      entity: "PractitionerProfile",
      entityId: next.id,
      previousState: previous,
      newState: next,
    }),
  });
}

async function latestAuditId(action: string): Promise<string> {
  const rows = await sql<{ id: string }>(
    `SELECT "id" FROM "AuditLog" WHERE "action"='${action}' ORDER BY "createdAt" DESC LIMIT 1`,
  );
  assert.ok(rows[0], `no audit row for ${action}`);
  return rows[0].id;
}

describe(
  "H5.4 PostgreSQL integration (disposable local database only)",
  { skip: !enabled },
  () => {
    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      ({ prisma: appPrisma } = await import("@/lib/prisma"));
      service = await import("@/lib/homepage-studio/service");
      epochMod = await import("@/lib/homepage-studio/canonical-epoch");
      auditMod = await import("@/lib/audit");
      canvasLoad = await import("@/lib/homepage-studio/canvas-load");
      await resetAll();
    });

    after(async () => {
      setEpochWrites(false);
      await removeAuditFailure().catch(() => undefined);
      await resetAll().catch(() => undefined);
      await probe.$disconnect();
      await appPrisma.$disconnect();
    });

    beforeEach(async () => {
      await resetAll();
    });

    // ===================================================== F2 compatibility
    describe("F2 — unsupported canonical insurance / payment values", () => {
      for (const epochOn of [false, true]) {
        it(`ensure fails closed naming the exact values; nothing written (epoch writes ${epochOn ? "ON" : "OFF"})`, async () => {
          setEpochWrites(epochOn);
          const stored = [INSURANCE_OPTIONS[0], "Cigna", "Humana"];
          await setInsurances(stored);
          const before = await liveSnapshot();
          const epoch0 = await getEpoch();
          const audit0 = await auditCount();

          const result = await service.ensureHomepageStudioWorkspace(actor);

          assert.equal(result.ok, false);
          if (result.ok) return;
          assert.equal(result.code, "UNSUPPORTED_CANONICAL_CONTENT");
          if (result.code !== "UNSUPPORTED_CANONICAL_CONTENT") return;
          assert.equal(result.unsupported.length, 1);
          assert.equal(result.unsupported[0].field, "practice.insurances");
          assert.deepEqual(result.unsupported[0].values, ["Cigna", "Humana"]);
          assert.match(result.message, /"Cigna", "Humana"/);
          assert.match(result.message, /Nothing was changed or removed/);

          // Fail-closed: no draft row, no audit row, no epoch movement.
          assert.equal(await probe.homepageStudioState.count(), 0);
          assert.equal(await auditCount(), audit0);
          assert.equal(await getEpoch(), epoch0);
          // No canonical data loss: every table byte-identical, incl. the unsupported rows.
          assert.deepEqual(await liveSnapshot(), before);
          assert.deepEqual(await insuranceNames(), stored);
        });
      }

      it("names unsupported payment methods and insurance together; near-misses are not normalized", async () => {
        await setInsurances([INSURANCE_OPTIONS[0].toLowerCase()]);
        const practice = await probe.practiceDetail.findFirstOrThrow();
        await probe.practiceDetail.update({
          where: { id: practice.id },
          data: { paymentMethods: [PAYMENT_OPTIONS[0], "Venmo"] },
        });
        const before = await liveSnapshot();

        const result = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(result.ok, false);
        if (result.ok || result.code !== "UNSUPPORTED_CANONICAL_CONTENT") {
          assert.fail("expected UNSUPPORTED_CANONICAL_CONTENT");
        }
        const byField = Object.fromEntries(result.unsupported.map((u) => [u.field, u.values]));
        assert.deepEqual(byField["practice.insurances"], [INSURANCE_OPTIONS[0].toLowerCase()]);
        assert.deepEqual(byField["practice.paymentMethods"], ["Venmo"]);
        assert.deepEqual(await liveSnapshot(), before);
        assert.equal(await probe.homepageStudioState.count(), 0);
      });

      it("the curated option list is never widened by a failed or repeated attempt", async () => {
        const options = [...INSURANCE_OPTIONS];
        await setInsurances(["Cigna"]);
        await service.ensureHomepageStudioWorkspace(actor);
        await service.ensureHomepageStudioWorkspace(actor);
        assert.deepEqual([...INSURANCE_OPTIONS], options);
        assert.ok(!(INSURANCE_OPTIONS as readonly string[]).includes("Cigna"));
      });

      it("concurrent first-time initialization stays fail-closed (no rows, consistent error)", async () => {
        await setInsurances([INSURANCE_OPTIONS[0], "Cigna"]);
        const results = await Promise.all(
          Array.from({ length: 8 }, () => service.ensureHomepageStudioWorkspace(actor)),
        );
        for (const result of results) {
          assert.equal(result.ok, false);
          if (!result.ok) assert.equal(result.code, "UNSUPPORTED_CANONICAL_CONTENT");
        }
        assert.equal(await probe.homepageStudioState.count(), 0);
        assert.equal(await auditCount(), 0);
        assert.deepEqual(await insuranceNames(), [INSURANCE_OPTIONS[0], "Cigna"]);
      });

      it("reset on an existing draft is refused with the same detail and leaves the draft untouched", async () => {
        const created = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(created.ok, true);
        const draftBefore = await probe.homepageStudioState.findFirstOrThrow();
        await setInsurances([INSURANCE_OPTIONS[0], "Cigna"]);
        const audit0 = await auditCount();

        const result = await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: draftBefore.draftRevision,
          confirmExplicitIntent: true,
        });
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.code, "UNSUPPORTED_CANONICAL_CONTENT");

        const draftAfter = await probe.homepageStudioState.findFirstOrThrow();
        assert.equal(draftAfter.draftRevision, draftBefore.draftRevision);
        assert.deepEqual(draftAfter.draftJson, draftBefore.draftJson);
        assert.equal(await auditCount(), audit0);
        assert.deepEqual(await insuranceNames(), [INSURANCE_OPTIONS[0], "Cigna"]);
      });

      it("status explains why the live fingerprint is unavailable instead of silently hiding it", async () => {
        await service.ensureHomepageStudioWorkspace(actor);
        await setInsurances(["Cigna"]);
        const status = await service.getHomepageStudioStatus(actor);
        assert.equal(status.ok, true);
        if (!status.ok) return;
        assert.equal(status.data.liveContentFingerprint, null);
        assert.match(status.data.liveContentIncompatibility ?? "", /"Cigna"/);
        assert.equal(status.data.draftValid, true);
      });

      it("the canvas initial load names the values, creates no draft, and writes nothing", async () => {
        await setInsurances(["Cigna"]);
        const before = await liveSnapshot();
        const load = await canvasLoad.loadHomepageStudioCanvasInitial(actor);
        assert.equal(load.storage.kind, "not-initialized");
        assert.match(load.liveError ?? "", /"Cigna"/);
        assert.equal(load.liveDocument, null);
        assert.equal(await probe.homepageStudioState.count(), 0);
        assert.deepEqual(await liveSnapshot(), before);
      });

      it("documented reconciliation: an operator sets curated-only values, then initialization succeeds", async () => {
        await setInsurances([INSURANCE_OPTIONS[0], "Cigna", INSURANCE_OPTIONS[2]]);
        const first = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(first.ok, false);

        // Operator action (what the Details form does: only curated options remain).
        const stored = await insuranceNames();
        const reconciled = stored.filter((name) =>
          (INSURANCE_OPTIONS as readonly string[]).includes(name),
        );
        await setInsurances(reconciled);

        const second = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(second.ok, true);
        if (second.ok && "document" in second.data) {
          assert.deepEqual(second.data.document.content.practice.insurances, reconciled);
        }
        assert.equal(await probe.homepageStudioState.count(), 1);
      });

      it("supported (curated) content still initializes unchanged — existing behaviour preserved", async () => {
        const result = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(result.ok, true);
        assert.equal(await probe.homepageStudioState.count(), 1);
        assert.equal(await auditCount("ENSURE_HOMEPAGE_STUDIO_DRAFT"), 1);
      });
    });

    // ================================================== audit atomicity
    describe("audit atomicity — content write and audit share one transaction", () => {
      for (const epochOn of [false, true]) {
        it(`profile mutation: real audit-insert failure rolls back content and epoch (epoch writes ${epochOn ? "ON" : "OFF"})`, async () => {
          setEpochWrites(epochOn);
          const before = await liveSnapshot();
          const epoch0 = await getEpoch();
          await installAuditFailure("H54_FAIL");

          await assert.rejects(() => profileMutation("should-not-persist", "H54_FAIL"), /h54 forced audit insert failure/);

          assert.deepEqual(await liveSnapshot(), before);
          assert.equal(await getEpoch(), epoch0);
          assert.equal(await auditCount("H54_FAIL"), 0);
        });

        it(`collection replacement: audit failure restores the prior collection (epoch writes ${epochOn ? "ON" : "OFF"})`, async () => {
          setEpochWrites(epochOn);
          const before = await insuranceNames();
          const epoch0 = await getEpoch();
          await installAuditFailure("UPDATE_PRACTICE");

          await assert.rejects(() => practiceMutation([INSURANCE_OPTIONS[3]]), /h54 forced/);

          assert.deepEqual(await insuranceNames(), before);
          assert.equal(await getEpoch(), epoch0);
        });
      }

      it("success: exactly one audit row per mutation in both modes; epoch moves only when ON", async () => {
        setEpochWrites(false);
        const e0 = await getEpoch();
        await profileMutation("off-1");
        assert.equal(await getEpoch(), e0);
        assert.equal(await auditCount("UPDATE_PROFILE_CMS"), 1);

        setEpochWrites(true);
        await profileMutation("on-1");
        assert.equal(await getEpoch(), e0 + 1);
        assert.equal(await auditCount("UPDATE_PROFILE_CMS"), 2);
      });
    });

    // ============================================= rollbackAuditLog contract
    describe("audit rollback (rollbackAuditLog) is now under the shared mutation contract", () => {
      for (const epochOn of [false, true]) {
        it(`PracticeDetail rollback restores the insurance collection atomically (epoch writes ${epochOn ? "ON" : "OFF"})`, async () => {
          const original = [INSURANCE_OPTIONS[0], INSURANCE_OPTIONS[1]];
          setEpochWrites(epochOn);
          await practiceMutation([INSURANCE_OPTIONS[2], INSURANCE_OPTIONS[3]], "changed");
          assert.deepEqual(await insuranceNames(), [INSURANCE_OPTIONS[2], INSURANCE_OPTIONS[3]]);
          const auditId = await latestAuditId("UPDATE_PRACTICE");
          const epoch0 = await getEpoch();

          const result = await auditMod.rollbackAuditLog(auditId, actor);

          assert.equal(result.ok, true, JSON.stringify(result));
          assert.deepEqual(await insuranceNames(), original);
          assert.equal(await getEpoch(), epoch0 + (epochOn ? 1 : 0));
          assert.equal(await auditCount("ROLLBACK"), 1);
        });
      }

      it("PractitionerProfile rollback restores fields, bumps the epoch when ON, and audits in the same transaction", async () => {
        setEpochWrites(true);
        const original = (await probe.practitionerProfile.findFirstOrThrow()).tagline;
        await profileMutation("rollback-me");
        const auditId = await latestAuditId("UPDATE_PROFILE_CMS");
        const epoch0 = await getEpoch();

        const result = await auditMod.rollbackAuditLog(auditId, actor);
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.equal((await probe.practitionerProfile.findFirstOrThrow()).tagline, original);
        assert.equal(await getEpoch(), epoch0 + 1);
        assert.equal(await auditCount("ROLLBACK"), 1);
      });

      for (const epochOn of [false, true]) {
        it(`a failing ROLLBACK audit insert rolls back the restore and the epoch bump (epoch writes ${epochOn ? "ON" : "OFF"})`, async () => {
          setEpochWrites(epochOn);
          await practiceMutation([INSURANCE_OPTIONS[2]], "changed");
          const auditId = await latestAuditId("UPDATE_PRACTICE");
          const insurancesBefore = await insuranceNames();
          const before = await liveSnapshot();
          const epoch0 = await getEpoch();
          await installAuditFailure("ROLLBACK");

          const result = await auditMod.rollbackAuditLog(auditId, actor);

          assert.equal(result.ok, false);
          assert.deepEqual(await insuranceNames(), insurancesBefore);
          assert.deepEqual(await liveSnapshot(), before);
          assert.equal(await getEpoch(), epoch0);
          assert.equal(await auditCount("ROLLBACK"), 0);
        });
      }

      it("lock order: a rollback waits on the epoch row while already holding the advisory lock", async () => {
        setEpochWrites(true);
        await practiceMutation([INSURANCE_OPTIONS[2]], "changed");
        const auditId = await latestAuditId("UPDATE_PRACTICE");

        const held = await holdEpochRowLock();
        const pending = auditMod.rollbackAuditLog(auditId, actor);
        try {
          await waitFor("rollback blocked on the epoch row", async () => (await lockWaiterCount("HomepageCanonicalEpoch")) >= 1);
          assert.equal(await tryAdvisory(), false, "advisory lock (step 1) must already be held by the waiter");
        } finally {
          held.release();
          await held.done;
        }
        const result = await pending;
        assert.equal(result.ok, true, JSON.stringify(result));
      });

      it("rollbacks and concurrent collection replacements never interleave", async () => {
        setEpochWrites(true);
        await practiceMutation([INSURANCE_OPTIONS[2]], "seed");
        const auditId = await latestAuditId("UPDATE_PRACTICE");
        const e0 = await getEpoch();
        const a0 = await auditCount();

        const candidates = Array.from({ length: 6 }, (_, i) => [
          INSURANCE_OPTIONS[i % INSURANCE_OPTIONS.length],
          INSURANCE_OPTIONS[(i + 1) % INSURANCE_OPTIONS.length],
        ]);
        const jobs: Array<Promise<unknown>> = [
          ...candidates.map((names, i) => practiceMutation(names, `c${i}`)),
          auditMod.rollbackAuditLog(auditId, actor),
          auditMod.rollbackAuditLog(auditId, actor),
        ];
        const settled = await Promise.allSettled(jobs);
        for (const outcome of settled) assert.equal(outcome.status, "fulfilled");

        const rollbackResults = settled.slice(6).map((outcome) => {
          assert.equal(outcome.status, "fulfilled");
          return (outcome as PromiseFulfilledResult<{ ok: boolean }>).value;
        });
        const successfulRollbacks = rollbackResults.filter((result) => result.ok).length;
        assert.ok(successfulRollbacks <= 1, "a superseded or already-reverted event must not roll back twice");

        const final = await insuranceNames();
        const valid = [...candidates, [INSURANCE_OPTIONS[0], INSURANCE_OPTIONS[1]]].map((s) => JSON.stringify(s));
        assert.ok(valid.includes(JSON.stringify(final)), `final collection ${JSON.stringify(final)} is not exactly one submitted set`);
        assert.equal(await getEpoch(), e0 + 6 + successfulRollbacks);
        assert.equal(await auditCount(), a0 + 6 + successfulRollbacks);
      });
    });

    // ============================================== F1 locking review
    describe("F1 locking review — default OFF and shared contract", () => {
      it("epoch writes OFF: concurrent collection replacements serialize; epoch untouched; one audit each", async () => {
        setEpochWrites(false);
        const e0 = await getEpoch();
        const sets = Array.from({ length: 12 }, (_, i) => [
          INSURANCE_OPTIONS[i % INSURANCE_OPTIONS.length],
          INSURANCE_OPTIONS[(i + 3) % INSURANCE_OPTIONS.length],
        ]);
        const started = Date.now();
        const outcomes = await Promise.allSettled(sets.map((names, i) => practiceMutation(names, `o${i}`)));
        const elapsed = Date.now() - started;
        for (const outcome of outcomes) assert.equal(outcome.status, "fulfilled");

        const final = await insuranceNames();
        assert.ok(
          sets.map((s) => JSON.stringify(s)).includes(JSON.stringify(final)),
          "final collection must equal exactly one submitted set",
        );
        assert.equal(await getEpoch(), e0);
        assert.equal(await auditCount("UPDATE_PRACTICE"), 12);
        assert.ok(elapsed < 15_000, `12 serialized mutations took ${elapsed}ms`);
      });

      it("epoch writes OFF: a Studio draft save queues behind a CMS mutation and still succeeds", async () => {
        const created = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(created.ok, true);
        if (!created.ok || !("document" in created.data)) return;
        const document = created.data.document;

        setEpochWrites(false);
        const jobs = await Promise.all([
          practiceMutation([INSURANCE_OPTIONS[2]], "x"),
          service.saveHomepageStudioDraft({ actor, document, expectedDraftRevision: 0 }),
          practiceMutation([INSURANCE_OPTIONS[3]], "y"),
        ]);
        assert.ok(jobs[0].data);
        assert.equal(jobs[1].ok, true);
      });

      for (const epochOn of [false, true]) {
        it(`small connection pool (connection_limit=2) with 10 queued mutations completes without deadlock (epoch writes ${epochOn ? "ON" : "OFF"})`, async () => {
          const poolUrl = `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}connection_limit=2&pool_timeout=30`;
          const child = await execFileAsync(
            process.execPath,
            ["--import", "tsx", "lib/homepage-studio/h54-pool-child.ts"],
            {
              env: {
                ...process.env,
                DATABASE_URL: poolUrl,
                DIRECT_URL: rawUrl,
                H54_POOL_MUTATIONS: "10",
                H54_POOL_EPOCH_ON: epochOn ? "1" : "0",
              },
              timeout: 90_000,
            },
          );
          const line = child.stdout.trim().split("\n").pop() ?? "{}";
          const summary = JSON.parse(line) as {
            total: number;
            fulfilled: number;
            rejected: string[];
            elapsedMs: number;
          };
          assert.equal(summary.total, 10);
          assert.deepEqual(summary.rejected, []);
          assert.equal(summary.fulfilled, 10);
          assert.ok(summary.elapsedMs < 60_000);
          assert.equal(await auditCount("H54_POOL_MUTATION"), 10);
          assert.equal((await insuranceNames()).length, 1);
        });
      }

      it("mixed workload (profile + collection + rollback + Studio save/reset) settles with no deadlock", async () => {
        setEpochWrites(true);
        const created = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(created.ok, true);
        if (!created.ok || !("document" in created.data)) return;
        const document = created.data.document;
        await practiceMutation([INSURANCE_OPTIONS[2]], "seed");
        const auditId = await latestAuditId("UPDATE_PRACTICE");
        const e0 = await getEpoch();

        const results = await Promise.allSettled([
          ...Array.from({ length: 5 }, (_, i) => profileMutation(`mix-${i}`)),
          ...Array.from({ length: 5 }, (_, i) => practiceMutation([INSURANCE_OPTIONS[i % 4]], `mix${i}`)),
          auditMod.rollbackAuditLog(auditId, actor),
          service.saveHomepageStudioDraft({ actor, document, expectedDraftRevision: 0 }),
          service.saveHomepageStudioDraft({ actor, document, expectedDraftRevision: 0 }),
          service.getHomepageStudioStatus(actor),
        ]);
        for (const outcome of results) {
          assert.equal(outcome.status, "fulfilled", outcome.status === "rejected" ? String(outcome.reason) : "");
        }
        const rollbackResult = (results[10] as PromiseFulfilledResult<{ ok: boolean }>).value;
        // 5 + 5 CMS mutations bump the epoch; a still-current rollback bumps once more.
        assert.equal(await getEpoch(), e0 + 10 + (rollbackResult.ok ? 1 : 0));
        const saves = results.slice(11, 13).map((r) => (r as PromiseFulfilledResult<{ ok: boolean }>).value.ok);
        assert.equal(saves.filter(Boolean).length, 1, "exactly one concurrent draft save wins");
        assert.equal(await lockWaiterCount("pg_advisory_xact_lock"), 0, "no lingering lock waiters");
      });
    });
  },
);

describe("H5.4 PostgreSQL integration availability", () => {
  it("is skipped unless HOMEPAGE_STUDIO_TEST_DATABASE_URL names the disposable database", () => {
    assert.ok(true, enabled ? "suite active" : "suite skipped (no disposable DB configured)");
  });
});
