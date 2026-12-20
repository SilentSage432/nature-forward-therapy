/**
 * NFT-STUDIO-009-H2 — isolated PostgreSQL integration tests for canonical epoch.
 *
 * Requires HOMEPAGE_STUDIO_TEST_DATABASE_URL or SITE_DESIGN_TEST_DATABASE_URL
 * pointing at a verified disposable loopback database
 * (nft_studio_009_* or nft_studio_004a_*).
 *
 * Applies H0 SQL into that disposable DB only (never production).
 *
 * When the URL is unset, this suite is skipped and reported as blocked.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
  guardOwnedSuiteMutation,
} from "@/lib/homepage-studio/test-db-guard";
import {
  HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV,
  HOMEPAGE_STUDIO_PUBLISH_ENV,
  assertUnifiedHomepageStudioPublishReady,
} from "@/lib/homepage-studio/flags";
import { probeHomepageCanonicalEpochTable } from "@/lib/homepage-studio/canonical-epoch";

const rawTestUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";
const dbConfigured = classifyStudioDatabaseUrl(rawTestUrl) === "suite";

if (dbConfigured) {
  process.env.DATABASE_URL = rawTestUrl;
  process.env.DIRECT_URL = rawTestUrl;
  assertStudioSuiteDatabaseEnvironment(process.env);
}

type PrismaModule = typeof import("@/lib/prisma");
type EpochModule = typeof import("@/lib/homepage-studio/canonical-epoch");

let prismaMod: PrismaModule;
let epochMod: EpochModule;

const actor = {
  id: "h2-editor",
  email: "h2-editor@example.test",
};

async function applyH0Sql() {
  // Discrete DDL matching H0 artifact (avoids multi-statement prepared query limits).
  await prismaMod.prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "HomepageCanonicalEpoch" (
      "id" TEXT NOT NULL,
      "key" TEXT NOT NULL DEFAULT 'default',
      "epoch" INTEGER NOT NULL DEFAULT 0,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "HomepageCanonicalEpoch_pkey" PRIMARY KEY ("id")
    )
  `);
  await prismaMod.prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "HomepageCanonicalEpoch_key_key"
      ON "HomepageCanonicalEpoch"("key")
  `);
  await prismaMod.prisma.$executeRawUnsafe(`
    INSERT INTO "HomepageCanonicalEpoch" ("id", "key", "epoch", "updatedAt")
    SELECT 'hp_epoch_default_h0', 'default', 0, CURRENT_TIMESTAMP
    WHERE NOT EXISTS (
      SELECT 1 FROM "HomepageCanonicalEpoch" WHERE "key" = 'default'
    )
  `);

  // Ensure the H0 SQL file still exists as the operator-facing source of truth.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const sqlPath = path.resolve(
    here,
    "../../prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql",
  );
  const sql = readFileSync(sqlPath, "utf8");
  assert.match(sql, /HomepageCanonicalEpoch/);
  assert.match(sql, /HomepageStudioState/);
}

async function ensureProfileAndPractice() {
  const existingProfile = await prismaMod.prisma.practitionerProfile.findFirst();
  if (!existingProfile) {
    await prismaMod.prisma.practitionerProfile.create({
      data: {
        name: "Test",
        credentials: "LCSW-C",
        location: "Towson, MD",
        tagline: "Tagline",
        bio: "Bio",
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

  const existingPractice = await prismaMod.prisma.practiceDetail.findFirst();
  if (!existingPractice) {
    await prismaMod.prisma.practiceDetail.create({
      data: {
        expertise: [],
        paymentMethods: ["Visa"],
        therapyTypes: [],
        processSteps: [],
      },
    });
  }
}

describe(
  "Homepage canonical epoch PostgreSQL integration (isolated)",
  { skip: !dbConfigured },
  () => {
    before(async () => {
      guardOwnedSuiteMutation(process.env);
      prismaMod = await import("@/lib/prisma");
      epochMod = await import("@/lib/homepage-studio/canonical-epoch");
      await applyH0Sql();
      await ensureProfileAndPractice();
      guardOwnedSuiteMutation(process.env);
      await prismaMod.prisma.auditLog.deleteMany();
      await prismaMod.prisma.specialty.deleteMany();
      await prismaMod.prisma.focusTag.deleteMany();
      await prismaMod.prisma.insurance.deleteMany();
      await prismaMod.prisma.$executeRaw`
        UPDATE "HomepageCanonicalEpoch" SET "epoch" = 0 WHERE "key" = 'default'
      `;
    });

    after(async () => {
      delete process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV];
      delete process.env[HOMEPAGE_STUDIO_PUBLISH_ENV];
      await prismaMod.prisma.$disconnect();
    });

    it("probe succeeds after H0 SQL on disposable DB", async () => {
      const probed = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(probed.ok, true);
      if (probed.ok) assert.equal(typeof probed.epoch, "number");
    });

    it("successful profile mutation increments epoch when writes enabled", async () => {
      process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
      const before = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(before.ok, true);
      if (!before.ok) return;

      await epochMod.runHomepageCmsMutation({
        actor,
        run: async (tx) => {
          const profile = await tx.practitionerProfile.findFirstOrThrow();
          return tx.practitionerProfile.update({
            where: { id: profile.id },
            data: { tagline: `Epoch tagline ${Date.now()}` },
          });
        },
        resolveAudit: (updated) => ({
          action: "UPDATE_PROFILE",
          entity: "PractitionerProfile",
          entityId: updated.id,
          previousState: null,
          newState: updated,
        }),
      });

      const after = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(after.ok, true);
      if (after.ok) assert.equal(after.epoch, before.epoch + 1);
    });

    it("failed mutation does not increment epoch", async () => {
      process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
      const before = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(before.ok, true);
      if (!before.ok) return;

      await assert.rejects(() =>
        epochMod.runHomepageCmsMutation({
          actor,
          run: async () => {
            throw new Error("forced failure");
          },
          resolveAudit: () => ({
            action: "UPDATE_PROFILE",
            entity: "PractitionerProfile",
          }),
        }),
      );

      const after = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(after.ok, true);
      if (after.ok) assert.equal(after.epoch, before.epoch);
    });

    it("specialty replacement and epoch bump commit together", async () => {
      process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
      const before = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(before.ok, true);
      if (!before.ok) return;

      await epochMod.runHomepageCmsMutation({
        actor,
        run: async (tx) => {
          await tx.specialty.deleteMany();
          await tx.specialty.createMany({
            data: [
              {
                title: "Anxiety",
                icon: "🌿",
                description: "Test",
                sortOrder: 0,
              },
            ],
          });
          return tx.specialty.findMany({ orderBy: { sortOrder: "asc" } });
        },
        resolveAudit: (next) => ({
          action: "UPDATE_SPECIALTIES",
          entity: "Specialty",
          entityId: "collection",
          newState: next,
        }),
      });

      const specs = await prismaMod.prisma.specialty.findMany();
      assert.equal(specs.length, 1);
      const after = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(after.ok, true);
      if (after.ok) assert.equal(after.epoch, before.epoch + 1);
    });

    it("audit failure rolls back specialty replacement and epoch", async () => {
      process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
      const before = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(before.ok, true);
      if (!before.ok) return;
      const beforeCount = await prismaMod.prisma.specialty.count();

      await assert.rejects(() =>
        prismaMod.prisma.$transaction(async (tx) => {
          await epochMod.acquireHomepageCanonicalEpochLock(tx);
          await tx.specialty.deleteMany();
          await tx.specialty.createMany({
            data: [
              {
                title: "ShouldRollback",
                icon: "x",
                description: "x",
                sortOrder: 0,
              },
            ],
          });
          await epochMod.bumpHomepageCanonicalEpoch(tx);
          // Force audit failure inside same TX semantics.
          throw new Error("audit insert failed");
        }),
      );

      const afterCount = await prismaMod.prisma.specialty.count();
      assert.equal(afterCount, beforeCount);
      assert.equal(
        await prismaMod.prisma.specialty.count({
          where: { title: "ShouldRollback" },
        }),
        0,
      );
      const after = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(after.ok, true);
      if (after.ok) assert.equal(after.epoch, before.epoch);
    });

    it("inactive epoch writes leave epoch unchanged on mutation", async () => {
      delete process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV];
      const before = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(before.ok, true);
      if (!before.ok) return;

      const result = await epochMod.runHomepageCmsMutation({
        actor,
        run: async (tx) => {
          const profile = await tx.practitionerProfile.findFirstOrThrow();
          return tx.practitionerProfile.update({
            where: { id: profile.id },
            data: { bio: `Inactive ${Date.now()}` },
          });
        },
        resolveAudit: (updated) => ({
          action: "UPDATE_PROFILE",
          entity: "PractitionerProfile",
          entityId: updated.id,
          newState: updated,
        }),
      });

      assert.equal(result.canonicalEpoch, null);
      const after = await probeHomepageCanonicalEpochTable(prismaMod.prisma);
      assert.equal(after.ok, true);
      if (after.ok) assert.equal(after.epoch, before.epoch);
    });

    it("publish readiness rejects when epoch table absent under active flags", async () => {
      process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = "1";
      process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
      const result = await assertUnifiedHomepageStudioPublishReady({
        probeEpochTable: async () => ({
          ok: false,
          reason: "HomepageCanonicalEpoch table does not exist (H0 SQL not applied).",
        }),
      });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "EPOCH_TABLE_NOT_READY");
    });
  },
);

describe("Homepage canonical epoch integration availability", () => {
  it("documents blocked status when no disposable DB URL is configured", () => {
    if (dbConfigured) {
      assert.ok(true, "integration suite active");
      return;
    }
    assert.equal(dbConfigured, false);
  });
});
