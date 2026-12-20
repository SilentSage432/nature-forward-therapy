/**
 * NFT-STUDIO-009-H5.6-F — explicit V1-to-V2 draft upgrade on disposable Postgres.
 *
 * Runs only when HOMEPAGE_STUDIO_TEST_DATABASE_URL names nft_h53_integration_test.
 * The process gate rejects a missing override and any non-loopback target.
 * Profile columns changed by a test are restored. ExternalLink rows are not written.
 */

import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, beforeEach, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { projectLegacyPublicLinks } from "@/lib/legacy-link-projection";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";
import { fingerprintHomepageStudioContent } from "@/lib/homepage-studio/fingerprint";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";
import type { HomepageStudioDocument } from "@/lib/homepage-studio/schema";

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

type ServiceModule = typeof import("@/lib/homepage-studio/service");
type UpgradeModule = typeof import("@/lib/homepage-studio/upgrade-draft");

let service: ServiceModule;
let upgrade: UpgradeModule;
let probe: PrismaClient;

const actor = { id: "h56f-editor", email: "h56f@example.test" };
const LOCK_KEY = 909_004_001;

let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };

async function restoreProfile() {
  await probe.practitionerProfile.update({
    where: { id: originalProfile.id },
    data: {
      headwayUrl: originalProfile.headwayUrl,
      psychologyTodayUrl: originalProfile.psychologyTodayUrl,
    },
  });
}

async function freshV1() {
  await probe.homepageStudioState.deleteMany();
  const ensured = await service.ensureHomepageStudioWorkspace(actor);
  assert.equal(ensured.ok, true, ensured.ok ? "" : ensured.message);
  if (!ensured.ok || !("document" in ensured.data)) {
    throw new Error("ensure did not return a version 1 draft");
  }
  const document = ensured.data.document;
  return {
    document,
    draftRevision: ensured.data.draftRevision,
    fingerprint: fingerprintHomepageStudioContent(document.content),
  };
}

async function profileNow() {
  return probe.practitionerProfile.findFirstOrThrow({
    orderBy: { createdAt: "asc" },
    select: { id: true, headwayUrl: true, psychologyTodayUrl: true },
  });
}

async function upgradeCurrent(
  draft: { draftRevision: number; fingerprint: string },
  urls: { headwayUrl: string; psychologyTodayUrl: string },
) {
  return upgrade.upgradeHomepageStudioDraftToV2({
    actor,
    expectedDraftRevision: draft.draftRevision,
    expectedDraftFingerprint: draft.fingerprint,
    expectedHeadwayUrl: urls.headwayUrl,
    expectedPsychologyTodayUrl: urls.psychologyTodayUrl,
  });
}

async function storedJson(): Promise<{ revision: number; document: Record<string, unknown> }> {
  const row = await probe.homepageStudioState.findUniqueOrThrow({
    where: { key: HOMEPAGE_STUDIO_STATE_KEY },
  });
  return {
    revision: row.draftRevision,
    document: row.draftJson as Record<string, unknown>,
  };
}

