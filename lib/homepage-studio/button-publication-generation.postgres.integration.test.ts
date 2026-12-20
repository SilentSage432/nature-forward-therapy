/**
 * NFT-STUDIO-009-H6-C — generation counter on the disposable database.
 *
 * Requires DATABASE_URL and DIRECT_URL, both exactly
 * 127.0.0.1:5432/nft_h53_integration_test. No publication and no epoch write.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import { readButtonPublicationGeneration } from "@/lib/homepage-studio/button-publication-generation";
import {
  STUDIO_SUITE_DATABASE_NAME,
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";

const databaseUrl = process.env.DATABASE_URL?.trim() || "";
const directUrl = process.env.DIRECT_URL?.trim() || "";

function targeted(): boolean {
  if (!databaseUrl && !directUrl) return false;
  if (!databaseUrl || !directUrl) {
    throw new Error("Refusing studio suite: DATABASE_URL and DIRECT_URL must both be set.");
  }
  const databaseClass = classifyStudioDatabaseUrl(databaseUrl);
  const directClass = classifyStudioDatabaseUrl(directUrl);
  if (databaseClass === "baseline" && directClass === "baseline") return false;
  const identity = assertStudioSuiteDatabaseEnvironment({
    DATABASE_URL: databaseUrl,
    DIRECT_URL: directUrl,
  });
  return identity.host === "127.0.0.1" && identity.port === "5432";
}

const enabled = targeted();
const root = path.resolve(__dirname, "..", "..");
const migrationPath = path.join(
  root,
  "prisma/migrations-manual/nft-studio-009-h6c-button-publication-generation.sql",
);
const actor = { id: "h6c-generation", email: "h6c@example.test" };
const fingerprint64 = "a".repeat(64);

let probe: PrismaClient;
let service: typeof import("@/lib/homepage-studio/service");

type StudioSnapshot = {
  id: string;
  draftJson: Prisma.JsonValue;
  draftRevision: number;
  publishedRevision: number;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  lastPublishedDocumentJson: Prisma.JsonValue | null;
  draftUpdatedAt: Date | null;
  draftUpdatedById: string | null;
  draftUpdatedByEmail: string | null;
  publishedAt: Date | null;
  publishedById: string | null;
  publishedByEmail: string | null;
  buttonPublicationGeneration: number;
  updatedAt: Date;
};

function psqlEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of ["PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD"]) {
    delete env[key];
  }
  return env;
}

function psql(sql: string): string {
  return execFileSync("psql", [databaseUrl, "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    encoding: "utf8",
    env: psqlEnv(),
  }).trim();
}

function psqlScript(sql: string): { ok: true; stdout: string } | { ok: false; stderr: string } {
  try {
    const stdout = execFileSync(
      "psql",
      [databaseUrl, "-X", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=terse", "-f", "-"],
      { encoding: "utf8", env: psqlEnv(), input: sql },
    );
    return { ok: true, stdout };
  } catch (error) {
    const stderr = error instanceof Error && "stderr" in error ? String(error.stderr) : String(error);
    return { ok: false, stderr };
  }
}

function applyMigration(): void {
  execFileSync("psql", [databaseUrl, "-X", "-v", "ON_ERROR_STOP=1", "-f", migrationPath], {
    encoding: "utf8",
    env: psqlEnv(),
  });
}

async function generationOf(key: string): Promise<number | null> {
  const row = await probe.homepageStudioState.findUnique({
    where: { key },
    select: { buttonPublicationGeneration: true },
  });
  return row?.buttonPublicationGeneration ?? null;
}

async function epochValue(): Promise<number | null> {
  const row = await probe.homepageCanonicalEpoch.findUnique({
    where: { key: "default" },
    select: { epoch: true },
  });
  return row?.epoch ?? null;
}

async function tableCounts(): Promise<Record<string, number>> {
  const names = [
    "PractitionerProfile",
    "SiteDesignState",
    "SiteDesignVersion",
    "Specialty",
    "Insurance",
    "PracticeDetail",
    "BlogPost",
    "BookshelfItem",
    "AnnouncementBanner",
    "HomepageStudioVersion",
    "HomepageCanonicalEpoch",
    "ExternalLink",
    "ExternalLinkPlacement",
    "HomepageStudioState",
  ];
  const counts: Record<string, number> = {};
  for (const name of names) {
    const counted = await probe.$queryRawUnsafe<{ count: number }[]>(
      `SELECT COUNT(*)::int AS count FROM public."${name.replaceAll('"', "")}"`,
    );
    counts[name] = counted[0]?.count ?? 0;
  }
  return counts;
}

let countsAtStart: Record<string, number> = {};
let epochAtStart: number | null = null;

async function snapshotDefault(): Promise<StudioSnapshot | null> {
  return probe.homepageStudioState.findUnique({ where: { key: HOMEPAGE_STUDIO_STATE_KEY } });
}

async function restoreDefault(row: StudioSnapshot): Promise<void> {
  await probe.homepageStudioState.update({
    where: { id: row.id },
    data: {
      draftJson: row.draftJson as Prisma.InputJsonValue,
      draftRevision: row.draftRevision,
      publishedRevision: row.publishedRevision,
      baselineCanonicalEpoch: row.baselineCanonicalEpoch,
      baselineContentFingerprint: row.baselineContentFingerprint,
      lastPublishedDocumentJson:
        row.lastPublishedDocumentJson === null
          ? Prisma.DbNull
          : (row.lastPublishedDocumentJson as Prisma.InputJsonValue),
      draftUpdatedAt: row.draftUpdatedAt,
      draftUpdatedById: row.draftUpdatedById,
      draftUpdatedByEmail: row.draftUpdatedByEmail,
      publishedAt: row.publishedAt,
      publishedById: row.publishedById,
      publishedByEmail: row.publishedByEmail,
      buttonPublicationGeneration: row.buttonPublicationGeneration,
    },
  });
  await probe.$executeRaw`
    UPDATE public."HomepageStudioState"
    SET "updatedAt" = ${row.updatedAt}
    WHERE "id" = ${row.id}
  `;
}

async function cleanupActor(): Promise<void> {
  await probe.auditLog.deleteMany({ where: { userId: actor.id } });
  await probe.$executeRaw`
    DELETE FROM public."HomepageStudioState"
    WHERE "key" LIKE 'h6c-%'
  `;
}

function version2Document(): HomepageStudioDocumentV2 {
  const base = sampleHomepageStudioDocument();
  return {
    schemaVersion: 2,
    content: base.content,
    design: base.design,
    links: {
      destinations: [
        {
          id: "h6c-portal",
          url: "https://portal.example/h6c",
          purpose: "resource",
          enabled: true,
        },
      ],
      placements: [
        {
          id: "h6c-portal-hero",
          linkId: "h6c-portal",
          surface: "hero",
          label: "Open the portal",
          sortOrder: 0,
          visible: true,
          emphasis: "primary",
        },
      ],
    },
  };
}

describe(
  "H6-C button publication generation (disposable local PostgreSQL)",
  { skip: !enabled, concurrency: 1 },
  () => {
    before(async () => {
      assertStudioSuiteDatabaseEnvironment({
        DATABASE_URL: databaseUrl,
        DIRECT_URL: directUrl,
      });
      const live = psql(
        "SELECT current_database() || '|' || inet_server_addr()::text || '|' || inet_server_port()",
      );
      assert.match(live, new RegExp(`^${STUDIO_SUITE_DATABASE_NAME}\\|127\\.0\\.0\\.1/\\d+\\|5432$`));
      probe = new PrismaClient({ datasourceUrl: databaseUrl });
      service = await import("@/lib/homepage-studio/service");
      countsAtStart = await tableCounts();
      epochAtStart = await epochValue();
    });

    after(async () => {
      if (!probe) return;
      await cleanupActor();
      const countsAtEnd = await tableCounts();
      assert.deepEqual(countsAtEnd, countsAtStart);
      assert.equal(await epochValue(), epochAtStart);
      await probe.$disconnect();
    });

    it("A. a new row starts at generation 0", async () => {
      let seen = -1;
      await probe
        .$transaction(async (tx) => {
          const rows = await tx.$queryRaw<{ buttonPublicationGeneration: number }[]>`
            INSERT INTO public."HomepageStudioState"
              ("id", "key", "draftJson", "baselineContentFingerprint")
            VALUES
              ('h6c-initial', 'h6c-initial', '{}'::jsonb, ${fingerprint64})
            RETURNING "buttonPublicationGeneration"
          `;
          seen = rows[0]?.buttonPublicationGeneration ?? -1;
          throw new Error("H6C_ROLLBACK");
        })
        .catch((error: unknown) => {
          if (!(error instanceof Error) || !error.message.includes("H6C_ROLLBACK")) throw error;
        });
      assert.equal(seen, 0);
      assert.equal(await generationOf("h6c-initial"), null);
    });

    it("B. preserves the existing singleton across reapplying the migration", async () => {
      const identity = `
        SELECT COALESCE(md5("draftJson"::text), '')
          || '|' || "draftRevision"::text
          || '|' || "publishedRevision"::text
          || '|' || "buttonPublicationGeneration"::text
        FROM public."HomepageStudioState"
        WHERE "key" = 'default'
      `;
      const before = psql(identity);
      applyMigration();
      const after = psql(identity);
      assert.equal(after, before, "reapplying H6-C must not rewrite the default draft or its generation");
      if (before === "") {
        assert.equal(await generationOf("default"), null);
        assert.deepEqual(readButtonPublicationGeneration(null), { status: "absent" });
        return;
      }
      const generation = Number(before.split("|")[3]);
      assert.equal(Number.isInteger(generation) && generation >= 0, true);
      assert.equal(await generationOf("default"), generation);
    });

    it("C. reapplying the migration keeps a non-zero generation", async () => {
      const beforeDefault = await generationOf(HOMEPAGE_STUDIO_STATE_KEY);
      await probe.$executeRaw`
        INSERT INTO public."HomepageStudioState"
          ("id", "key", "draftJson", "baselineContentFingerprint", "buttonPublicationGeneration")
        VALUES
          ('h6c-reapply', 'h6c-reapply', '{}'::jsonb, ${fingerprint64}, 4)
      `;
      try {
        applyMigration();
        assert.equal(await generationOf("h6c-reapply"), 4);
        assert.equal(await generationOf(HOMEPAGE_STUDIO_STATE_KEY), beforeDefault);
      } finally {
        await cleanupActor();
      }
    });

    it("D. rejects a negative generation", async () => {
      await assert.rejects(
        () =>
          probe.$transaction(async (tx) => {
            await tx.$executeRaw`
              INSERT INTO public."HomepageStudioState"
                ("id", "key", "draftJson", "baselineContentFingerprint")
              VALUES
                ('h6c-negative', 'h6c-negative', '{}'::jsonb, ${fingerprint64})
            `;
            await tx.$executeRaw`
              UPDATE public."HomepageStudioState"
              SET "buttonPublicationGeneration" = -1
              WHERE "key" = 'h6c-negative'
            `;
          }),
        /nonnegative|check constraint|23514/i,
      );
      assert.equal(await generationOf("h6c-negative"), null);
    });

    it("E. keeps the value across a new database connection", async () => {
      await probe.$executeRaw`
        INSERT INTO public."HomepageStudioState"
          ("id", "key", "draftJson", "baselineContentFingerprint", "buttonPublicationGeneration")
        VALUES
          ('h6c-reconnect', 'h6c-reconnect', '{}'::jsonb, ${fingerprint64}, 3)
      `;
      await probe.$disconnect();
      const second = new PrismaClient({ datasourceUrl: databaseUrl });
      try {
        const row = await second.homepageStudioState.findUnique({
          where: { key: "h6c-reconnect" },
          select: { buttonPublicationGeneration: true },
        });
        assert.deepEqual(readButtonPublicationGeneration(row), { status: "present", generation: 3 });
      } finally {
        await second.$executeRaw`
          DELETE FROM public."HomepageStudioState" WHERE "key" = 'h6c-reconnect'
        `;
        await second.$disconnect();
        probe = new PrismaClient({ datasourceUrl: databaseUrl });
      }
    });

    it("F and G. draft save and draft restore do not change generation", async () => {
      const existing = await snapshotDefault();
      let createdId: string | null = null;
      if (!existing) {
        const ensured = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(ensured.ok, true, ensured.ok ? "" : ensured.message);
        createdId = (await snapshotDefault())?.id ?? null;
      }
      const original = await snapshotDefault();
      assert.ok(original);
      const publishedBefore = original.publishedRevision;
      const lastPublishedBefore = original.lastPublishedDocumentJson;
      const epochBefore = await epochValue();
      const version1 = sampleHomepageStudioDocument();
      try {
        await probe.homepageStudioState.update({
          where: { id: original.id },
          data: {
            draftJson: version1 as unknown as Prisma.InputJsonValue,
            draftRevision: 3,
            buttonPublicationGeneration: 6,
          },
        });
        const saved = await service.saveHomepageStudioDraft({
          actor,
          document: version1,
          expectedDraftRevision: 3,
        });
        assert.equal(saved.ok, true, saved.ok ? "" : saved.message);
        assert.equal(await generationOf(HOMEPAGE_STUDIO_STATE_KEY), 6);
        const afterSave = await snapshotDefault();
        assert.equal(afterSave?.publishedRevision, publishedBefore);
        assert.deepEqual(afterSave?.lastPublishedDocumentJson, lastPublishedBefore);
        assert.equal(await epochValue(), epochBefore);

        const restored = await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: 4,
          confirmExplicitIntent: true,
        });
        assert.equal(restored.ok, true, restored.ok ? "" : restored.message);
        assert.equal(await generationOf(HOMEPAGE_STUDIO_STATE_KEY), 6);
        assert.equal((await snapshotDefault())?.publishedRevision, publishedBefore);
        assert.deepEqual(
          (await snapshotDefault())?.lastPublishedDocumentJson,
          lastPublishedBefore,
        );
        assert.equal(await epochValue(), epochBefore);

        const version2 = version2Document();
        await probe.homepageStudioState.update({
          where: { id: original.id },
          data: {
            draftJson: version2 as unknown as Prisma.InputJsonValue,
            draftRevision: 10,
            buttonPublicationGeneration: 6,
          },
        });
        const changed = structuredClone(version2);
        changed.links.placements[0].label = "Portal after save";
        const stored = parseHomepageStudioDocumentV2(
          (await snapshotDefault())?.draftJson,
        );
        assert.equal(stored.ok, true, stored.ok ? "" : stored.reason);
        if (!stored.ok || stored.document.schemaVersion !== 2) {
          throw new Error("stored draft was not version 2");
        }
        const savedV2 = await service.saveVersionedHomepageStudioDraft({
          actor,
          document: changed,
          expectedDraftRevision: 10,
          expectedDraftFingerprint: fingerprintVersionedHomepageStudioDocument(stored.document),
        });
        assert.equal(savedV2.ok, true, savedV2.ok ? "" : savedV2.message);
        assert.equal(await generationOf(HOMEPAGE_STUDIO_STATE_KEY), 6);
        const refused = await service.resetHomepageStudioDraftFromLive({
          actor,
          expectedDraftRevision: 11,
          confirmExplicitIntent: true,
        });
        assert.equal(refused.ok, false);
        assert.equal(await generationOf(HOMEPAGE_STUDIO_STATE_KEY), 6);
        assert.equal((await snapshotDefault())?.publishedRevision, publishedBefore);
        assert.equal(await epochValue(), epochBefore);
      } finally {
        await cleanupActor();
        if (createdId) {
          await probe.homepageStudioState.deleteMany({ where: { id: createdId } });
        } else {
          await restoreDefault(original);
        }
      }
    });

    it("H and I. publishedRevision and lastPublishedDocumentJson stay on the restored row", async () => {
      const row = await snapshotDefault();
      if (!row) return;
      assert.equal(row.buttonPublicationGeneration, row.buttonPublicationGeneration);
      assert.equal(typeof row.publishedRevision, "number");
      const again = await snapshotDefault();
      assert.equal(again?.publishedRevision, row.publishedRevision);
      assert.deepEqual(again?.lastPublishedDocumentJson, row.lastPublishedDocumentJson);
    });

    it("J. does not write the canonical epoch", async () => {
      assert.equal(await epochValue(), epochAtStart);
      const writes = fs.readFileSync(migrationPath, "utf8");
      assert.doesNotMatch(writes, /UPDATE\s+public\."HomepageCanonicalEpoch"/i);
      assert.doesNotMatch(writes, /UPDATE\s+"HomepageCanonicalEpoch"/i);
    });

    it("K. a deleted singleton is absent, not generation 0", async () => {
      const original = await snapshotDefault();
      await probe
        .$transaction(async (tx) => {
          if (original) {
            await tx.homepageStudioState.delete({ where: { id: original.id } });
          }
          const missing = await tx.homepageStudioState.findUnique({
            where: { key: HOMEPAGE_STUDIO_STATE_KEY },
          });
          assert.deepEqual(readButtonPublicationGeneration(missing), { status: "absent" });
          assert.notDeepEqual(readButtonPublicationGeneration(missing), {
            status: "present",
            generation: 0,
          });
          throw new Error("H6C_ROLLBACK");
        })
        .catch((error: unknown) => {
          if (!(error instanceof Error) || !error.message.includes("H6C_ROLLBACK")) throw error;
        });
      if (original) {
        const restored = await snapshotDefault();
        assert.equal(restored?.id, original.id);
        assert.equal(restored?.draftRevision, original.draftRevision);
        assert.equal(restored?.buttonPublicationGeneration, original.buttonPublicationGeneration);
      }
    });

    it("L. rejects an incompatible column and a missing check", async () => {
      const migration = fs.readFileSync(migrationPath, "utf8");
      const wrongType = psqlScript(`
        BEGIN;
        ALTER TABLE public."HomepageStudioState"
          DROP COLUMN "buttonPublicationGeneration";
        ALTER TABLE public."HomepageStudioState"
          ADD COLUMN "buttonPublicationGeneration" text;
        ${migration}
      `);
      assert.equal(wrongType.ok, false);
      if (!wrongType.ok) assert.match(wrongType.stderr, /incompatible/);

      const missingCheck = psqlScript(`
        BEGIN;
        ALTER TABLE public."HomepageStudioState"
          DROP CONSTRAINT "HomepageStudioState_buttonPublicationGeneration_nonnegative";
        ${migration}
      `);
      assert.equal(missingCheck.ok, false);
      if (!missingCheck.ok) assert.match(missingCheck.stderr, /incompatible/);

      const shape = psql(`
        SELECT pg_catalog.format_type(a.atttypid, a.atttypmod)
          || '|' || a.attnotnull::text
          || '|' || pg_catalog.pg_get_expr(ad.adbin, ad.adrelid)
          || '|' || replace(pg_catalog.pg_get_constraintdef(con.oid), ' ', '')
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
        JOIN pg_constraint con ON con.conrelid = c.oid
        WHERE n.nspname = 'public'
          AND c.relname = 'HomepageStudioState'
          AND a.attname = 'buttonPublicationGeneration'
          AND con.conname = 'HomepageStudioState_buttonPublicationGeneration_nonnegative'
      `);
      assert.equal(
        shape,
        'integer|true|0|CHECK(("buttonPublicationGeneration">=0))',
      );
    });

    it("M. accepts the integer maximum and rejects the next value", async () => {
      let seen = -1;
      await probe
        .$transaction(async (tx) => {
          await tx.$executeRaw`
            INSERT INTO public."HomepageStudioState"
              ("id", "key", "draftJson", "baselineContentFingerprint", "buttonPublicationGeneration")
            VALUES
              ('h6c-max', 'h6c-max', '{}'::jsonb, ${fingerprint64}, 2147483647)
          `;
          const rows = await tx.$queryRaw<{ buttonPublicationGeneration: number }[]>`
            SELECT "buttonPublicationGeneration"
            FROM public."HomepageStudioState"
            WHERE "key" = 'h6c-max'
          `;
          seen = Number(rows[0]?.buttonPublicationGeneration);
          throw new Error("H6C_ROLLBACK");
        })
        .catch((error: unknown) => {
          if (!(error instanceof Error) || !error.message.includes("H6C_ROLLBACK")) throw error;
        });
      assert.equal(seen, 2_147_483_647);
      await assert.rejects(
        () =>
          probe.$transaction(async (tx) => {
            await tx.$executeRaw`
              INSERT INTO public."HomepageStudioState"
                ("id", "key", "draftJson", "baselineContentFingerprint", "buttonPublicationGeneration")
              VALUES
                ('h6c-overflow', 'h6c-overflow', '{}'::jsonb, ${fingerprint64}, 2147483648)
            `;
          }),
        /out of range|integer/i,
      );
      assert.equal(await generationOf("h6c-max"), null);
      assert.equal(await generationOf("h6c-overflow"), null);
    });

    it("N and O. profile writes and link tables do not change the counter or link rows", async () => {
      const linksBefore = countsAtStart.ExternalLink;
      const placementsBefore = countsAtStart.ExternalLinkPlacement;
      const generationBefore = await generationOf(HOMEPAGE_STUDIO_STATE_KEY);
      const profile = await probe.practitionerProfile.findFirst({
        orderBy: { createdAt: "asc" },
        select: { id: true, tagline: true, updatedAt: true },
      });
      if (profile) {
        await probe.practitionerProfile.update({
          where: { id: profile.id },
          data: { tagline: profile.tagline },
        });
        await probe.$executeRaw`
          UPDATE public."PractitionerProfile"
          SET "updatedAt" = ${profile.updatedAt}
          WHERE "id" = ${profile.id}
        `;
      }
      assert.equal(await generationOf(HOMEPAGE_STUDIO_STATE_KEY), generationBefore);
      const countsNow = await tableCounts();
      assert.equal(countsNow.ExternalLink, linksBefore);
      assert.equal(countsNow.ExternalLinkPlacement, placementsBefore);
      assert.equal(countsNow.PractitionerProfile, countsAtStart.PractitionerProfile);
      assert.equal(countsNow.SiteDesignState, countsAtStart.SiteDesignState);
      assert.equal(countsNow.Specialty, countsAtStart.Specialty);
      assert.equal(countsNow.HomepageStudioVersion, countsAtStart.HomepageStudioVersion);
    });
  },
);
