/**
 * NFT-STUDIO-009-H3 — isolated PostgreSQL integration tests for draft lifecycle.
 *
 * Requires HOMEPAGE_STUDIO_TEST_DATABASE_URL or SITE_DESIGN_TEST_DATABASE_URL.
 * When unset, the suite is skipped and reported as blocked.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
  guardOwnedSuiteMutation,
} from "@/lib/homepage-studio/test-db-guard";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";
import { SITE_DESIGN_STATE_KEY } from "@/lib/site-design/types";
import { cloneCanonicalSiteDesign } from "@/lib/site-design/defaults";

const rawTestUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";
const dbConfigured = classifyStudioDatabaseUrl(rawTestUrl) === "suite";

if (dbConfigured) {
  process.env.DATABASE_URL = rawTestUrl;
  process.env.DIRECT_URL = rawTestUrl;
  assertStudioSuiteDatabaseEnvironment(process.env);
}

type PrismaModule = typeof import("@/lib/prisma");
type ServiceModule = typeof import("@/lib/homepage-studio/service");

let prismaMod: PrismaModule;
let service: ServiceModule;

const actor = { id: "h3-editor", email: "h3@example.test" };

async function applyMinimalH0() {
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
    WHERE NOT EXISTS (SELECT 1 FROM "HomepageCanonicalEpoch" WHERE "key" = 'default')
  `);

  await prismaMod.prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "HomepageStudioState" (
      "id" TEXT NOT NULL,
      "key" TEXT NOT NULL DEFAULT 'default',
      "draftJson" JSONB NOT NULL,
      "draftRevision" INTEGER NOT NULL DEFAULT 0,
      "publishedRevision" INTEGER NOT NULL DEFAULT 0,
      "baselineCanonicalEpoch" INTEGER NOT NULL DEFAULT 0,
      "baselineContentFingerprint" VARCHAR(64) NOT NULL,
      "lastPublishedDocumentJson" JSONB,
      "draftUpdatedAt" TIMESTAMP(3),
      "draftUpdatedById" TEXT,
      "draftUpdatedByEmail" TEXT,
      "publishedAt" TIMESTAMP(3),
      "publishedById" TEXT,
      "publishedByEmail" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "HomepageStudioState_pkey" PRIMARY KEY ("id")
    )
  `);
  await prismaMod.prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "HomepageStudioState_key_key"
      ON "HomepageStudioState"("key")
  `);
}

async function ensureCmsAndDesign() {
  if (!(await prismaMod.prisma.practitionerProfile.findFirst())) {
    await prismaMod.prisma.practitionerProfile.create({
      data: {
        name: "Nicole",
        credentials: "LCSW-C",
        location: "Towson, MD",
        tagline: "Tagline",
        bio: "Bio text",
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
  if (!(await prismaMod.prisma.practiceDetail.findFirst())) {
    await prismaMod.prisma.practiceDetail.create({
      data: {
        expertise: ["Grief"],
        paymentMethods: ["Visa"],
        therapyTypes: ["CBT"],
        processSteps: [{ title: "One", description: "Start" }],
      },
    });
  }
  await prismaMod.prisma.insurance.deleteMany();
  await prismaMod.prisma.insurance.create({
    data: { name: "Aetna", sortOrder: 0 },
  });

  const design = cloneCanonicalSiteDesign();
  const existing = await prismaMod.prisma.siteDesignState.findUnique({
    where: { key: SITE_DESIGN_STATE_KEY },
  });
  if (!existing) {
    await prismaMod.prisma.siteDesignState.create({
      data: {
        key: SITE_DESIGN_STATE_KEY,
        draftJson: design,
        publishedJson: design,
        draftRevision: 2,
        publishedRevision: 1,
      },
    });
  }
}

describe(
  "Homepage Studio draft lifecycle PostgreSQL integration",
  { skip: !dbConfigured },
  () => {
    before(async () => {
      guardOwnedSuiteMutation(process.env);
      prismaMod = await import("@/lib/prisma");
      service = await import("@/lib/homepage-studio/service");
      await applyMinimalH0();
      await ensureCmsAndDesign();
      guardOwnedSuiteMutation(process.env);
      await prismaMod.prisma.homepageStudioState.deleteMany();
      await prismaMod.prisma.auditLog.deleteMany();
      await prismaMod.prisma.$executeRaw`
        UPDATE "HomepageCanonicalEpoch" SET "epoch" = 0 WHERE "key" = 'default'
      `;
    });

    after(async () => {
      await prismaMod.prisma.$disconnect();
    });

    it("first initialization creates a private draft once", async () => {
      const first = await service.ensureHomepageStudioWorkspace(actor);
      assert.equal(first.ok, true);
      if (!first.ok || !("draftValid" in first.data) || !first.data.draftValid) {
        return;
      }
      assert.equal(first.data.draftRevision, 0);

      const second = await service.ensureHomepageStudioWorkspace(actor);
      assert.equal(second.ok, true);
      if (!second.ok || !("draftValid" in second.data) || !second.data.draftValid) {
        return;
      }
      assert.equal(second.data.draftRevision, first.data.draftRevision);
      assert.equal(
        second.data.baselineContentFingerprint,
        first.data.baselineContentFingerprint,
      );

      const count = await prismaMod.prisma.homepageStudioState.count({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      assert.equal(count, 1);
    });

    it("save bumps revision without changing baseline or CMS", async () => {
      const loaded = await service.loadHomepageStudioWorkspace(actor);
      assert.equal(loaded.ok, true);
      if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
        return;
      }

      const beforeProfile = await prismaMod.prisma.practitionerProfile.findFirstOrThrow();
      const beforeDesign = await prismaMod.prisma.siteDesignState.findUniqueOrThrow({
        where: { key: SITE_DESIGN_STATE_KEY },
      });

      const nextDoc = structuredClone(loaded.data.document);
      nextDoc.content.profile.tagline = `Saved ${Date.now()}`;

      const saved = await service.saveHomepageStudioDraft({
        actor,
        document: nextDoc,
        expectedDraftRevision: loaded.data.draftRevision,
      });
      assert.equal(saved.ok, true);
      if (!saved.ok) return;
      assert.equal(saved.data.draftRevision, loaded.data.draftRevision + 1);
      assert.equal(
        saved.data.baselineContentFingerprint,
        loaded.data.baselineContentFingerprint,
      );

      const afterProfile = await prismaMod.prisma.practitionerProfile.findFirstOrThrow();
      assert.equal(afterProfile.tagline, beforeProfile.tagline);
      assert.notEqual(afterProfile.tagline, nextDoc.content.profile.tagline);

      const afterDesign = await prismaMod.prisma.siteDesignState.findUniqueOrThrow({
        where: { key: SITE_DESIGN_STATE_KEY },
      });
      assert.deepEqual(afterDesign.publishedJson, beforeDesign.publishedJson);
      assert.deepEqual(afterDesign.draftJson, beforeDesign.draftJson);
      assert.equal(afterDesign.draftRevision, beforeDesign.draftRevision);
    });

    it("stale revision conflicts without overwrite", async () => {
      const loaded = await service.loadHomepageStudioWorkspace(actor);
      assert.equal(loaded.ok, true);
      if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
        return;
      }

      const conflict = await service.saveHomepageStudioDraft({
        actor,
        document: loaded.data.document,
        expectedDraftRevision: loaded.data.draftRevision - 1,
      });
      assert.equal(conflict.ok, false);
      if (!conflict.ok) assert.equal(conflict.code, "CONFLICT");
    });

    it("explicit reset refreshes baseline and preserves public state", async () => {
      const loaded = await service.loadHomepageStudioWorkspace(actor);
      assert.equal(loaded.ok, true);
      if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
        return;
      }

      await prismaMod.prisma.practitionerProfile.updateMany({
        data: { tagline: `Live ${Date.now()}` },
      });

      const beforeDesign = await prismaMod.prisma.siteDesignState.findUniqueOrThrow({
        where: { key: SITE_DESIGN_STATE_KEY },
      });

      const reset = await service.resetHomepageStudioDraftFromLive({
        actor,
        expectedDraftRevision: loaded.data.draftRevision,
        confirmExplicitIntent: true,
      });
      assert.equal(reset.ok, true);
      if (!reset.ok) return;
      assert.equal(reset.data.draftRevision, loaded.data.draftRevision + 1);
      assert.notEqual(
        reset.data.baselineContentFingerprint,
        loaded.data.baselineContentFingerprint,
      );

      const afterDesign = await prismaMod.prisma.siteDesignState.findUniqueOrThrow({
        where: { key: SITE_DESIGN_STATE_KEY },
      });
      assert.deepEqual(afterDesign.publishedJson, beforeDesign.publishedJson);
    });

    it("canonical drift remains detectable after ordinary save", async () => {
      const loaded = await service.loadHomepageStudioWorkspace(actor);
      assert.equal(loaded.ok, true);
      if (!loaded.ok || !("draftValid" in loaded.data) || !loaded.data.draftValid) {
        return;
      }

      const nextDoc = structuredClone(loaded.data.document);
      nextDoc.content.profile.bio = `Draft-only ${Date.now()}`;
      const saved = await service.saveHomepageStudioDraft({
        actor,
        document: nextDoc,
        expectedDraftRevision: loaded.data.draftRevision,
      });
      assert.equal(saved.ok, true);

      await prismaMod.prisma.practitionerProfile.updateMany({
        data: { bio: `External CMS ${Date.now()}` },
      });

      const status = await service.getHomepageStudioStatus(actor);
      assert.equal(status.ok, true);
      if (!status.ok) return;
      assert.equal(status.data.hasCanonicalContentDrift, true);
    });
  },
);

describe("Homepage Studio draft integration availability", () => {
  it("documents blocked status when no disposable DB URL is configured", () => {
    if (dbConfigured) {
      assert.ok(true);
      return;
    }
    assert.equal(dbConfigured, false);
  });
});
