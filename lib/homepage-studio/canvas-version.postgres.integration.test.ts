/**
 * NFT-STUDIO-009-H5.6-J — canvas load and save of a version 2 draft.
 *
 * Disposable database only: nft_h53_integration_test on 127.0.0.1:5432.
 */

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { loadHomepageStudioCanvasInitial } from "@/lib/homepage-studio/canvas-load";
import { fingerprintVersionedHomepageStudioDocument } from "@/lib/homepage-studio/document-version";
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

const actor = { id: "h56j-editor", email: "h56j@example.test" };

let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };

async function profileNow() {
  return probe.practitionerProfile.findFirstOrThrow({
    orderBy: { createdAt: "asc" },
    select: { id: true, headwayUrl: true, psychologyTodayUrl: true },
  });
}

async function restoreProfile() {
  await probe.practitionerProfile.update({
    where: { id: originalProfile.id },
    data: {
      headwayUrl: originalProfile.headwayUrl,
      psychologyTodayUrl: originalProfile.psychologyTodayUrl,
    },
  });
}

async function upgraded() {
  await probe.homepageStudioState.deleteMany();
  const ensured = await service.ensureHomepageStudioWorkspace(actor);
  assert.equal(ensured.ok, true, ensured.ok ? "" : ensured.message);
  if (!ensured.ok || !("document" in ensured.data)) {
    throw new Error("ensure did not return a version 1 draft");
  }
  const urls = await profileNow();
  const result = await upgrade.upgradeHomepageStudioDraftToV2({
    actor,
    expectedDraftRevision: ensured.data.draftRevision,
    expectedDraftFingerprint: fingerprintHomepageStudioContent(ensured.data.document.content),
    expectedHeadwayUrl: urls.headwayUrl,
    expectedPsychologyTodayUrl: urls.psychologyTodayUrl,
  });
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  if (!result.ok) throw new Error("upgrade failed");
  return result.data;
}

