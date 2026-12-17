/**
 * NFT-STUDIO-009-H5.3 — real PostgreSQL verification of the H0–H3 contracts.
 *
 * SAFETY: runs ONLY against the dedicated disposable database
 * `nft_h53_integration_test` on a loopback host with an explicit port.
 * The per-process gate (`assertH53ProcessDatabaseEnvironment`) runs before any
 * Prisma client is created. When HOMEPAGE_STUDIO_TEST_DATABASE_URL does not
 * name that database the whole suite SKIPS (it never falls back to .env).
 *
 * What this file proves against real PostgreSQL (not mocks):
 *  - H0 SQL: tables, indexes, epoch singleton, idempotent re-apply, no
 *    drift against prisma/schema.prisma side effects on CMS/SiteDesign tables.
 *  - H3 draft lifecycle: init / concurrent init / load / save / reload /
 *    revisions / stale + invalid rejection / reset / SiteDesign preserved /
 *    never overwritten / never published.
 *  - H2 lock order (advisory → epoch → domain → bump → audit), serialization,
 *    contention, rollback on real audit-insert failure, missing singleton,
 *    missing tables, deadlock-freedom under mixed concurrency.
 *
 * The five REAL production mutation entry points (server actions + API
 * routes) cannot run outside Next.js (they need an Auth.js session and the
 * Next request store); they are exercised over HTTP/browser by
 * e2e/studio-canvas/canonical-entry-points.spec.ts. This file therefore tests
 * the real H2 utility `runHomepageCmsMutation` with representative `run`
 * bodies and marks that distinction explicitly.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  H53_DISPOSABLE_DATABASE_NAME,
  assertH53ProcessDatabaseEnvironment,
} from "@/lib/homepage-studio/test-db-guard";
import { fingerprintDatabaseUrl } from "@/lib/site-design/test-db-guard";
import { SITE_DESIGN_STATE_KEY } from "@/lib/site-design/types";
import { cloneCanonicalSiteDesign } from "@/lib/site-design/defaults";
import { FALLBACK_CONTENT } from "@/lib/types";

const INSURANCES = FALLBACK_CONTENT.practice.insurances;
const PAYMENTS = FALLBACK_CONTENT.practice.paymentMethods;

const rawUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";

function namesH53Database(url: string): boolean {
  if (!url) return false;
  try {
    return fingerprintDatabaseUrl(url).database === H53_DISPOSABLE_DATABASE_NAME;
  } catch {
    return false;
  }
}

const enabled = namesH53Database(rawUrl);

if (enabled) {
  // Gate FIRST: effective env for this exact process must be provably local.
  process.env.DATABASE_URL = rawUrl;
  process.env.DIRECT_URL = rawUrl;
  assertH53ProcessDatabaseEnvironment(process.env);
}

type PrismaMod = typeof import("@/lib/prisma");
type ServiceMod = typeof import("@/lib/homepage-studio/service");
type EpochMod = typeof import("@/lib/homepage-studio/canonical-epoch");

let appPrisma: PrismaMod["prisma"];
let service: ServiceMod;
let epochMod: EpochMod;
/** Independent connection pool: holds locks / observes / mutates fixtures. */
let probe: PrismaClient;

const actor = { id: "h53-editor", email: "h53@example.test" };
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

async function countAudit(action: string): Promise<number> {
  const rows = await sql<{ n: number }>(
    `SELECT count(*)::int AS n FROM "AuditLog" WHERE "action"='${action}'`,
  );
  return rows[0].n;
}

async function waitFor(
  label: string,
  predicate: () => Promise<boolean>,
  timeoutMs = 8000,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(40);
  }
  assert.fail(`timed out waiting for: ${label}`);
}

type HeldTx = { release: () => void; done: Promise<void> };

/** Hold an open transaction on the probe pool until released. */
async function holdTx(
  body: (tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]) => Promise<void>,
): Promise<HeldTx> {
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
        await body(tx);
        ready();
        await gate;
      },
      { timeout: 60_000, maxWait: 10_000 },
    )
    .then(() => undefined);
  await Promise.race([readyP, done]);
  return { release, done };
}

/** True when some backend (other than the probe's own) waits on a lock. */
async function lockWaiterCount(queryFragment: string): Promise<number> {
  const rows = await sql<{ n: number }>(`
    SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE datname = current_database()
      AND pid <> pg_backend_pid()
      AND wait_event_type = 'Lock'
      AND query ILIKE '%${queryFragment}%'
  `);
  return rows[0].n;
}

async function tryAdvisory(): Promise<boolean> {
  const rows = await sql<{ ok: boolean }>(
    `SELECT pg_try_advisory_xact_lock(${LOCK_KEY}) AS ok`,
  );
  return rows[0].ok;
}

async function epochRowLockedByOther(): Promise<boolean> {
  try {
    await sql(
      `SELECT 1 FROM "HomepageCanonicalEpoch" WHERE "key"='default' FOR UPDATE NOWAIT`,
    );
    return false;
  } catch (error) {
    assert.match(String(error), /lock|55P03/i);
    return true;
  }
}

async function installAuditProbe() {
  await sql(`CREATE TABLE IF NOT EXISTS h53_trace (
    id serial PRIMARY KEY, action text, epoch_seen int, tagline_seen text,
    at timestamptz DEFAULT clock_timestamp())`);
  await sql(`CREATE OR REPLACE FUNCTION h53_audit_probe() RETURNS trigger AS $f$
    BEGIN
      IF NEW."action" = 'H53_FORCE_AUDIT_FAILURE' THEN
        RAISE EXCEPTION 'h53 forced audit insert failure';
      END IF;
      IF NEW."action" = 'H53_SLOW_AUDIT' THEN
        PERFORM pg_sleep(1.2);
      END IF;
      INSERT INTO h53_trace(action, epoch_seen, tagline_seen)
      VALUES (NEW."action",
        (SELECT "epoch" FROM "HomepageCanonicalEpoch" WHERE "key"='default'),
        (SELECT "tagline" FROM "PractitionerProfile" ORDER BY "createdAt" LIMIT 1));
      RETURN NEW;
    END $f$ LANGUAGE plpgsql`);
  await sql(`DROP TRIGGER IF EXISTS h53_audit_probe ON "AuditLog"`);
  await sql(`CREATE TRIGGER h53_audit_probe BEFORE INSERT ON "AuditLog"
    FOR EACH ROW EXECUTE FUNCTION h53_audit_probe()`);
}

