/**
 * NFT-STUDIO-010-D / R2 — disposable PostgreSQL verification of Activity
 * rollback eligibility and atomic concurrency guards. Runs only against the
 * owned H6-I suite database.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";

const rawUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";
const enabled = classifyStudioDatabaseUrl(rawUrl) === "suite";

if (enabled) {
  process.env.DATABASE_URL = rawUrl;
  process.env.DIRECT_URL = rawUrl;
  assertStudioSuiteDatabaseEnvironment(process.env);
}

const actor = { id: "010d-developer", email: "010d@example.test" };
const PREFIX = "010d-rollback";
const HOMEPAGE_LOCK = 909_004_001;

let probe: PrismaClient;
let holder: PrismaClient;
let auditMod: typeof import("@/lib/audit");

const profileFixture = {
  name: `${PREFIX}-profile`,
  credentials: "LCSW-C",
  location: "Towson, MD",
  tagline: "Before tagline",
  bio: "Fixture bio",
  bioHighlight: "Highlight",
  headshotPath: "/images/nicole.jpg",
  headwayUrl: "https://example.com/headway",
  psychologyTodayUrl: "https://example.com/pt",
  heroBackgroundUrl: "/images/hero/forest-1280.webp",
  aboutImageUrl: "https://example.com/about.jpg",
  specialtiesImageUrl: "https://example.com/spec.jpg",
  contactImageUrl: "https://example.com/contact.jpg",
};

async function cleanup() {
  await probe.auditLog.deleteMany({
    where: { userId: actor.id },
  });
  await probe.blogPost.deleteMany({
    where: { slug: { startsWith: PREFIX } },
  });
  await probe.bookshelfItem.deleteMany({
    where: { title: { startsWith: PREFIX } },
  });
  await probe.announcementBanner.deleteMany({
    where: { text: { startsWith: PREFIX } },
  });
  await probe.practitionerProfile.deleteMany({
    where: { name: { startsWith: PREFIX } },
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

async function rollbackAuditCount(entityId: string) {
  return probe.auditLog.count({
    where: { userId: actor.id, action: "ROLLBACK", entityId },
  });
}

describe(
  "010-D Activity rollback eligibility (disposable local database only)",
  { skip: !enabled },
  () => {
    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      holder = new PrismaClient({
        datasourceUrl: `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}connection_limit=1`,
      });
      auditMod = await import("@/lib/audit");
      await cleanup();
    });

    after(async () => {
      await cleanup().catch(() => undefined);
      await probe.$disconnect();
      await holder.$disconnect();
    });

    it("M. supported UPDATE rollback still restores the prior BlogPost snapshot", async () => {
      const created = await probe.blogPost.create({
        data: {
          title: "Before title",
          slug: `${PREFIX}-supported`,
          excerpt: "Before excerpt",
          content: "Before body",
          category: "Practice",
          published: false,
        },
      });
      const updated = await probe.blogPost.update({
        where: { id: created.id },
        data: { title: "After title", slug: `${PREFIX}-supported-after` },
      });
      const log = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: JSON.stringify(created),
          newState: JSON.stringify(updated),
        },
      });

      const result = await auditMod.rollbackAuditLog(log.id, actor);
      assert.equal(result.ok, true, JSON.stringify(result));
      const restored = await probe.blogPost.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(restored.title, "Before title");
      assert.equal(restored.slug, `${PREFIX}-supported`);
      const rollbackRows = await probe.auditLog.count({
        where: { userId: actor.id, action: "ROLLBACK", entityId: created.id },
      });
      assert.equal(rollbackRows, 1);
    });

    it("L. unsupported Specialty rows are rejected before mutation", async () => {
      const before = await probe.specialty.count();
      const rollbackBefore = await probe.auditLog.count({
        where: { userId: actor.id, action: "ROLLBACK" },
      });
      const log = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_SPECIALTIES",
          entity: "Specialty",
          entityId: "collection",
          previousState: JSON.stringify({ specialties: [], focusTags: [] }),
          newState: JSON.stringify({ specialties: [], focusTags: [] }),
        },
      });
      const result = await auditMod.rollbackAuditLog(log.id, actor);
      assert.equal(result.ok, false);
      assert.equal(await probe.specialty.count(), before);
      assert.equal(
        await probe.auditLog.count({
          where: { userId: actor.id, action: "ROLLBACK" },
        }),
        rollbackBefore,
      );
    });

    it("B/D/E. DELETE, missing, and malformed snapshots are rejected before mutation", async () => {
      const created = await probe.blogPost.create({
        data: {
          title: "Keep title",
          slug: `${PREFIX}-reject`,
          excerpt: "Excerpt",
          content: "Body",
          category: "Practice",
          published: false,
        },
      });

      const deleteLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "DELETE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: JSON.stringify(created),
          newState: null,
        },
      });
      const missingLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: null,
          newState: JSON.stringify(created),
        },
      });
      const malformedLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: "{bad",
          newState: JSON.stringify(created),
        },
      });

      for (const id of [deleteLog.id, missingLog.id, malformedLog.id]) {
        const result = await auditMod.rollbackAuditLog(id, actor);
        assert.equal(result.ok, false, id);
      }

      const unchanged = await probe.blogPost.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(unchanged.title, "Keep title");
    });

    it("F. missing targets are rejected without creating a restore row", async () => {
      const log = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: `${PREFIX}-missing-target`,
          previousState: JSON.stringify({
            id: `${PREFIX}-missing-target`,
            title: "Gone",
            slug: `${PREFIX}-gone`,
            excerpt: "Excerpt",
            content: "Body",
            category: "Practice",
            published: false,
          }),
          newState: JSON.stringify({
            id: `${PREFIX}-missing-target`,
            title: "After",
            slug: `${PREFIX}-gone-after`,
            excerpt: "Excerpt",
            content: "Body",
            category: "Practice",
            published: false,
          }),
        },
      });
      const result = await auditMod.rollbackAuditLog(log.id, actor);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.match(result.message, /no longer available/i);
      }
    });

    it("G. an already-reverted event cannot be applied again", async () => {
      const created = await probe.blogPost.create({
        data: {
          title: "Original",
          slug: `${PREFIX}-again`,
          excerpt: "Excerpt",
          content: "Body",
          category: "Practice",
          published: false,
        },
      });
      const updated = await probe.blogPost.update({
        where: { id: created.id },
        data: { title: "Changed" },
      });
      const log = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: JSON.stringify(created),
          newState: JSON.stringify(updated),
        },
      });

      const first = await auditMod.rollbackAuditLog(log.id, actor);
      assert.equal(first.ok, true, JSON.stringify(first));
      const second = await auditMod.rollbackAuditLog(log.id, actor);
      assert.equal(second.ok, false);
      const restored = await probe.blogPost.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(restored.title, "Original");
    });

    it("H. a superseded event cannot overwrite a newer BlogPost title", async () => {
      const created = await probe.blogPost.create({
        data: {
          title: "Original",
          slug: `${PREFIX}-stale`,
          excerpt: "Excerpt",
          content: "Body",
          category: "Practice",
          published: false,
        },
      });
      const firstUpdate = await probe.blogPost.update({
        where: { id: created.id },
        data: { title: "First change" },
      });
      const firstLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: JSON.stringify(created),
          newState: JSON.stringify(firstUpdate),
        },
      });
      const secondUpdate = await probe.blogPost.update({
        where: { id: created.id },
        data: { title: "Second change" },
      });
      await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: JSON.stringify(firstUpdate),
          newState: JSON.stringify(secondUpdate),
        },
      });

      const result = await auditMod.rollbackAuditLog(firstLog.id, actor);
      assert.equal(result.ok, false);
      const current = await probe.blogPost.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(current.title, "Second change");
    });

    it("R2-A. BlogPost concurrent title update is not overwritten", async () => {
      const created = await probe.blogPost.create({
        data: {
          title: `${PREFIX} before`,
          slug: `${PREFIX}-race-blog`,
          excerpt: "Excerpt",
          content: "Body",
          category: "Practice",
          published: false,
        },
      });
      const updated = await probe.blogPost.update({
        where: { id: created.id },
        data: { title: `${PREFIX} after` },
      });
      const log = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: JSON.stringify(created),
          newState: JSON.stringify(updated),
        },
      });

      let rollbackPromise: Promise<{ ok: boolean; message: string }> | undefined;
      await holder.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "BlogPost" WHERE "id" = ${created.id} FOR UPDATE`;
        rollbackPromise = auditMod.rollbackAuditLog(log.id, actor);
        await waitForLockWaiters(1);
        const newer = await tx.blogPost.update({
          where: { id: created.id },
          data: { title: `${PREFIX} concurrent newer` },
        });
        await tx.auditLog.create({
          data: {
            userId: actor.id,
            userEmail: actor.email,
            action: "UPDATE_ARTICLE",
            entity: "BlogPost",
            entityId: created.id,
            previousState: JSON.stringify(updated),
            newState: JSON.stringify(newer),
          },
        });
      });

      const result = await rollbackPromise!;
      assert.equal(result.ok, false, JSON.stringify(result));
      const current = await probe.blogPost.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(current.title, `${PREFIX} concurrent newer`);
      assert.equal(await rollbackAuditCount(created.id), 0);
    });

    it("R2-A2. an unaudited concurrent BlogPost write is not overwritten", async () => {
      const created = await probe.blogPost.create({
        data: {
          title: `${PREFIX} before`,
          slug: `${PREFIX}-race-blog-unaudited`,
          excerpt: "Excerpt",
          content: "Body",
          category: "Practice",
          published: false,
        },
      });
      const updated = await probe.blogPost.update({
        where: { id: created.id },
        data: { title: `${PREFIX} after` },
      });
      const log = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: JSON.stringify(created),
          newState: JSON.stringify(updated),
        },
      });

      let rollbackPromise: Promise<{ ok: boolean; message: string }> | undefined;
      await holder.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "BlogPost" WHERE "id" = ${created.id} FOR UPDATE`;
        rollbackPromise = auditMod.rollbackAuditLog(log.id, actor);
        await waitForLockWaiters(1);
        await tx.blogPost.update({
          where: { id: created.id },
          data: { title: `${PREFIX} unaudited newer` },
        });
      });

      const result = await rollbackPromise!;
      assert.equal(result.ok, false, JSON.stringify(result));
      const current = await probe.blogPost.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(current.title, `${PREFIX} unaudited newer`);
      assert.equal(await rollbackAuditCount(created.id), 0);
    });

    it("R2-B. PractitionerProfile concurrent tagline update is not overwritten", async () => {
      const created = await probe.practitionerProfile.create({
        data: profileFixture,
      });
      const updated = await probe.practitionerProfile.update({
        where: { id: created.id },
        data: { tagline: `${PREFIX} after` },
      });
      const log = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_PROFILE",
          entity: "PractitionerProfile",
          entityId: created.id,
          previousState: JSON.stringify(created),
          newState: JSON.stringify(updated),
        },
      });

      let rollbackPromise: Promise<{ ok: boolean; message: string }> | undefined;
      await holder.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${HOMEPAGE_LOCK})`;
        rollbackPromise = auditMod.rollbackAuditLog(log.id, actor);
        await waitForLockWaiters(1);
        const newer = await tx.practitionerProfile.update({
          where: { id: created.id },
          data: { tagline: `${PREFIX} concurrent newer` },
        });
        await tx.auditLog.create({
          data: {
            userId: actor.id,
            userEmail: actor.email,
            action: "UPDATE_PROFILE",
            entity: "PractitionerProfile",
            entityId: created.id,
            previousState: JSON.stringify(updated),
            newState: JSON.stringify(newer),
          },
        });
      });

      const result = await rollbackPromise!;
      assert.equal(result.ok, false, JSON.stringify(result));
      const current = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(current.tagline, `${PREFIX} concurrent newer`);
      assert.equal(await rollbackAuditCount(created.id), 0);
    });

    it("R2-C. two simultaneous rollbacks cannot both consume the same event", async () => {
      const created = await probe.blogPost.create({
        data: {
          title: `${PREFIX} before`,
          slug: `${PREFIX}-race-double`,
          excerpt: "Excerpt",
          content: "Body",
          category: "Practice",
          published: false,
        },
      });
      const updated = await probe.blogPost.update({
        where: { id: created.id },
        data: { title: `${PREFIX} after` },
      });
      const log = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: JSON.stringify(created),
          newState: JSON.stringify(updated),
        },
      });

      let first: Promise<{ ok: boolean; message: string }> | undefined;
      let second: Promise<{ ok: boolean; message: string }> | undefined;
      await holder.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "BlogPost" WHERE "id" = ${created.id} FOR UPDATE`;
        first = auditMod.rollbackAuditLog(log.id, actor);
        second = auditMod.rollbackAuditLog(log.id, actor);
        await waitForLockWaiters(2);
      });

      const results = await Promise.all([first!, second!]);
      const successes = results.filter((result) => result.ok);
      const failures = results.filter((result) => !result.ok);
      assert.equal(successes.length, 1, JSON.stringify(results));
      assert.equal(failures.length, 1, JSON.stringify(results));
      const current = await probe.blogPost.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(current.title, `${PREFIX} before`);
      assert.equal(await rollbackAuditCount(created.id), 1);
    });

    it("R2-D/E/F. a writer after rollback begins leaves newer state and no success audit", async () => {
      const created = await probe.blogPost.create({
        data: {
          title: `${PREFIX} before`,
          slug: `${PREFIX}-race-window`,
          excerpt: "Excerpt",
          content: "Body",
          category: "Practice",
          published: false,
        },
      });
      const updated = await probe.blogPost.update({
        where: { id: created.id },
        data: { title: `${PREFIX} after` },
      });
      const log = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ARTICLE",
          entity: "BlogPost",
          entityId: created.id,
          previousState: JSON.stringify(created),
          newState: JSON.stringify(updated),
        },
      });

      let sawWaiter = false;
      let rollbackPromise: Promise<{ ok: boolean; message: string }> | undefined;
      await holder.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "BlogPost" WHERE "id" = ${created.id} FOR UPDATE`;
        rollbackPromise = auditMod.rollbackAuditLog(log.id, actor);
        await waitForLockWaiters(1);
        sawWaiter = true;
        await tx.blogPost.update({
          where: { id: created.id },
          data: { title: `${PREFIX} window newer` },
        });
      });

      assert.equal(sawWaiter, true);
      const result = await rollbackPromise!;
      assert.equal(result.ok, false, JSON.stringify(result));
      const current = await probe.blogPost.findUniqueOrThrow({
        where: { id: created.id },
      });
      assert.equal(current.title, `${PREFIX} window newer`);
      assert.equal(await rollbackAuditCount(created.id), 0);
    });

    it("R2 six-entity sequential restore remains functional", async () => {
      const bookshelf = await probe.bookshelfItem.create({
        data: {
          title: `${PREFIX}-book`,
          author: "Author",
          type: "Book",
          category: "Practice",
          personalNote: "Note",
          published: true,
        },
      });
      const bookshelfUpdated = await probe.bookshelfItem.update({
        where: { id: bookshelf.id },
        data: { title: `${PREFIX}-book-after` },
      });
      const bookshelfLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_BOOKSHELF_ITEM",
          entity: "BookshelfItem",
          entityId: bookshelf.id,
          previousState: JSON.stringify(bookshelf),
          newState: JSON.stringify(bookshelfUpdated),
        },
      });
      const bookshelfResult = await auditMod.rollbackAuditLog(
        bookshelfLog.id,
        actor,
      );
      assert.equal(bookshelfResult.ok, true, JSON.stringify(bookshelfResult));
      assert.equal(
        (await probe.bookshelfItem.findUniqueOrThrow({ where: { id: bookshelf.id } }))
          .title,
        `${PREFIX}-book`,
      );

      const banner = await probe.announcementBanner.create({
        data: {
          text: `${PREFIX}-banner`,
          isActive: false,
        },
      });
      const bannerUpdated = await probe.announcementBanner.update({
        where: { id: banner.id },
        data: { text: `${PREFIX}-banner-after` },
      });
      const bannerLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ANNOUNCEMENT",
          entity: "AnnouncementBanner",
          entityId: banner.id,
          previousState: JSON.stringify(banner),
          newState: JSON.stringify(bannerUpdated),
        },
      });
      const bannerResult = await auditMod.rollbackAuditLog(bannerLog.id, actor);
      assert.equal(bannerResult.ok, true, JSON.stringify(bannerResult));
      assert.equal(
        (
          await probe.announcementBanner.findUniqueOrThrow({
            where: { id: banner.id },
          })
        ).text,
        `${PREFIX}-banner`,
      );

      const existingConfig = await probe.siteConfig.findFirst({
        orderBy: { createdAt: "asc" },
      });
      const config =
        existingConfig ??
        (await probe.siteConfig.create({
          data: {
            siteTitle: `${PREFIX}-site`,
            siteDescription: "Before description",
          },
        }));
      const configBefore = { ...config };
      const configUpdated = await probe.siteConfig.update({
        where: { id: config.id },
        data: { siteTitle: `${PREFIX}-site-after` },
      });
      const configLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_SETTINGS",
          entity: "SiteConfig",
          entityId: config.id,
          previousState: JSON.stringify(configBefore),
          newState: JSON.stringify(configUpdated),
        },
      });
      const configResult = await auditMod.rollbackAuditLog(configLog.id, actor);
      assert.equal(configResult.ok, true, JSON.stringify(configResult));
      assert.equal(
        (await probe.siteConfig.findUniqueOrThrow({ where: { id: config.id } }))
          .siteTitle,
        configBefore.siteTitle,
      );
      if (!existingConfig) {
        await probe.siteConfig.delete({ where: { id: config.id } });
      } else {
        await probe.siteConfig.update({
          where: { id: config.id },
          data: {
            siteTitle: configBefore.siteTitle,
            siteDescription: configBefore.siteDescription,
          },
        });
      }

      const profile = await probe.practitionerProfile.create({
        data: { ...profileFixture, name: `${PREFIX}-profile-seq` },
      });
      const profileUpdated = await probe.practitionerProfile.update({
        where: { id: profile.id },
        data: { tagline: `${PREFIX}-profile-after` },
      });
      const profileLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_PROFILE",
          entity: "PractitionerProfile",
          entityId: profile.id,
          previousState: JSON.stringify(profile),
          newState: JSON.stringify(profileUpdated),
        },
      });
      const profileResult = await auditMod.rollbackAuditLog(profileLog.id, actor);
      assert.equal(profileResult.ok, true, JSON.stringify(profileResult));
      assert.equal(
        (
          await probe.practitionerProfile.findUniqueOrThrow({
            where: { id: profile.id },
          })
        ).tagline,
        "Before tagline",
      );

      const practice = await probe.practiceDetail.findFirst({
        orderBy: { createdAt: "asc" },
      });
      assert.ok(practice, "suite practice fixture is required");
      const originalInsurances = await probe.insurance.findMany({
        orderBy: { sortOrder: "asc" },
      });
      const originalPractice = { ...practice };
      try {
        const changedPractice = await probe.practiceDetail.update({
          where: { id: practice.id },
          data: { expertise: [`${PREFIX}-changed`] },
        });
        await probe.insurance.deleteMany();
        await probe.insurance.createMany({
          data: [{ name: `${PREFIX}-insurance`, sortOrder: 0 }],
        });
        const practiceLog = await probe.auditLog.create({
          data: {
            userId: actor.id,
            userEmail: actor.email,
            action: "UPDATE_PRACTICE",
            entity: "PracticeDetail",
            entityId: practice.id,
            previousState: JSON.stringify({
              practice: originalPractice,
              insurances: originalInsurances,
            }),
            newState: JSON.stringify({
              practice: changedPractice,
              insurances: [{ name: `${PREFIX}-insurance`, sortOrder: 0 }],
            }),
          },
        });
        const practiceResult = await auditMod.rollbackAuditLog(
          practiceLog.id,
          actor,
        );
        assert.equal(practiceResult.ok, true, JSON.stringify(practiceResult));
        const restoredPractice = await probe.practiceDetail.findUniqueOrThrow({
          where: { id: practice.id },
        });
        assert.deepEqual(restoredPractice.expertise, originalPractice.expertise);
        const restoredInsurances = await probe.insurance.findMany({
          orderBy: { sortOrder: "asc" },
        });
        assert.deepEqual(
          restoredInsurances.map((row) => row.name),
          originalInsurances.map((row) => row.name),
        );
      } finally {
        await probe.practiceDetail.update({
          where: { id: practice.id },
          data: {
            expertise: originalPractice.expertise as object,
            paymentMethods: originalPractice.paymentMethods as object,
            therapyTypes: originalPractice.therapyTypes as object,
            processSteps: originalPractice.processSteps as object,
          },
        });
        await probe.insurance.deleteMany();
        if (originalInsurances.length > 0) {
          await probe.insurance.createMany({
            data: originalInsurances.map((row) => ({
              name: row.name,
              sortOrder: row.sortOrder,
            })),
          });
        }
      }
    });

    it("R2 six-entity stale and repeated rollback are refused", async () => {
      const bookshelf = await probe.bookshelfItem.create({
        data: {
          title: `${PREFIX}-stale-book`,
          author: "Author",
          type: "Book",
          category: "Practice",
          personalNote: "Note",
          published: true,
        },
      });
      const bookshelfFirst = await probe.bookshelfItem.update({
        where: { id: bookshelf.id },
        data: { title: `${PREFIX}-stale-book-1` },
      });
      const bookshelfLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_BOOKSHELF_ITEM",
          entity: "BookshelfItem",
          entityId: bookshelf.id,
          previousState: JSON.stringify(bookshelf),
          newState: JSON.stringify(bookshelfFirst),
        },
      });
      await probe.bookshelfItem.update({
        where: { id: bookshelf.id },
        data: { title: `${PREFIX}-stale-book-2` },
      });
      const bookshelfStale = await auditMod.rollbackAuditLog(
        bookshelfLog.id,
        actor,
      );
      assert.equal(bookshelfStale.ok, false);
      assert.equal(
        (
          await probe.bookshelfItem.findUniqueOrThrow({
            where: { id: bookshelf.id },
          })
        ).title,
        `${PREFIX}-stale-book-2`,
      );

      const banner = await probe.announcementBanner.create({
        data: { text: `${PREFIX}-stale-banner`, isActive: false },
      });
      const bannerFirst = await probe.announcementBanner.update({
        where: { id: banner.id },
        data: { text: `${PREFIX}-stale-banner-1` },
      });
      const bannerLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_ANNOUNCEMENT",
          entity: "AnnouncementBanner",
          entityId: banner.id,
          previousState: JSON.stringify(banner),
          newState: JSON.stringify(bannerFirst),
        },
      });
      const bannerOk = await auditMod.rollbackAuditLog(bannerLog.id, actor);
      assert.equal(bannerOk.ok, true, JSON.stringify(bannerOk));
      const bannerAgain = await auditMod.rollbackAuditLog(bannerLog.id, actor);
      assert.equal(bannerAgain.ok, false);

      const profile = await probe.practitionerProfile.create({
        data: { ...profileFixture, name: `${PREFIX}-profile-stale` },
      });
      const profileFirst = await probe.practitionerProfile.update({
        where: { id: profile.id },
        data: { tagline: `${PREFIX}-stale-tag-1` },
      });
      const profileLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_PROFILE",
          entity: "PractitionerProfile",
          entityId: profile.id,
          previousState: JSON.stringify(profile),
          newState: JSON.stringify(profileFirst),
        },
      });
      await probe.practitionerProfile.update({
        where: { id: profile.id },
        data: { tagline: `${PREFIX}-stale-tag-2` },
      });
      const profileStale = await auditMod.rollbackAuditLog(profileLog.id, actor);
      assert.equal(profileStale.ok, false);
      assert.equal(
        (
          await probe.practitionerProfile.findUniqueOrThrow({
            where: { id: profile.id },
          })
        ).tagline,
        `${PREFIX}-stale-tag-2`,
      );

      const existingConfig = await probe.siteConfig.findFirst({
        orderBy: { createdAt: "asc" },
      });
      const config =
        existingConfig ??
        (await probe.siteConfig.create({
          data: {
            siteTitle: `${PREFIX}-stale-site`,
            siteDescription: "Before description",
          },
        }));
      const configBefore = { ...config };
      const configFirst = await probe.siteConfig.update({
        where: { id: config.id },
        data: { siteTitle: `${PREFIX}-stale-site-1` },
      });
      const configLog = await probe.auditLog.create({
        data: {
          userId: actor.id,
          userEmail: actor.email,
          action: "UPDATE_SETTINGS",
          entity: "SiteConfig",
          entityId: config.id,
          previousState: JSON.stringify(configBefore),
          newState: JSON.stringify(configFirst),
        },
      });
      await probe.siteConfig.update({
        where: { id: config.id },
        data: { siteTitle: `${PREFIX}-stale-site-2` },
      });
      const configStale = await auditMod.rollbackAuditLog(configLog.id, actor);
      assert.equal(configStale.ok, false);
      assert.equal(
        (await probe.siteConfig.findUniqueOrThrow({ where: { id: config.id } }))
          .siteTitle,
        `${PREFIX}-stale-site-2`,
      );
      await probe.siteConfig.update({
        where: { id: config.id },
        data: {
          siteTitle: configBefore.siteTitle,
          siteDescription: configBefore.siteDescription,
        },
      });
      if (!existingConfig) {
        await probe.siteConfig.delete({ where: { id: config.id } });
      }

      const practice = await probe.practiceDetail.findFirstOrThrow({
        orderBy: { createdAt: "asc" },
      });
      const originalInsurances = await probe.insurance.findMany({
        orderBy: { sortOrder: "asc" },
      });
      const originalPractice = { ...practice };
      try {
        const firstPractice = await probe.practiceDetail.update({
          where: { id: practice.id },
          data: { expertise: [`${PREFIX}-practice-1`] },
        });
        const practiceLog = await probe.auditLog.create({
          data: {
            userId: actor.id,
            userEmail: actor.email,
            action: "UPDATE_PRACTICE",
            entity: "PracticeDetail",
            entityId: practice.id,
            previousState: JSON.stringify({
              practice: originalPractice,
              insurances: originalInsurances,
            }),
            newState: JSON.stringify({
              practice: firstPractice,
              insurances: originalInsurances,
            }),
          },
        });
        await probe.practiceDetail.update({
          where: { id: practice.id },
          data: { expertise: [`${PREFIX}-practice-2`] },
        });
        const practiceStale = await auditMod.rollbackAuditLog(
          practiceLog.id,
          actor,
        );
        assert.equal(practiceStale.ok, false);
        const livePractice = await probe.practiceDetail.findUniqueOrThrow({
          where: { id: practice.id },
        });
        assert.deepEqual(livePractice.expertise, [`${PREFIX}-practice-2`]);
      } finally {
        await probe.practiceDetail.update({
          where: { id: practice.id },
          data: {
            expertise: originalPractice.expertise as object,
            paymentMethods: originalPractice.paymentMethods as object,
            therapyTypes: originalPractice.therapyTypes as object,
            processSteps: originalPractice.processSteps as object,
          },
        });
        await probe.insurance.deleteMany();
        if (originalInsurances.length > 0) {
          await probe.insurance.createMany({
            data: originalInsurances.map((row) => ({
              name: row.name,
              sortOrder: row.sortOrder,
            })),
          });
        }
      }
    });
  },
);