describe(
  "H5.6-J version-aware canvas load (disposable local PostgreSQL)",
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
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56j_canvas_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h56j_canvas_audit_fail()`);
      await probe.homepageStudioState.deleteMany();
      await probe.$disconnect();
    });

    it("opens a stored version 2 draft as itself", async () => {
      const draft = await upgraded();
      const linksBefore = await probe.externalLink.count();
      const profileBefore = await profileNow();
      const load = await loadHomepageStudioCanvasInitial(actor);
      assert.equal(load.storage.kind, "persisted");
      assert.equal(load.persisted?.document.schemaVersion, 2);
      assert.equal(load.persisted?.draftFingerprint, draft.draftFingerprint);
      if (load.persisted?.document.schemaVersion === 2) {
        assert.deepEqual(load.persisted.document.links, draft.document.links);
        assert.equal(
          load.persisted.document.content.profile.name,
          draft.document.content.profile.name,
        );
      }
      assert.equal(await probe.externalLink.count(), linksBefore);
      assert.deepEqual(await profileNow(), profileBefore);
    });

    it("saves a content edit and reloads the same links", async () => {
      const draft = await upgraded();
      const edited = structuredClone(draft.document);
      edited.content.profile.name = "Canvas Saved Name";
      const saved = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: edited,
        expectedDraftRevision: draft.draftRevision,
        expectedDraftFingerprint: draft.draftFingerprint,
      });
      assert.equal(saved.ok, true, saved.ok ? "" : saved.message);
      const reloaded = await loadHomepageStudioCanvasInitial(actor);
      assert.equal(reloaded.persisted?.document.content.profile.name, "Canvas Saved Name");
      assert.equal(reloaded.persisted?.document.schemaVersion, 2);
      if (reloaded.persisted?.document.schemaVersion === 2 && saved.ok) {
        assert.deepEqual(reloaded.persisted.document.links, saved.data.document.links);
        assert.equal(
          reloaded.persisted.draftFingerprint,
          fingerprintVersionedHomepageStudioDocument(reloaded.persisted.document),
        );
      }
    });

    it("rejects a stale revision and a version 1 save without changing links", async () => {
      const draft = await upgraded();
      const stale = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: draft.document,
        expectedDraftRevision: draft.draftRevision - 1,
        expectedDraftFingerprint: draft.draftFingerprint,
      });
      assert.equal(stale.ok, false);
      if (!stale.ok) assert.equal(stale.code, "CONFLICT");

      const mismatch = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: draft.document,
        expectedDraftRevision: draft.draftRevision,
        expectedDraftFingerprint: "not-the-stored-hash",
      });
      assert.equal(mismatch.ok, false);
      if (!mismatch.ok) assert.equal(mismatch.code, "STALE_FINGERPRINT");

      const version1 = structuredClone(draft.document);
      const asVersion1 = {
        schemaVersion: 1 as const,
        content: version1.content,
        design: version1.design,
      };
      const cross = await service.saveHomepageStudioDraft({
        actor,
        document: asVersion1,
        expectedDraftRevision: draft.draftRevision,
      });
      assert.equal(cross.ok, false);
      if (!cross.ok) assert.equal(cross.code, "DRAFT_UPGRADED");

      const row = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      assert.equal(row.draftRevision, draft.draftRevision);
      assert.equal((row.draftJson as { schemaVersion: number }).schemaVersion, 2);
    });

    it("rolls back a version 2 save when the audit insert fails", async () => {
      const draft = await upgraded();
      await probe.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION h56j_canvas_audit_fail() RETURNS trigger AS $f$
        BEGIN
          IF NEW."action" = 'SAVE_HOMEPAGE_STUDIO_DRAFT_V2' THEN
            RAISE EXCEPTION 'h56j forced audit insert failure';
          END IF;
          RETURN NEW;
        END
        $f$ LANGUAGE plpgsql
      `);
      await probe.$executeRawUnsafe(`
        CREATE TRIGGER h56j_canvas_audit_fail
        BEFORE INSERT ON "AuditLog"
        FOR EACH ROW EXECUTE FUNCTION h56j_canvas_audit_fail()
      `);
      try {
        const edited = structuredClone(draft.document);
        edited.content.profile.name = "Should roll back";
        const result = await service.saveVersionedHomepageStudioDraft({
          actor,
          document: edited,
          expectedDraftRevision: draft.draftRevision,
          expectedDraftFingerprint: draft.draftFingerprint,
        });
        assert.equal(result.ok, false);
        const row = await probe.homepageStudioState.findUniqueOrThrow({
          where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        });
        assert.equal(row.draftRevision, draft.draftRevision);
        assert.equal(
          (row.draftJson as { content: { profile: { name: string } } }).content.profile.name,
          draft.document.content.profile.name,
        );
      } finally {
        await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56j_canvas_audit_fail ON "AuditLog"`);
        await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h56j_canvas_audit_fail()`);
      }
    });

    it("refuses reset and does not open a corrupt or unsupported draft as the live page", async () => {
      const draft = await upgraded();
      const reset = await service.resetHomepageStudioDraftFromLive({
        actor,
        expectedDraftRevision: draft.draftRevision,
        confirmExplicitIntent: true,
      });
      assert.equal(reset.ok, false);
      if (!reset.ok) assert.equal(reset.code, "DRAFT_UPGRADED");

      await probe.homepageStudioState.update({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        data: { draftJson: { schemaVersion: 9, content: {} } },
      });
      const unsupported = await loadHomepageStudioCanvasInitial(actor);
      assert.equal(unsupported.storage.kind, "unsupported-version");
      assert.equal(unsupported.persisted, null);
      assert.equal(createWouldEditLive(unsupported), false);

      await probe.homepageStudioState.update({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        data: {
          draftJson: {
            schemaVersion: 2,
            content: draft.document.content,
            design: draft.document.design,
            links: { destinations: [], placements: [], extra: true },
          },
        },
      });
      const corrupt = await loadHomepageStudioCanvasInitial(actor);
      assert.equal(corrupt.storage.kind, "invalid-draft");
      assert.equal(corrupt.persisted, null);
      assert.equal(createWouldEditLive(corrupt), false);
    });

    it("reports no stored draft without calling it a database failure", async () => {
      const load = await loadHomepageStudioCanvasInitial(actor);
      assert.equal(load.storage.kind, "not-initialized");
    });
  },
);

function createWouldEditLive(load: Awaited<ReturnType<typeof loadHomepageStudioCanvasInitial>>) {
  return (
    load.storage.kind === "not-initialized" || load.storage.kind === "unavailable"
  );
}