async function removeAuditProbe() {
  await sql(`DROP TRIGGER IF EXISTS h53_audit_probe ON "AuditLog"`);
  await sql(`DROP FUNCTION IF EXISTS h53_audit_probe()`);
  await sql(`DROP TABLE IF EXISTS h53_trace`);
}

type MutateOptions = {
  marker?: string;
  failRun?: boolean;
  auditAction?: string;
  hold?: number;
};

async function mutateProfile(options: MutateOptions = {}) {
  const marker = options.marker ?? `h53-${Math.random().toString(36).slice(2)}`;
  return epochMod.runHomepageCmsMutation({
    actor,
    run: async (tx) => {
      const profile = await tx.practitionerProfile.findFirstOrThrow({
        orderBy: { createdAt: "asc" },
      });
      await tx.$executeRaw`
        SELECT 1 FROM "PractitionerProfile" WHERE "id" = ${profile.id} FOR UPDATE
      `;
      const startedAt = Date.now();
      await tx.practitionerProfile.update({
        where: { id: profile.id },
        data: { tagline: marker },
      });
      if (options.hold) await sleep(options.hold);
      if (options.failRun) throw new Error("H53_FORCED_RUN_FAILURE");
      return { profileId: profile.id, marker, startedAt, endedAt: Date.now() };
    },
    resolveAudit: (result) => ({
      action: options.auditAction ?? "H53_PROBE_MUTATION",
      entity: "PractitionerProfile",
      entityId: result.profileId,
      previousState: null,
      newState: { marker: result.marker },
    }),
  });
}

async function replaceSpecialties(titles: string[], opts: MutateOptions = {}) {
  return epochMod.runHomepageCmsMutation({
    actor,
    run: async (tx) => {
      await tx.specialty.deleteMany();
      if (opts.hold) await sleep(opts.hold);
      await tx.specialty.createMany({
        data: titles.map((title, sortOrder) => ({
          title,
          icon: "leaf",
          description: `d-${title}`,
          sortOrder,
        })),
      });
      if (opts.failRun) throw new Error("H53_FORCED_RUN_FAILURE");
      return { count: titles.length };
    },
    resolveAudit: () => ({
      action: opts.auditAction ?? "H53_SPECIALTIES_REPLACE",
      entity: "Specialty",
      entityId: "collection",
      previousState: null,
      newState: { titles },
    }),
  });
}

async function snapshotLive() {
  const [profile, practice, specialties, focusTags, insurances, design, designVersions] =
    await Promise.all([
      probe.practitionerProfile.findFirstOrThrow({ orderBy: { createdAt: "asc" } }),
      probe.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } }),
      probe.specialty.findMany({ orderBy: { sortOrder: "asc" } }),
      probe.focusTag.findMany({ orderBy: { sortOrder: "asc" } }),
      probe.insurance.findMany({ orderBy: { sortOrder: "asc" } }),
      probe.siteDesignState.findUnique({ where: { key: SITE_DESIGN_STATE_KEY } }),
      probe.siteDesignVersion.count(),
    ]);
  return JSON.parse(
    JSON.stringify({ profile, practice, specialties, focusTags, insurances, design, designVersions }),
  );
}

