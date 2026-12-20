/**
 * NFT-STUDIO-009-H5.6-L — persisted Hero and Contact button edits.
 *
 * Disposable database only: nft_h53_integration_test on 127.0.0.1:5432.
 */

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { fingerprintHomepageStudioContent } from "@/lib/homepage-studio/fingerprint";
import { applyPlacementEdit } from "@/lib/homepage-studio/placement-edits";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";
import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";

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

const actor = { id: "h56l-editor", email: "h56l@example.test" };

let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };

async function profileNow() {
  return probe.practitionerProfile.findFirstOrThrow({
    orderBy: { createdAt: "asc" },
    select: { id: true, headwayUrl: true, psychologyTodayUrl: true },
  });
}

async function upgraded() {
  await probe.homepageStudioState.deleteMany();
  const ensured = await service.ensureHomepageStudioWorkspace(actor);
  assert.equal(ensured.ok, true, ensured.ok ? "" : ensured.message);
  if (!ensured.ok || !("document" in ensured.data)) throw new Error("ensure");
  const urls = await profileNow();
  const result = await upgrade.upgradeHomepageStudioDraftToV2({
    actor,
    expectedDraftRevision: ensured.data.draftRevision,
    expectedDraftFingerprint: fingerprintHomepageStudioContent(ensured.data.document.content),
    expectedHeadwayUrl: urls.headwayUrl,
    expectedPsychologyTodayUrl: urls.psychologyTodayUrl,
  });
  assert.equal(result.ok, true, result.ok ? "" : result.code);
  if (!result.ok) throw new Error("upgrade");
  return result.data;
}

function edited(document: HomepageStudioDocumentV2): HomepageStudioDocumentV2 {
  const hero = document.links.placements.find((item) => item.surface === "hero");
  assert.ok(hero, "a hero button is required");
  if (!hero) throw new Error("hero");
  let next = applyPlacementEdit(document, {
    kind: "label",
    placementId: hero.id,
    label: "Private hero label",
  });
  assert.ok(next);
  if (!next) throw new Error("label");
  const second = next.links.placements.find(
    (item) => item.surface === "hero" && item.id !== hero.id,
  );
  if (second) {
    const hidden = applyPlacementEdit(next, {
      kind: "visible",
      placementId: second.id,
      visible: false,
    });
    assert.ok(hidden);
    if (hidden) next = hidden;
  }
  const emphasis = applyPlacementEdit(next, {
    kind: "emphasis",
    placementId: hero.id,
    emphasis: hero.emphasis === "primary" ? "secondary" : "primary",
  });
  assert.ok(emphasis);
  if (!emphasis) throw new Error("emphasis");
  const moved = applyPlacementEdit(emphasis, {
    kind: "move",
    placementId: hero.id,
    direction: "down",
  });
  return moved ?? emphasis;
}