describe(
  "H5.6-F explicit draft upgrade (disposable local PostgreSQL)",
  { skip: !enabled, concurrency: 1 },
  () => {
    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      service = await import("@/lib/homepage-studio/service");
      upgrade = await import("@/lib/homepage-studio/upgrade-draft");
      originalProfile = await profileNow();
    });

    beforeEach(async () => {
      await restoreProfile();
      await probe.homepageStudioState.deleteMany();
    });

    after(async () => {
      await restoreProfile();
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56f_upgrade_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h56f_upgrade_audit_fail()`);
      await probe.homepageStudioState.deleteMany();
      await probe.$disconnect();
    });

    it("upgrades once, preserves content and design, and projects the locked profile links", async () => {
      const draft = await freshV1();
      const urls = await profileNow();
      const linksBefore = await probe.externalLink.count();
      const placementsBefore = await probe.externalLinkPlacement.count();
      const auditsBefore = await probe.auditLog.count({
        where: { action: "UPGRADE_HOMEPAGE_STUDIO_DRAFT" },
      });

      const result = await upgradeCurrent(draft, urls);
      assert.equal(result.ok, true, result.ok ? "" : result.message);
      if (!result.ok) return;

      assert.equal(result.data.document.schemaVersion, 2);
      assert.deepEqual(result.data.document.content, draft.document.content);
      assert.deepEqual(result.data.document.design, draft.document.design);
      assert.equal(result.data.draftRevision, draft.draftRevision + 1);

      const projected = projectLegacyPublicLinks(urls);
      assert.equal(projected.ok, true);
      if (!projected.ok) return;
      assert.deepEqual(result.data.document.links.destinations, projected.destinations);
      assert.deepEqual(result.data.document.links.placements, projected.placements);
      assert.equal(result.data.headway, projected.headway);

      const stored = await storedJson();
      assert.equal(stored.revision, draft.draftRevision + 1);
      assert.equal(stored.document.schemaVersion, 2);
      const row = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      assert.equal(row.publishedRevision, 0);
      assert.equal(row.baselineContentFingerprint.length, 64);

      const afterUrls = await profileNow();
      assert.equal(afterUrls.headwayUrl, urls.headwayUrl);
      assert.equal(afterUrls.psychologyTodayUrl, urls.psychologyTodayUrl);
      assert.equal(await probe.externalLink.count(), linksBefore);
      assert.equal(await probe.externalLinkPlacement.count(), placementsBefore);
      assert.equal(
        await probe.auditLog.count({ where: { action: "UPGRADE_HOMEPAGE_STUDIO_DRAFT" } }),
        auditsBefore + 1,
      );

      const again = await upgradeCurrent(
        { draftRevision: result.data.draftRevision, fingerprint: result.data.draftFingerprint },
        urls,
      );
      assert.equal(again.ok, false);
      if (!again.ok) assert.equal(again.code, "ALREADY_UPGRADED");
      assert.equal((await storedJson()).revision, result.data.draftRevision);
    });

    it("omits a blank or invalid Headway URL and refuses an invalid Psychology Today URL", async () => {
      const urls = await profileNow();
      await probe.practitionerProfile.update({
        where: { id: urls.id },
        data: { headwayUrl: "" },
      });
      const blank = await freshV1();
      const blankUrls = await profileNow();
      const blankResult = await upgradeCurrent(blank, blankUrls);
      assert.equal(blankResult.ok, true, blankResult.ok ? "" : blankResult.message);
      if (blankResult.ok) {
        assert.equal(blankResult.data.headway, "absent");
        assert.equal(
          blankResult.data.document.links.destinations.some((item) => item.id === "legacy-headway"),
          false,
        );
        assert.equal(blankResult.data.document.content.profile.name, blank.document.content.profile.name);
      }

      await restoreProfile();
      const invalidHeadway = await freshV1();
      await probe.practitionerProfile.update({
        where: { id: urls.id },
        data: { headwayUrl: "not a url" },
      });
      const invalidHeadwayResult = await upgradeCurrent(invalidHeadway, {
        headwayUrl: "not a url",
        psychologyTodayUrl: urls.psychologyTodayUrl,
      });
      assert.equal(invalidHeadwayResult.ok, true, invalidHeadwayResult.ok ? "" : invalidHeadwayResult.message);
      if (invalidHeadwayResult.ok) {
        assert.equal(invalidHeadwayResult.data.headway, "invalid");
        assert.equal(
          invalidHeadwayResult.data.document.links.destinations.some((item) => item.id === "legacy-headway"),
          false,
        );
      }

      await restoreProfile();
      const validDraft = await freshV1();
      await probe.practitionerProfile.update({
        where: { id: urls.id },
        data: { psychologyTodayUrl: "not a url" },
      });
      const refused = await upgradeCurrent(validDraft, {
        headwayUrl: urls.headwayUrl,
        psychologyTodayUrl: "not a url",
      });
      assert.equal(refused.ok, false);
      if (!refused.ok) assert.equal(refused.code, "PSYCHOLOGY_TODAY_INVALID");
      const stored = await storedJson();
      assert.equal(stored.document.schemaVersion, 1);
      assert.equal(stored.revision, validDraft.draftRevision);
      assert.equal((await profileNow()).psychologyTodayUrl, "not a url");
    });

    it("refuses a stale revision and a stale fingerprint without writing version 2", async () => {
      const draft = await freshV1();
      const urls = await profileNow();
      const saved = await service.saveHomepageStudioDraft({
        actor,
        document: draft.document,
        expectedDraftRevision: draft.draftRevision,
      });
      assert.equal(saved.ok, true);
      const staleRevision = await upgradeCurrent(draft, urls);
      assert.equal(staleRevision.ok, false);
      if (!staleRevision.ok) assert.equal(staleRevision.code, "CONFLICT");
      assert.equal((await storedJson()).document.schemaVersion, 1);

      const current = await freshV1();
      const row = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const edited = structuredClone(row.draftJson) as HomepageStudioDocument;
      edited.content.profile.tagline = `${edited.content.profile.tagline} edited`;
      await probe.homepageStudioState.update({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        data: { draftJson: edited },
      });
      const staleFingerprint = await upgradeCurrent(current, urls);
      assert.equal(staleFingerprint.ok, false);
      if (!staleFingerprint.ok) assert.equal(staleFingerprint.code, "STALE_FINGERPRINT");
      assert.equal((await storedJson()).document.schemaVersion, 1);
      assert.equal((await storedJson()).revision, current.draftRevision);
    });

    it("lets one of two concurrent upgrades win and leaves a single version 2 draft", async () => {
      const draft = await freshV1();
      const urls = await profileNow();
      const [first, second] = await Promise.all([
        upgradeCurrent(draft, urls),
        upgradeCurrent(draft, urls),
      ]);
      const wins = [first, second].filter((item) => item.ok);
      assert.equal(wins.length, 1);
      const stored = await storedJson();
      assert.equal(stored.document.schemaVersion, 2);
      assert.equal(stored.revision, draft.draftRevision + 1);
    });

    it("does not let a version 1 save and an upgrade both commit", async () => {
      const draft = await freshV1();
      const urls = await profileNow();
      const edited = structuredClone(draft.document);
      edited.content.profile.tagline = `${edited.content.profile.tagline} saved`;
      const [saved, upgraded] = await Promise.all([
        service.saveHomepageStudioDraft({
          actor,
          document: edited,
          expectedDraftRevision: draft.draftRevision,
        }),
        upgradeCurrent(draft, urls),
      ]);
      const stored = await storedJson();
      assert.equal(stored.revision, draft.draftRevision + 1);
      if (upgraded.ok) {
        assert.equal(saved.ok, false);
        assert.equal(stored.document.schemaVersion, 2);
      } else {
        assert.equal(saved.ok, true);
        assert.equal(stored.document.schemaVersion, 1);
        assert.equal(upgraded.code, "CONFLICT");
      }
    });

    it("refuses the upgrade when a canonical URL changes while the upgrade waits", async () => {
      const draft = await freshV1();
      const urls = await profileNow();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let ready!: () => void;
      const readyP = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const held = probe.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
          await tx.practitionerProfile.update({
            where: { id: urls.id },
            data: { headwayUrl: "https://booking.example/changed-during-upgrade" },
          });
          ready();
          await gate;
        },
        { timeout: 20_000 },
      );
      await readyP;
      let finished = false;
      const pending = upgradeCurrent(draft, urls).then((result) => {
        finished = true;
        return result;
      });
      const started = Date.now();
      let waiting = false;
      while (Date.now() - started < 5_000) {
        const rows = await probe.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database()
            AND wait_event_type = 'Lock'
            AND wait_event = 'advisory'
        `;
        if ((rows[0]?.n ?? 0) >= 1) {
          waiting = true;
          break;
        }
        await sleep(50);
      }
      assert.equal(waiting, true);
      await sleep(100);
      assert.equal(finished, false);
      release();
      await held;
      const result = await pending;
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "STALE_CANONICAL_SOURCE");
      const stored = await storedJson();
      assert.equal(stored.document.schemaVersion, 1);
      assert.equal(stored.revision, draft.draftRevision);
      assert.equal((await profileNow()).headwayUrl, "https://booking.example/changed-during-upgrade");
    });

    it("rolls back the draft when the upgrade audit insert fails", async () => {
      const draft = await freshV1();
      const urls = await profileNow();
      const auditsBefore = await probe.auditLog.count({
        where: { action: "UPGRADE_HOMEPAGE_STUDIO_DRAFT" },
      });
      await probe.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION h56f_upgrade_audit_fail() RETURNS trigger AS $f$
        BEGIN
          IF NEW."action" = 'UPGRADE_HOMEPAGE_STUDIO_DRAFT' THEN
            RAISE EXCEPTION 'h56f forced audit insert failure';
          END IF;
          RETURN NEW;
        END
        $f$ LANGUAGE plpgsql
      `);
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56f_upgrade_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`
        CREATE TRIGGER h56f_upgrade_audit_fail
        BEFORE INSERT ON "AuditLog"
        FOR EACH ROW EXECUTE FUNCTION h56f_upgrade_audit_fail()
      `);
      try {
        const result = await upgradeCurrent(draft, urls);
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.code, "ERROR");
        const stored = await storedJson();
        assert.equal(stored.document.schemaVersion, 1);
        assert.equal(stored.revision, draft.draftRevision);
        assert.equal(
          await probe.auditLog.count({ where: { action: "UPGRADE_HOMEPAGE_STUDIO_DRAFT" } }),
          auditsBefore,
        );
      } finally {
        await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56f_upgrade_audit_fail ON "AuditLog"`);
        await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h56f_upgrade_audit_fail()`);
      }
    });

    it("does not upgrade on load or save, and version 1 mutations cannot overwrite version 2", async () => {
      const draft = await freshV1();
      const loaded = await service.loadHomepageStudioWorkspace(actor);
      assert.equal(loaded.ok, true);
      const saved = await service.saveHomepageStudioDraft({
        actor,
        document: draft.document,
        expectedDraftRevision: draft.draftRevision,
      });
      assert.equal(saved.ok, true);
      assert.equal((await storedJson()).document.schemaVersion, 1);

      const urls = await profileNow();
      const upgraded = await upgradeCurrent(
        {
          draftRevision: draft.draftRevision + 1,
          fingerprint: draft.fingerprint,
        },
        urls,
      );
      assert.equal(upgraded.ok, true, upgraded.ok ? "" : upgraded.message);

      const afterLoad = await service.loadHomepageStudioWorkspace(actor);
      assert.equal(afterLoad.ok, false);
      if (!afterLoad.ok) assert.equal(afterLoad.code, "DRAFT_UPGRADED");

      const overwrite = await service.saveHomepageStudioDraft({
        actor,
        document: draft.document,
        expectedDraftRevision: draft.draftRevision + 2,
      });
      assert.equal(overwrite.ok, false);
      if (!overwrite.ok) assert.equal(overwrite.code, "DRAFT_UPGRADED");

      const reset = await service.resetHomepageStudioDraftFromLive({
        actor,
        expectedDraftRevision: draft.draftRevision + 2,
        confirmExplicitIntent: true,
      });
      assert.equal(reset.ok, false);
      if (!reset.ok) assert.equal(reset.code, "DRAFT_UPGRADED");

      const stored = await storedJson();
      assert.equal(stored.document.schemaVersion, 2);
      assert.equal(stored.revision, draft.draftRevision + 2);
    });
  },
);