async function seedFixtures() {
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
  if (!(await probe.practiceDetail.findFirst())) {
    await probe.practiceDetail.create({
      data: {
        expertise: ["Grief"],
        paymentMethods: [PAYMENTS[0]],
        therapyTypes: [],
        processSteps: [{ title: "One", description: "Start" }],
      },
    });
  }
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
  await probe.insurance.deleteMany();
  await probe.insurance.createMany({
    data: [INSURANCES[0], INSURANCES[1]].map((name, sortOrder) => ({ name, sortOrder })),
  });

  // Deterministic SiteDesign fixture (an existing draft + published design).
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

async function resetStudioState() {
  await probe.homepageStudioState.deleteMany();
  await sql(`UPDATE "HomepageCanonicalEpoch" SET "epoch" = 0 WHERE "key"='default'`);
}

describe(
  "H5.3 PostgreSQL integration (disposable local database only)",
  { skip: !enabled },
  () => {
    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      ({ prisma: appPrisma } = await import("@/lib/prisma"));
      service = await import("@/lib/homepage-studio/service");
      epochMod = await import("@/lib/homepage-studio/canonical-epoch");
      await seedFixtures();
      await removeAuditProbe();
      // Deterministic counts: the disposable database holds no history we need.
      await sql(`DELETE FROM "AuditLog"`);
      setEpochWrites(false);
    });

    after(async () => {
      setEpochWrites(false);
      await removeAuditProbe().catch(() => undefined);
      await probe.$disconnect();
      await appPrisma.$disconnect();
    });

    // ---------------------------------------------------------------- H0
    describe("H0 migration on the disposable database", () => {
      it("is the dedicated local database (server-reported identity)", async () => {
        const rows = await sql<{ db: string; addr: string; port: number }>(
          `SELECT current_database() AS db, host(inet_server_addr()) AS addr, inet_server_port() AS port`,
        );
        assert.equal(rows[0].db, H53_DISPOSABLE_DATABASE_NAME);
        assert.ok(["127.0.0.1", "::1"].includes(rows[0].addr));
        assert.equal(String(rows[0].port), "5432");
      });

      it("created exactly the three additive tables with the expected indexes", async () => {
        const tables = await sql<{ t: string }>(
          `SELECT table_name AS t FROM information_schema.tables
           WHERE table_schema='public' AND table_name LIKE 'Homepage%' ORDER BY 1`,
        );
        assert.deepEqual(
          tables.map((r) => r.t),
          ["HomepageCanonicalEpoch", "HomepageStudioState", "HomepageStudioVersion"],
        );
        const idx = (
          await sql<{ i: string }>(
            `SELECT indexname AS i FROM pg_indexes WHERE tablename LIKE 'Homepage%' ORDER BY 1`,
          )
        ).map((r) => r.i);
        for (const expected of [
          "HomepageCanonicalEpoch_key_key",
          "HomepageStudioState_key_key",
          "HomepageStudioVersion_revision_key",
          "HomepageStudioVersion_publishedAt_idx",
        ]) {
          assert.ok(idx.includes(expected), `missing index ${expected}`);
        }
      });

      it("has the epoch singleton and no publication rows", async () => {
        const rows = await sql<{ key: string; n: number }>(
          `SELECT "key", count(*) OVER ()::int AS n FROM "HomepageCanonicalEpoch"`,
        );
        assert.equal(rows.length, 1);
        assert.equal(rows[0].key, "default");
        assert.equal(await probe.homepageStudioVersion.count(), 0);
      });

      it("singleton key uniqueness is enforced by the database", async () => {
        await assert.rejects(
          () =>
            sql(
              `INSERT INTO "HomepageCanonicalEpoch"("id","key","epoch") VALUES ('dup','default',0)`,
            ),
          /unique|duplicate|23505|already exists/i,
        );
        await assert.rejects(
          () =>
            sql(
              `INSERT INTO "HomepageStudioState"("id","key","draftJson","baselineContentFingerprint")
               VALUES ('a','default','{}','x'),('b','default','{}','y')`,
            ),
          /unique|duplicate|23505|already exists/i,
        );
      });

      it("re-applying the real H0 SQL file is idempotent and preserves the epoch", async () => {
        await sql(`UPDATE "HomepageCanonicalEpoch" SET "epoch"=7 WHERE "key"='default'`);
        const before = await sql<{ id: string }>(`SELECT "id" FROM "HomepageCanonicalEpoch"`);
        execFileSync(
          "psql",
          [
            rawUrl,
            "-X",
            "-q",
            "-v",
            "ON_ERROR_STOP=1",
            "-f",
            "prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql",
          ],
          { stdio: "pipe" },
        );
        assert.equal(await getEpoch(), 7);
        const after = await sql<{ id: string }>(`SELECT "id" FROM "HomepageCanonicalEpoch"`);
        assert.deepEqual(after, before);
        await sql(`UPDATE "HomepageCanonicalEpoch" SET "epoch"=0 WHERE "key"='default'`);
      });

      it("existing CMS and SiteDesign tables remain valid and queryable", async () => {
        const live = await snapshotLive();
        assert.equal(live.specialties.length, 3);
        assert.ok(live.design);
        for (const model of [
          "user",
          "practitionerProfile",
          "practiceDetail",
          "specialty",
          "focusTag",
          "insurance",
          "siteConfig",
          "blogPost",
          "announcementBanner",
          "bookshelfItem",
          "supportMessage",
          "auditLog",
          "systemSetting",
          "magicToken",
          "siteDesignState",
          "siteDesignVersion",
        ] as const) {
          const n = await (
            probe[model] as unknown as { count: () => Promise<number> }
          ).count();
          assert.equal(typeof n, "number", `${model}.count()`);
        }
      });
    });

    // --------------------------------------------------- H3 draft lifecycle
    describe("H3 private draft lifecycle", () => {
      before(async () => {
        await resetStudioState();
        setEpochWrites(false);
      });

      it("first initialization creates exactly one private, unpublished draft", async () => {
        const live0 = await snapshotLive();
        const first = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(first.ok, true);
        if (!first.ok || !("draftValid" in first.data) || !first.data.draftValid) {
          return assert.fail("expected valid draft");
        }
        assert.equal(first.data.draftRevision, 0);
        assert.equal(first.data.publishedRevision, 0);
        assert.equal(first.data.publishedAt, null);
        assert.equal(first.data.lastPublishedDocument, null);
        assert.equal(await probe.homepageStudioState.count(), 1);
        assert.equal(await countAudit("ENSURE_HOMEPAGE_STUDIO_DRAFT"), 1);
        assert.deepEqual(await snapshotLive(), live0, "init must not touch live state");
        assert.equal(await getEpoch(), 0, "init must not bump the epoch");
      });

      it("repeated initialization is a no-op and never rewrites the draft", async () => {
        const row0 = await probe.homepageStudioState.findFirstOrThrow();
        for (let i = 0; i < 3; i += 1) {
          const again = await service.ensureHomepageStudioWorkspace(actor);
          assert.equal(again.ok, true);
        }
        const row1 = await probe.homepageStudioState.findFirstOrThrow();
        assert.equal(row1.draftRevision, row0.draftRevision);
        assert.equal(row1.updatedAt.getTime(), row0.updatedAt.getTime());
        assert.equal(await countAudit("ENSURE_HOMEPAGE_STUDIO_DRAFT"), 1);
      });

      for (const epochOn of [false, true]) {
        it(`concurrent first initialization creates one draft (epoch writes ${epochOn ? "on" : "off"})`, async () => {
          setEpochWrites(epochOn);
          await resetStudioState();
          const auditBefore = await countAudit("ENSURE_HOMEPAGE_STUDIO_DRAFT");
          const results = await Promise.all(
            Array.from({ length: 12 }, () =>
              service.ensureHomepageStudioWorkspace(actor),
            ),
          );
          assert.ok(results.every((r) => r.ok), JSON.stringify(results.filter((r) => !r.ok)));
          assert.equal(await probe.homepageStudioState.count(), 1);
          assert.equal(
            (await countAudit("ENSURE_HOMEPAGE_STUDIO_DRAFT")) - auditBefore,
            1,
            "exactly one initialization audit",
          );
          const fingerprints = new Set(
            results.map((r) =>
              r.ok && "baselineContentFingerprint" in r.data
                ? r.data.baselineContentFingerprint
                : "",
            ),
          );
          assert.equal(fingerprints.size, 1);
          setEpochWrites(false);
        });
      }

      it("saves a valid draft and a fresh load returns it (revision +1)", async () => {
        const loaded = await service.loadHomepageStudioWorkspace(actor);
        assert.equal(loaded.ok, true);
        if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
          return assert.fail("expected valid workspace");
        }
        const live0 = await snapshotLive();
        const next = structuredClone(loaded.data.document);
        next.content.profile.tagline = "Persisted draft tagline";
        const saved = await service.saveHomepageStudioDraft({
          actor,
          document: next,
          expectedDraftRevision: loaded.data.draftRevision,
        });
        assert.equal(saved.ok, true);
        if (!saved.ok) return;
        assert.equal(saved.data.draftRevision, loaded.data.draftRevision + 1);
        assert.deepEqual(await snapshotLive(), live0, "save must not touch live CMS/SiteDesign");

        const reloaded = await service.loadHomepageStudioWorkspace(actor);
        assert.equal(reloaded.ok, true);
        if (!reloaded.ok || !("draftValid" in reloaded.data) || !reloaded.data.draftValid) {
          return assert.fail("expected valid reload");
        }
        assert.equal(reloaded.data.draftRevision, saved.data.draftRevision);
        assert.equal(reloaded.data.document.content.profile.tagline, "Persisted draft tagline");
        assert.deepEqual(reloaded.data.document, next);
      });

      it("revision increments by exactly one across sequential saves", async () => {
        const start = await probe.homepageStudioState.findFirstOrThrow();
        let rev = start.draftRevision;
        for (let i = 0; i < 5; i += 1) {
          const loaded = await service.loadHomepageStudioWorkspace(actor);
          if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
            return assert.fail("expected valid workspace");
          }
          const doc = structuredClone(loaded.data.document);
          doc.content.profile.tagline = `seq-${i}`;
          const saved = await service.saveHomepageStudioDraft({
            actor,
            document: doc,
            expectedDraftRevision: rev,
          });
          assert.equal(saved.ok, true);
          rev += 1;
          assert.equal((await probe.homepageStudioState.findFirstOrThrow()).draftRevision, rev);
        }
      });

      it("rejects a stale revision without overwriting the stored draft", async () => {
        const row0 = await probe.homepageStudioState.findFirstOrThrow();
        const loaded = await service.loadHomepageStudioWorkspace(actor);
        if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
          return assert.fail("expected valid workspace");
        }
        const doc = structuredClone(loaded.data.document);
        doc.content.profile.tagline = "STALE-WRITE-MUST-NOT-LAND";
        const result = await service.saveHomepageStudioDraft({
          actor,
          document: doc,
          expectedDraftRevision: row0.draftRevision - 1,
        });
        assert.equal(result.ok, false);
        if (!result.ok) {
          assert.equal(result.code, "CONFLICT");
          assert.equal(result.actualDraftRevision, row0.draftRevision);
        }
        const row1 = await probe.homepageStudioState.findFirstOrThrow();
        assert.equal(row1.draftRevision, row0.draftRevision);
        assert.deepEqual(row1.draftJson, row0.draftJson);
      });

      it("rejects invalid documents without touching storage", async () => {
        const row0 = await probe.homepageStudioState.findFirstOrThrow();
        const auditBefore = await countAudit("SAVE_HOMEPAGE_STUDIO_DRAFT");
        const loaded = await service.loadHomepageStudioWorkspace(actor);
        if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
          return assert.fail("expected valid workspace");
        }
        const wrongVersion = { ...structuredClone(loaded.data.document), schemaVersion: 99 };
        const noContent = { schemaVersion: 1, design: {} };
        for (const bad of [null, "text", 42, {}, wrongVersion, noContent]) {
          const result = await service.saveHomepageStudioDraft({
            actor,
            document: bad,
            expectedDraftRevision: row0.draftRevision,
          });
          assert.equal(result.ok, false);
          if (!result.ok) assert.equal(result.code, "INVALID_DOCUMENT");
        }
        const row1 = await probe.homepageStudioState.findFirstOrThrow();
        assert.equal(row1.draftRevision, row0.draftRevision);
        assert.deepEqual(row1.draftJson, row0.draftJson);
        assert.equal(await countAudit("SAVE_HOMEPAGE_STUDIO_DRAFT"), auditBefore);
      });

      it("concurrent saves at one revision: exactly one wins, the rest conflict", async () => {
        const row0 = await probe.homepageStudioState.findFirstOrThrow();
        const loaded = await service.loadHomepageStudioWorkspace(actor);
        if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
          return assert.fail("expected valid workspace");
        }
        const baseDocument = loaded.data.document;
        const results = await Promise.all(
          Array.from({ length: 8 }, (_, i) => {
            const doc = structuredClone(baseDocument);
            doc.content.profile.tagline = `racer-${i}`;
            return service.saveHomepageStudioDraft({
              actor,
              document: doc,
              expectedDraftRevision: row0.draftRevision,
            });
          }),
        );
        const winners = results.filter((r) => r.ok);
        assert.equal(winners.length, 1);
        assert.ok(
          results.filter((r) => !r.ok).every((r) => !r.ok && r.code === "CONFLICT"),
          "all losers must report CONFLICT (never ERROR / deadlock)",
        );
        const row1 = await probe.homepageStudioState.findFirstOrThrow();
        assert.equal(row1.draftRevision, row0.draftRevision + 1);
      });

      it("explicit reset requires intent + current revision, refreshes baseline, preserves public state", async () => {
        const row0 = await probe.homepageStudioState.findFirstOrThrow();
        const noIntent = await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: row0.draftRevision,
          confirmExplicitIntent: false,
        });
        assert.equal(noIntent.ok, false);
        const stale = await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: row0.draftRevision - 1,
          confirmExplicitIntent: true,
        });
        assert.equal(stale.ok, false);
        if (!stale.ok) assert.equal(stale.code, "CONFLICT");
        assert.equal((await probe.homepageStudioState.findFirstOrThrow()).draftRevision, row0.draftRevision);

        await probe.practitionerProfile.updateMany({ data: { tagline: "Live changed before reset" } });
        const live0 = await snapshotLive();
        const reset = await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: row0.draftRevision,
          confirmExplicitIntent: true,
        });
        assert.equal(reset.ok, true);
        if (!reset.ok) return;
        assert.equal(reset.data.draftRevision, row0.draftRevision + 1);
        assert.equal(reset.data.document.content.profile.tagline, "Live changed before reset");
        assert.notEqual(reset.data.baselineContentFingerprint, row0.baselineContentFingerprint);
        assert.deepEqual(await snapshotLive(), live0, "reset must not write live state");
      });

      it("preserves an existing SiteDesign draft and published design through every operation", async () => {
        const beforeDesign = await probe.siteDesignState.findUniqueOrThrow({
          where: { key: SITE_DESIGN_STATE_KEY },
        });
        await resetStudioState();
        await service.ensureHomepageStudioWorkspace(actor);
        const loaded = await service.loadHomepageStudioWorkspace(actor);
        if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
          return assert.fail("expected valid workspace");
        }
        await service.saveHomepageStudioDraft({
          actor,
          document: structuredClone(loaded.data.document),
          expectedDraftRevision: loaded.data.draftRevision,
        });
        await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: loaded.data.draftRevision + 1,
          confirmExplicitIntent: true,
        });
        const afterDesign = await probe.siteDesignState.findUniqueOrThrow({
          where: { key: SITE_DESIGN_STATE_KEY },
        });
        assert.deepEqual(afterDesign.draftJson, beforeDesign.draftJson);
        assert.deepEqual(afterDesign.publishedJson, beforeDesign.publishedJson);
        assert.equal(afterDesign.draftRevision, beforeDesign.draftRevision);
        assert.equal(afterDesign.publishedRevision, beforeDesign.publishedRevision);
        assert.equal(afterDesign.updatedAt.getTime(), beforeDesign.updatedAt.getTime());
      });

      it("initialization never overwrites an existing draft (valid or invalid)", async () => {
        const loaded = await service.loadHomepageStudioWorkspace(actor);
        if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
          return assert.fail("expected valid workspace");
        }
        const doc = structuredClone(loaded.data.document);
        doc.content.profile.tagline = "Operator wrote this";
        const saved = await service.saveHomepageStudioDraft({
          actor,
          document: doc,
          expectedDraftRevision: loaded.data.draftRevision,
        });
        assert.equal(saved.ok, true);
        const row0 = await probe.homepageStudioState.findFirstOrThrow();
        await service.ensureHomepageStudioWorkspace(actor);
        const row1 = await probe.homepageStudioState.findFirstOrThrow();
        assert.deepEqual(row1.draftJson, row0.draftJson);
        assert.equal(row1.draftRevision, row0.draftRevision);

        // Corrupt the stored draft out-of-band: init must still not repair/overwrite it.
        await sql(`UPDATE "HomepageStudioState" SET "draftJson"='{"bad":true}'::jsonb`);
        const ensured = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(ensured.ok, false);
        if (!ensured.ok) assert.equal(ensured.code, "INVALID_DRAFT");
        const row2 = await probe.homepageStudioState.findFirstOrThrow();
        assert.deepEqual(row2.draftJson, { bad: true });
        assert.equal(row2.draftRevision, row0.draftRevision);
        const loadedBad = await service.loadHomepageStudioWorkspace(actor);
        assert.equal(loadedBad.ok, false);
        if (!loadedBad.ok) assert.equal(loadedBad.code, "INVALID_DRAFT");
        // Explicit reset is the only repair path.
        const repaired = await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: row2.draftRevision,
          confirmExplicitIntent: true,
        });
        assert.equal(repaired.ok, true);
      });

      it("never publishes: no published state, versions, live or design change", async () => {
        const row = await probe.homepageStudioState.findFirstOrThrow();
        assert.equal(row.publishedRevision, 0);
        assert.equal(row.publishedAt, null);
        assert.equal(row.lastPublishedDocumentJson, null);
        assert.equal(await probe.homepageStudioVersion.count(), 0);
        const actions = await sql<{ action: string }>(
          `SELECT DISTINCT "action" FROM "AuditLog" WHERE "action" LIKE '%HOMEPAGE_STUDIO%'`,
        );
        for (const { action } of actions) {
          assert.ok(!/PUBLISH/i.test(action), `unexpected publication audit: ${action}`);
        }
        assert.equal((await probe.siteDesignState.findUniqueOrThrow({ where: { key: SITE_DESIGN_STATE_KEY } })).publishedRevision, 1);
      });
    });

    // ---------------------------------------- H2 epoch + lock-order contract
    describe("H2 canonical epoch participation (real utility, PostgreSQL)", () => {
      before(async () => {
        await resetStudioState();
        setEpochWrites(true);
        await installAuditProbe();
      });
      after(async () => {
        await removeAuditProbe();
        setEpochWrites(false);
      });

      it("a successful mutation increments the epoch exactly once and reports it", async () => {
        const e0 = await getEpoch();
        const result = await mutateProfile({ marker: "ok-1" });
        assert.equal(result.canonicalEpoch, e0 + 1);
        assert.equal(await getEpoch(), e0 + 1);
      });

      it("audit insert happens after domain write and epoch bump, inside the same transaction", async () => {
        await sql(`DELETE FROM h53_trace`);
        const e0 = await getEpoch();
        await mutateProfile({ marker: "order-probe", auditAction: "H53_ORDER_PROBE" });
        const rows = await sql<{ epoch_seen: number; tagline_seen: string }>(
          `SELECT epoch_seen, tagline_seen FROM h53_trace WHERE action='H53_ORDER_PROBE'`,
        );
        assert.equal(rows.length, 1);
        assert.equal(rows[0].epoch_seen, e0 + 1, "bump must precede the audit insert");
        assert.equal(rows[0].tagline_seen, "order-probe", "domain write must precede the audit insert");
      });

      it("a failed mutation does not increment the epoch or leave domain writes", async () => {
        await mutateProfile({ marker: "stable" });
        const e0 = await getEpoch();
        const audit0 = await countAudit("H53_PROBE_MUTATION");
        await assert.rejects(() => mutateProfile({ marker: "must-roll-back", failRun: true }), /H53_FORCED_RUN_FAILURE/);
        assert.equal(await getEpoch(), e0);
        assert.equal((await probe.practitionerProfile.findFirstOrThrow()).tagline, "stable");
        assert.equal(await countAudit("H53_PROBE_MUTATION"), audit0);
      });

      it("a REAL audit-insert failure rolls back the domain write AND the epoch bump", async () => {
        await mutateProfile({ marker: "before-audit-failure" });
        const e0 = await getEpoch();
        await assert.rejects(
          () => mutateProfile({ marker: "audit-fails", auditAction: "H53_FORCE_AUDIT_FAILURE" }),
          /forced audit insert failure/,
        );
        assert.equal(await getEpoch(), e0, "epoch bump must roll back with the failed audit");
        assert.equal((await probe.practitionerProfile.findFirstOrThrow()).tagline, "before-audit-failure");
        assert.equal(await countAudit("H53_FORCE_AUDIT_FAILURE"), 0);
      });

      it("collection replacement is atomic: readers never observe an empty/partial collection", async () => {
        await replaceSpecialties(["A", "B", "C"]);
        let observedBad = 0;
        let observations = 0;
        let stop = false;
        const reader = (async () => {
          while (!stop) {
            const rows = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM "Specialty"`);
            observations += 1;
            if (![3, 5].includes(rows[0].n)) observedBad += 1;
          }
        })();
        for (let i = 0; i < 6; i += 1) {
          await replaceSpecialties(i % 2 ? ["A", "B", "C"] : ["A", "B", "C", "D", "E"], { hold: 25 });
        }
        stop = true;
        await reader;
        assert.ok(observations > 20, `reader made too few observations (${observations})`);
        assert.equal(observedBad, 0, "collection must flip atomically between complete states");
      });

      it("a failed collection replacement leaves the previous collection intact", async () => {
        await replaceSpecialties(["Keep1", "Keep2"]);
        const e0 = await getEpoch();
        await assert.rejects(
          () => replaceSpecialties(["Gone"], { failRun: true, hold: 10 }),
          /H53_FORCED_RUN_FAILURE/,
        );
        const titles = (await probe.specialty.findMany({ orderBy: { sortOrder: "asc" } })).map((s) => s.title);
        assert.deepEqual(titles, ["Keep1", "Keep2"]);
        assert.equal(await getEpoch(), e0);
      });

      it("concurrent mutations serialize: no overlap, no lost update, consecutive epochs", async () => {
        await sql(`UPDATE "PracticeDetail" SET "therapyTypes"='[]'::jsonb`);
        const e0 = await getEpoch();
        const audit0 = await countAudit("H53_COUNTER");
        const N = 24;
        const results = await Promise.allSettled(
          Array.from({ length: N }, (_, i) =>
            epochMod.runHomepageCmsMutation({
              actor,
              run: async (tx) => {
                const practice = await tx.practiceDetail.findFirstOrThrow({
                  orderBy: { createdAt: "asc" },
                });
                const startedAt = Date.now();
                const current = Array.isArray(practice.therapyTypes)
                  ? (practice.therapyTypes as string[])
                  : [];
                await sleep(12); // widen the read-modify-write window
                await tx.practiceDetail.update({
                  where: { id: practice.id },
                  data: { therapyTypes: [...current, `w${i}`] },
                });
                return { startedAt, endedAt: Date.now(), id: practice.id, i };
              },
              resolveAudit: (r) => ({
                action: "H53_COUNTER",
                entity: "PracticeDetail",
                entityId: r.id,
                previousState: null,
                newState: { i: r.i },
              }),
            }),
          ),
        );
        const rejected = results.filter((r) => r.status === "rejected");
        assert.equal(rejected.length, 0, rejected.map((r) => String((r as PromiseRejectedResult).reason)).join("; "));
        const ok = results.map((r) => (r as PromiseFulfilledResult<Awaited<ReturnType<typeof epochMod.runHomepageCmsMutation<{ startedAt: number; endedAt: number; id: string; i: number }>>>>).value);
        const epochs = ok.map((r) => r.canonicalEpoch as number).sort((a, b) => a - b);
        assert.deepEqual(epochs, Array.from({ length: N }, (_, k) => e0 + 1 + k));
        const spans = ok.map((r) => r.data).sort((a, b) => a.startedAt - b.startedAt);
        for (let k = 1; k < spans.length; k += 1) {
          assert.ok(spans[k].startedAt >= spans[k - 1].endedAt, "critical sections must not overlap");
        }
        const practice = await probe.practiceDetail.findFirstOrThrow();
        assert.equal((practice.therapyTypes as string[]).length, N, "no lost update");
        assert.equal(await getEpoch(), e0 + N);
        assert.equal((await countAudit("H53_COUNTER")) - audit0, N);
      });

      it("mixed concurrent CMS mutations + Studio operations: no deadlock, no unexpected errors", async () => {
        await service.ensureHomepageStudioWorkspace(actor);
        const e0 = await getEpoch();
        const cmsJobs: Array<Promise<unknown>> = [];
        for (let i = 0; i < 10; i += 1) cmsJobs.push(mutateProfile({ marker: `mix-p-${i}` }));
        for (let i = 0; i < 10; i += 1) cmsJobs.push(replaceSpecialties([`m${i}`, `n${i}`]));
        for (let i = 0; i < 6; i += 1) {
          cmsJobs.push(
            epochMod.runHomepageCmsMutation({
              actor,
              run: async (tx) => {
                const practice = await tx.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
                await tx.$executeRaw`SELECT 1 FROM "PracticeDetail" WHERE "id" = ${practice.id} FOR UPDATE`;
                await tx.insurance.deleteMany();
                await tx.insurance.createMany({ data: [{ name: INSURANCES[i % INSURANCES.length], sortOrder: 0 }] });
                return practice.id;
              },
              resolveAudit: (id) => ({ action: "H53_INS", entity: "PracticeDetail", entityId: id, previousState: null, newState: null }),
            }),
          );
        }
        const studioJobs: Array<Promise<{ ok: boolean; code?: string }>> = [];
        for (let i = 0; i < 6; i += 1) {
          studioJobs.push(
            (async () => {
              const loaded = await service.loadHomepageStudioWorkspace(actor);
              if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
                return { ok: false, code: "LOAD" };
              }
              const doc = structuredClone(loaded.data.document);
              doc.content.profile.tagline = `studio-${i}`;
              const r = await service.saveHomepageStudioDraft({ actor, document: doc, expectedDraftRevision: loaded.data.draftRevision });
              return r.ok ? { ok: true } : { ok: false, code: r.code };
            })(),
          );
        }
        studioJobs.push(
          (async () => {
            const row = await probe.homepageStudioState.findFirstOrThrow();
            const r = await service.resetHomepageStudioDraftFromLive({ actor, expectedDraftRevision: row.draftRevision, confirmExplicitIntent: true });
            return r.ok ? { ok: true } : { ok: false, code: r.code };
          })(),
        );
        const settled = await Promise.allSettled(cmsJobs);
        const rejected = settled.filter((r) => r.status === "rejected");
        assert.equal(rejected.length, 0, rejected.map((r) => String((r as PromiseRejectedResult).reason)).join("; "));
        const studio = await Promise.all(studioJobs);
        for (const r of studio) {
          assert.ok(r.ok || r.code === "CONFLICT", `unexpected studio failure ${JSON.stringify(r)}`);
        }
        assert.equal(await getEpoch(), e0 + 26, "every CMS mutation bumped exactly once; Studio ops never bump");
      });

      it("lock contention: a mutation waits on the advisory lock and completes after release", async () => {
        const held = await holdTx(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
        });
        const e0 = await getEpoch();
        let finished = false;
        const pending = mutateProfile({ marker: "contention" }).then((r) => {
          finished = true;
          return r;
        });
        await waitFor("mutation blocked on advisory lock", async () => {
          const rows = await sql<{ n: number }>(`
            SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname=current_database() AND wait_event_type='Lock' AND wait_event='advisory'`);
          return rows[0].n >= 1;
        });
        await sleep(300);
        assert.equal(finished, false, "must not proceed while advisory lock is held");
        assert.equal(await getEpoch(), e0);
        held.release();
        await held.done;
        const result = await pending;
        assert.equal(result.canonicalEpoch, e0 + 1);
      });

      it("lock ORDER step 1→2: while blocked on the epoch row the mutation already holds the advisory lock", async () => {
        const held = await holdTx(async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM "HomepageCanonicalEpoch" WHERE "key"='default' FOR UPDATE`;
        });
        const e0 = await getEpoch();
        const pending = mutateProfile({ marker: "order-1-2" });
        await waitFor("mutation blocked on epoch row", async () => (await lockWaiterCount("HomepageCanonicalEpoch")) >= 1);
        assert.equal(await tryAdvisory(), false, "advisory lock must already be held by the waiter");
        held.release();
        await held.done;
        assert.equal((await pending).canonicalEpoch, e0 + 1);
      });

      it("lock ORDER step 2→3: while blocked on a domain row the mutation already holds advisory + epoch locks", async () => {
        const held = await holdTx(async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM "PractitionerProfile" ORDER BY "createdAt" ASC LIMIT 1 FOR UPDATE`;
        });
        const e0 = await getEpoch();
        const pending = mutateProfile({ marker: "order-2-3" });
        await waitFor("mutation blocked on profile row", async () => (await lockWaiterCount("PractitionerProfile")) >= 1);
        assert.equal(await tryAdvisory(), false, "advisory lock must be held");
        assert.equal(await epochRowLockedByOther(), true, "epoch row must be locked before domain rows");
        assert.equal(await getEpoch(), e0, "no bump before domain work completes");
        held.release();
        await held.done;
        assert.equal((await pending).canonicalEpoch, e0 + 1);
      });

      it("Studio draft operations take the same advisory lock first (save blocks behind a CMS mutation)", async () => {
        const loaded = await service.loadHomepageStudioWorkspace(actor);
        if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
          return assert.fail("expected valid workspace");
        }
        const held = await holdTx(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
        });
        let saved = false;
        const doc = structuredClone(loaded.data.document);
        doc.content.profile.tagline = "waits-on-advisory";
        const pending = service
          .saveHomepageStudioDraft({ actor, document: doc, expectedDraftRevision: loaded.data.draftRevision })
          .then((r) => {
            saved = true;
            return r;
          });
        await waitFor("save blocked on advisory lock", async () => {
          const rows = await sql<{ n: number }>(`
            SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname=current_database() AND wait_event_type='Lock' AND wait_event='advisory'`);
          return rows[0].n >= 1;
        });
        await sleep(200);
        assert.equal(saved, false);
        held.release();
        await held.done;
        assert.equal((await pending).ok, true);
      });

      it("canonical drift is detectable by an existing draft (epoch + fingerprint)", async () => {
        await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: (await probe.homepageStudioState.findFirstOrThrow()).draftRevision,
          confirmExplicitIntent: true,
        });
        const baseStatus = await service.getHomepageStudioStatus(actor);
        assert.equal(baseStatus.ok && baseStatus.data.canonicalEpochDrift, false);
        assert.equal(baseStatus.ok && baseStatus.data.hasCanonicalContentDrift, false);

        // Epoch-only drift: a mutation that does not change canonical content.
        await mutateProfile({ marker: (await probe.practitionerProfile.findFirstOrThrow()).tagline });
        const epochOnly = await service.getHomepageStudioStatus(actor);
        assert.equal(epochOnly.ok && epochOnly.data.canonicalEpochDrift, true);
        assert.equal(epochOnly.ok && epochOnly.data.contentFingerprintDrift, false);

        // Content drift via profile field.
        await mutateProfile({ marker: "drifted-profile-field" });
        const profileDrift = await service.getHomepageStudioStatus(actor);
        assert.equal(profileDrift.ok && profileDrift.data.hasCanonicalContentDrift, true);
        assert.equal(
          profileDrift.ok && profileDrift.data.liveCanonicalEpoch,
          await getEpoch(),
        );
      });

      it("canonical drift is detected for collection replacement too", async () => {
        await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: (await probe.homepageStudioState.findFirstOrThrow()).draftRevision,
          confirmExplicitIntent: true,
        });
        await replaceSpecialties(["Drift-1", "Drift-2", "Drift-3"]);
        const status = await service.getHomepageStudioStatus(actor);
        assert.equal(status.ok && status.data.canonicalEpochDrift, true);
        assert.equal(status.ok && status.data.hasCanonicalContentDrift, true);
      });

      it("flag OFF: mutations leave the epoch untouched (pre-activation behaviour)", async () => {
        setEpochWrites(false);
        const e0 = await getEpoch();
        const r = await mutateProfile({ marker: "flag-off" });
        assert.equal(r.canonicalEpoch, null);
        assert.equal(await getEpoch(), e0);
        setEpochWrites(true);
      });
    });

    // ----------------------------- flag OFF: collection replacement integrity
    describe("collection replacement integrity with epoch writes OFF", () => {
      before(() => setEpochWrites(false));

      it("concurrent replacements never interleave (final collection is exactly one submitted set)", async () => {
        await replaceSpecialties(["seed-a", "seed-b", "seed-c"]);
        const sizes = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
        const results = await Promise.allSettled(
          sizes.map((size, k) =>
            replaceSpecialties(
              Array.from({ length: size }, (_, i) => `set${k}-${i}`),
              { hold: 8 },
            ),
          ),
        );
        const rejected = results.filter((r) => r.status === "rejected");
        assert.equal(rejected.length, 0, rejected.map((r) => String((r as PromiseRejectedResult).reason)).join("; "));
        const rows = await probe.specialty.findMany({ orderBy: { sortOrder: "asc" } });
        const prefixes = new Set(rows.map((r) => r.title.split("-")[0]));
        assert.equal(prefixes.size, 1, `interleaved sets: ${[...prefixes].join(",")} (${rows.length} rows)`);
        const k = Number([...prefixes][0].replace("set", ""));
        assert.equal(rows.length, sizes[k], "no duplicated or missing rows");
      });
    });

    // -------------------------------------- fail-closed infrastructure faults
    describe("fail-closed behaviour when H0 infrastructure is missing", () => {
      before(() => setEpochWrites(true));
      after(() => setEpochWrites(false));

      it("missing epoch singleton: mutations and Studio init fail closed and roll back", async () => {
        const savedRow = await sql<{ id: string; epoch: number }>(
          `SELECT "id","epoch" FROM "HomepageCanonicalEpoch" WHERE "key"='default'`,
        );
        const stateBefore = await probe.homepageStudioState.count();
        await sql(`DELETE FROM "HomepageCanonicalEpoch"`);
        try {
          const before = (await probe.practitionerProfile.findFirstOrThrow()).tagline;
          await assert.rejects(
            () => mutateProfile({ marker: "no-singleton" }),
            (error: unknown) =>
              error instanceof epochMod.HomepageCanonicalEpochError &&
              error.code === "EPOCH_ROW_MISSING",
          );
          assert.equal((await probe.practitionerProfile.findFirstOrThrow()).tagline, before);

          await probe.homepageStudioState.deleteMany();
          const ensured = await service.ensureHomepageStudioWorkspace(actor);
          assert.equal(ensured.ok, false);
          if (!ensured.ok) assert.equal(ensured.code, "EPOCH_UNAVAILABLE");
          assert.equal(await probe.homepageStudioState.count(), 0, "no draft created without an epoch");

          const probeResult = await epochMod.probeHomepageCanonicalEpochTable();
          assert.equal(probeResult.ok, false);

          // Flag off: CMS mutations keep working without the singleton.
          setEpochWrites(false);
          const r = await mutateProfile({ marker: "flag-off-no-singleton" });
          assert.equal(r.canonicalEpoch, null);
          setEpochWrites(true);
        } finally {
          await sql(
            `INSERT INTO "HomepageCanonicalEpoch"("id","key","epoch") VALUES ('${savedRow[0].id}','default',${savedRow[0].epoch})`,
          );
        }
        void stateBefore;
        assert.equal((await epochMod.probeHomepageCanonicalEpochTable()).ok, true);
      });

      it("missing H0 tables: mutations fail closed; Studio reports TABLES_MISSING; flag-off CMS still works", async () => {
        const names = ["HomepageCanonicalEpoch", "HomepageStudioState", "HomepageStudioVersion"];
        const tagline = (await probe.practitionerProfile.findFirstOrThrow()).tagline;
        for (const n of names) await sql(`ALTER TABLE "${n}" RENAME TO "${n}_h53hidden"`);
        try {
          await assert.rejects(
            () => mutateProfile({ marker: "tables-missing" }),
            (error: unknown) =>
              error instanceof epochMod.HomepageCanonicalEpochError &&
              error.code === "EPOCH_TABLE_MISSING",
          );
          assert.equal((await probe.practitionerProfile.findFirstOrThrow()).tagline, tagline);

          for (const result of [
            await service.ensureHomepageStudioWorkspace(actor),
            await service.loadHomepageStudioWorkspace(actor),
            await service.getHomepageStudioStatus(actor),
          ]) {
            assert.equal(result.ok, false);
            if (!result.ok) assert.equal(result.code, "TABLES_MISSING");
          }
          const save = await service.saveHomepageStudioDraft({ actor, document: { schemaVersion: 1 }, expectedDraftRevision: 0 });
          assert.equal(save.ok, false);

          setEpochWrites(false);
          const r = await mutateProfile({ marker: "flag-off-no-tables" });
          assert.equal(r.canonicalEpoch, null, "legacy behaviour is preserved before H0 is applied");
          setEpochWrites(true);
        } finally {
          for (const n of names) await sql(`ALTER TABLE "${n}_h53hidden" RENAME TO "${n}"`);
        }
        assert.equal((await epochMod.probeHomepageCanonicalEpochTable()).ok, true);
      });

      it("F2 (resolved in H5.4): live insurance outside the curated list blocks Studio init with an actionable error naming the value, creates no draft, keeps the row", async () => {
        setEpochWrites(false);
        const saved = await probe.insurance.findMany({ orderBy: { sortOrder: "asc" } });
        await probe.homepageStudioState.deleteMany();
        await probe.insurance.deleteMany();
        await probe.insurance.create({ data: { name: "Not In Curated List", sortOrder: 0 } });
        try {
          const result = await service.ensureHomepageStudioWorkspace(actor);
          assert.equal(result.ok, false);
          if (!result.ok) {
            assert.equal(result.code, "UNSUPPORTED_CANONICAL_CONTENT");
            assert.match(result.message, /"Not In Curated List"/);
          }
          assert.equal(await probe.homepageStudioState.count(), 0, "nothing is invented or written");
          assert.deepEqual(
            (await probe.insurance.findMany()).map((row) => row.name),
            ["Not In Curated List"],
            "canonical data preserved",
          );
        } finally {
          await probe.insurance.deleteMany();
          await probe.insurance.createMany({
            data: saved.map((row) => ({ name: row.name, sortOrder: row.sortOrder })),
          });
        }
      });

      it("Studio draft writes roll back when the durable audit insert really fails", async () => {
        setEpochWrites(false);
        await resetStudioState();
        const created = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(created.ok, true);
        const loaded = await service.loadHomepageStudioWorkspace(actor);
        if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
          return assert.fail("expected valid workspace");
        }
        await sql(`CREATE OR REPLACE FUNCTION h53_fail_studio_audit() RETURNS trigger AS $f$
          BEGIN
            IF NEW."action" = 'SAVE_HOMEPAGE_STUDIO_DRAFT' THEN RAISE EXCEPTION 'h53 forced studio audit failure'; END IF;
            RETURN NEW;
          END $f$ LANGUAGE plpgsql`);
        await sql(`DROP TRIGGER IF EXISTS h53_fail_studio_audit ON "AuditLog"`);
        await sql(`CREATE TRIGGER h53_fail_studio_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION h53_fail_studio_audit()`);
        try {
          const row0 = await probe.homepageStudioState.findFirstOrThrow();
          const doc = structuredClone(loaded.data.document);
          doc.content.profile.tagline = "audit-failure-must-roll-back";
          const result = await service.saveHomepageStudioDraft({
            actor,
            document: doc,
            expectedDraftRevision: loaded.data.draftRevision,
          });
          assert.equal(result.ok, false);
          const row1 = await probe.homepageStudioState.findFirstOrThrow();
          assert.equal(row1.draftRevision, row0.draftRevision);
          assert.deepEqual(row1.draftJson, row0.draftJson);
        } finally {
          await sql(`DROP TRIGGER IF EXISTS h53_fail_studio_audit ON "AuditLog"`);
          await sql(`DROP FUNCTION IF EXISTS h53_fail_studio_audit()`);
        }
      });
    });
  },
);

describe("H5.3 PostgreSQL integration availability", () => {
  it("reports whether the dedicated database was configured", () => {
    // Skipped suite is expected whenever no H5.3 database URL is provided.
    assert.equal(typeof enabled, "boolean");
  });
});