describe(
  "H5.6-L button edits on the disposable database",
  { skip: !enabled, concurrency: 1 },
  () => {
    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      service = await import("@/lib/homepage-studio/service");
      upgrade = await import("@/lib/homepage-studio/upgrade-draft");
      originalProfile = await profileNow();
    });

    beforeEach(async () => {
      await probe.practitionerProfile.update({
        where: { id: originalProfile.id },
        data: {
          headwayUrl: originalProfile.headwayUrl,
          psychologyTodayUrl: originalProfile.psychologyTodayUrl,
        },
      });
      await probe.homepageStudioState.deleteMany();
    });

    after(async () => {
      await probe.practitionerProfile.update({
        where: { id: originalProfile.id },
        data: {
          headwayUrl: originalProfile.headwayUrl,
          psychologyTodayUrl: originalProfile.psychologyTodayUrl,
        },
      });
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56l_placement_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h56l_placement_audit_fail()`);
      await probe.homepageStudioState.deleteMany();
      await probe.$disconnect();
    });

    it("saves button edits and leaves destinations, articles, and public tables alone", async () => {
      const draft = await upgraded();
      const linksBefore = await probe.externalLink.count();
      const placementRowsBefore = await probe.externalLinkPlacement.count();
      const profileBefore = await profileNow();
      const articleBefore = draft.document.links.placements.filter((item) => item.surface === "article");
      const next = edited(draft.document);
      const saved = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: next,
        expectedDraftRevision: draft.draftRevision,
        expectedDraftFingerprint: draft.draftFingerprint,
      });
      assert.equal(saved.ok, true, saved.ok ? "" : saved.code);
      if (!saved.ok) return;
      const reloaded = await service.loadVersionedHomepageStudioDraft(actor);
      assert.equal(reloaded.ok, true, reloaded.ok ? "" : reloaded.message);
      if (!reloaded.ok) return;
      assert.equal(reloaded.data.schemaVersion, 2);
      if (reloaded.data.schemaVersion !== 2) return;
      const hero = reloaded.data.document.links.placements.find((item) => item.label === "Private hero label");
      assert.ok(hero);
      assert.equal(hero?.surface, "hero");
      assert.deepEqual(
        reloaded.data.document.links.destinations,
        draft.document.links.destinations,
      );
      assert.deepEqual(
        reloaded.data.document.links.placements.filter((item) => item.surface === "article"),
        articleBefore,
      );
      assert.equal(reloaded.data.document.links.placements.length, draft.document.links.placements.length);
      assert.equal(await probe.externalLink.count(), linksBefore);
      assert.equal(await probe.externalLinkPlacement.count(), placementRowsBefore);
      assert.deepEqual(await profileNow(), profileBefore);
    });

    it("rejects a stale revision and a stale fingerprint without writing", async () => {
      const draft = await upgraded();
      const next = edited(draft.document);
      const staleRevision = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: next,
        expectedDraftRevision: draft.draftRevision + 50,
        expectedDraftFingerprint: draft.draftFingerprint,
      });
      assert.equal(staleRevision.ok, false);
      if (!staleRevision.ok) assert.equal(staleRevision.code, "CONFLICT");
      const staleFingerprint = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: next,
        expectedDraftRevision: draft.draftRevision,
        expectedDraftFingerprint: "not-the-stored-fingerprint",
      });
      assert.equal(staleFingerprint.ok, false);
      if (!staleFingerprint.ok) assert.equal(staleFingerprint.code, "STALE_FINGERPRINT");
      const stored = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      assert.equal(stored.draftRevision, draft.draftRevision);
      assert.equal(
        (stored.draftJson as { links?: { placements?: Array<{ label?: string }> } }).links
          ?.placements?.some((item) => item.label === "Private hero label"),
        false,
      );
    });

    it("rolls back a button edit when the audit insert fails", async () => {
      const draft = await upgraded();
      const auditsBefore = await probe.auditLog.count({
        where: { action: "SAVE_HOMEPAGE_STUDIO_DRAFT_V2" },
      });
      await probe.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION h56l_placement_audit_fail() RETURNS trigger AS $f$
        BEGIN
          IF NEW."action" = 'SAVE_HOMEPAGE_STUDIO_DRAFT_V2' THEN
            RAISE EXCEPTION 'h56l forced audit insert failure';
          END IF;
          RETURN NEW;
        END
        $f$ LANGUAGE plpgsql
      `);
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56l_placement_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`
        CREATE TRIGGER h56l_placement_audit_fail
        BEFORE INSERT ON "AuditLog"
        FOR EACH ROW EXECUTE FUNCTION h56l_placement_audit_fail()
      `);
      try {
        const result = await service.saveVersionedHomepageStudioDraft({
          actor,
          document: edited(draft.document),
          expectedDraftRevision: draft.draftRevision,
          expectedDraftFingerprint: draft.draftFingerprint,
        });
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.code, "ERROR");
        const stored = await probe.homepageStudioState.findUniqueOrThrow({
          where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        });
        assert.equal(stored.draftRevision, draft.draftRevision);
        assert.equal(
          await probe.auditLog.count({ where: { action: "SAVE_HOMEPAGE_STUDIO_DRAFT_V2" } }),
          auditsBefore,
        );
      } finally {
        await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56l_placement_audit_fail ON "AuditLog"`);
        await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h56l_placement_audit_fail()`);
      }
    });
  },
);
