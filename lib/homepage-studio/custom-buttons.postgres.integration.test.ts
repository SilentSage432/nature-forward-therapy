/**
 * NFT-STUDIO-009-H5.6-K — review and upgrade of custom buttons on disposable Postgres.
 *
 * Runs only when HOMEPAGE_STUDIO_TEST_DATABASE_URL names nft_h53_integration_test.
 */

import assert from "node:assert/strict";
import { before, beforeEach, after, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { fingerprintHomepageStudioContent } from "@/lib/homepage-studio/fingerprint";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";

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
const actor = { id: "h56k-editor", email: "h56k@example.test" };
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

describe(
  "H5.6-K custom button review (disposable local PostgreSQL)",
  { skip: !enabled, concurrency: 1 },
  () => {
    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      service = await import("@/lib/homepage-studio/service");
      upgrade = await import("@/lib/homepage-studio/upgrade-draft");
      originalProfile = await probe.practitionerProfile.findFirstOrThrow({
        orderBy: { createdAt: "asc" },
        select: { id: true, headwayUrl: true, psychologyTodayUrl: true },
      });
    });

    beforeEach(async () => {
      await restoreProfile();
      await probe.homepageStudioState.deleteMany();
    });

    after(async () => {
      await restoreProfile();
      await probe.homepageStudioState.deleteMany();
      await probe.$disconnect();
    });

    it("reviews the exact profile strings and upgrades only those strings", async () => {
      const headwayUrl = "https://headway.example.test/nicole";
      const psychologyTodayUrl = "https://psychologytoday.example.test/nicole";
      await probe.practitionerProfile.update({
        where: { id: originalProfile.id },
        data: { headwayUrl, psychologyTodayUrl },
      });
      const ensured = await service.ensureHomepageStudioWorkspace(actor);
      assert.equal(ensured.ok, true);
      const beforeLinks = await probe.externalLink.count();
      const beforePlacements = await probe.externalLinkPlacement.count();

      const reviewed = await upgrade.reviewHomepageStudioDraftUpgrade(actor);
      assert.equal(reviewed.ok, true);
      if (!reviewed.ok || reviewed.status !== "ready") return;
      assert.equal(reviewed.headwayUrl, headwayUrl);
      assert.equal(reviewed.psychologyTodayUrl, psychologyTodayUrl);
      assert.equal(reviewed.headway, "projected");

      const cancelled = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      assert.equal((cancelled.draftJson as { schemaVersion?: unknown }).schemaVersion, 1);

      const upgraded = await upgrade.upgradeHomepageStudioDraftToV2({
        actor,
        expectedDraftRevision: reviewed.draftRevision,
        expectedDraftFingerprint: reviewed.draftFingerprint,
        expectedHeadwayUrl: reviewed.headwayUrl,
        expectedPsychologyTodayUrl: reviewed.psychologyTodayUrl,
      });
      assert.equal(upgraded.ok, true, upgraded.ok ? "" : upgraded.message);
      if (!upgraded.ok) return;
      assert.equal(upgraded.data.document.schemaVersion, 2);
      assert.equal(upgraded.data.document.content.profile.name.length > 0, true);
      const profile = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: originalProfile.id },
        select: { headwayUrl: true, psychologyTodayUrl: true },
      });
      assert.equal(profile.headwayUrl, headwayUrl);
      assert.equal(profile.psychologyTodayUrl, psychologyTodayUrl);
      assert.equal(await probe.externalLink.count(), beforeLinks);
      assert.equal(await probe.externalLinkPlacement.count(), beforePlacements);
      const reloaded = await service.loadVersionedHomepageStudioDraft(actor);
      assert.equal(reloaded.ok, true);
      if (reloaded.ok && reloaded.data.document.schemaVersion === 2) {
        assert.equal(
          reloaded.data.document.links.destinations.some((item) => item.url === psychologyTodayUrl),
          true,
        );
      }
    });

    it("explains a blank Headway address and blocks a missing Psychology Today address", async () => {
      await probe.practitionerProfile.update({
        where: { id: originalProfile.id },
        data: { headwayUrl: "", psychologyTodayUrl: "https://psychologytoday.example.test/nicole" },
      });
      await service.ensureHomepageStudioWorkspace(actor);
      const blank = await upgrade.reviewHomepageStudioDraftUpgrade(actor);
      assert.equal(blank.ok, true);
      if (blank.ok && blank.status === "ready") {
        assert.equal(blank.headwayUrl, "");
        assert.equal(blank.headway, "absent");
      }

      await probe.practitionerProfile.update({
        where: { id: originalProfile.id },
        data: { psychologyTodayUrl: "not a url" },
      });
      const invalid = await upgrade.reviewHomepageStudioDraftUpgrade(actor);
      assert.equal(invalid.ok, false);
      if (!invalid.ok) {
        assert.equal(invalid.code, "PSYCHOLOGY_TODAY_INVALID");
        assert.equal(invalid.psychologyTodayUrl, "not a url");
      }
      const stored = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      assert.equal((stored.draftJson as { schemaVersion?: unknown }).schemaVersion, 1);
    });

    it("refuses the upgrade when a reviewed address changes", async () => {
      const headwayUrl = "https://headway.example.test/nicole";
      const psychologyTodayUrl = "https://psychologytoday.example.test/nicole";
      await probe.practitionerProfile.update({
        where: { id: originalProfile.id },
        data: { headwayUrl, psychologyTodayUrl },
      });
      const ensured = await service.ensureHomepageStudioWorkspace(actor);
      assert.equal(ensured.ok, true);
      if (!ensured.ok || !("document" in ensured.data)) return;
      const reviewed = await upgrade.reviewHomepageStudioDraftUpgrade(actor);
      assert.equal(reviewed.ok, true);
      if (!reviewed.ok || reviewed.status !== "ready") return;
      await probe.practitionerProfile.update({
        where: { id: originalProfile.id },
        data: { psychologyTodayUrl: "https://psychologytoday.example.test/changed" },
      });
      const stale = await upgrade.upgradeHomepageStudioDraftToV2({
        actor,
        expectedDraftRevision: reviewed.draftRevision,
        expectedDraftFingerprint: reviewed.draftFingerprint,
        expectedHeadwayUrl: reviewed.headwayUrl,
        expectedPsychologyTodayUrl: reviewed.psychologyTodayUrl,
      });
      assert.equal(stale.ok, false);
      if (!stale.ok) assert.equal(stale.code, "STALE_CANONICAL_SOURCE");
      const stored = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      assert.equal((stored.draftJson as { schemaVersion?: unknown }).schemaVersion, 1);
      assert.equal(
        fingerprintHomepageStudioContent(ensured.data.document.content),
        reviewed.draftFingerprint,
      );
    });
  },
);
