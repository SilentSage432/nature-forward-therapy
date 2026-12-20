/**
 * NFT-STUDIO-009-H5.6-G — version-aware draft load and save on disposable Postgres.
 *
 * Runs only when HOMEPAGE_STUDIO_TEST_DATABASE_URL names nft_h53_integration_test.
 * Version 2 reset is asserted as a refusal: link authority is not settled.
 */

import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, beforeEach, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { projectLegacyPublicLinks } from "@/lib/legacy-link-projection";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import { fingerprintHomepageStudioContent } from "@/lib/homepage-studio/fingerprint";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";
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

const actor = { id: "h56g-editor", email: "h56g@example.test" };
const LOCK_KEY = 909_004_001;
const SAVE_V2_AUDIT = "SAVE_HOMEPAGE_STUDIO_DRAFT_V2";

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

async function profileNow() {
  return probe.practitionerProfile.findFirstOrThrow({
    orderBy: { createdAt: "asc" },
    select: { id: true, headwayUrl: true, psychologyTodayUrl: true },
  });
}

async function storedRow() {
  const row = await probe.homepageStudioState.findUniqueOrThrow({
    where: { key: HOMEPAGE_STUDIO_STATE_KEY },
  });
  return {
    revision: row.draftRevision,
    publishedRevision: row.publishedRevision,
    baselineCanonicalEpoch: row.baselineCanonicalEpoch,
    baselineContentFingerprint: row.baselineContentFingerprint,
    document: row.draftJson as Record<string, unknown>,
  };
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

async function upgradedDraft() {
  const draft = await freshV1();
  const urls = await profileNow();
  const result = await upgrade.upgradeHomepageStudioDraftToV2({
    actor,
    expectedDraftRevision: draft.draftRevision,
    expectedDraftFingerprint: draft.fingerprint,
    expectedHeadwayUrl: urls.headwayUrl,
    expectedPsychologyTodayUrl: urls.psychologyTodayUrl,
  });
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  if (!result.ok) throw new Error("upgrade failed");
  return {
    version1: draft.document,
    document: result.data.document,
    draftRevision: result.data.draftRevision,
    draftFingerprint: result.data.draftFingerprint,
  };
}

function withLabel(document: HomepageStudioDocumentV2, label: string) {
  const next = structuredClone(document);
  next.links.placements[0].label = label;
  return next;
}

describe(
  "H5.6-G version-aware draft lifecycle (disposable local PostgreSQL)",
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
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56g_save_v2_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h56g_save_v2_audit_fail()`);
      await probe.homepageStudioState.deleteMany();
      await probe.$disconnect();
    });

    it("loads, saves, and resets a version 1 draft without adding links", async () => {
      const linksBefore = await probe.externalLink.count();
      const draft = await freshV1();
      const loaded = await service.loadVersionedHomepageStudioDraft(actor);
      assert.equal(loaded.ok, true);
      if (!loaded.ok) return;
      assert.equal(loaded.data.schemaVersion, 1);
      assert.equal(loaded.data.draftFingerprint, draft.fingerprint);
      assert.equal(
        loaded.data.draftFingerprint,
        fingerprintHomepageStudioContent(loaded.data.document.content),
      );
      assert.equal("links" in loaded.data.document, false);

      const saved = await service.saveHomepageStudioDraft({
        actor,
        document: draft.document,
        expectedDraftRevision: draft.draftRevision,
      });
      assert.equal(saved.ok, true);
      assert.equal((await storedRow()).document.schemaVersion, 1);

      const reset = await service.resetHomepageStudioDraftFromLive({
        actor,
        expectedDraftRevision: draft.draftRevision + 1,
        confirmExplicitIntent: true,
      });
      assert.equal(reset.ok, true, reset.ok ? "" : reset.message);
      const stored = await storedRow();
      assert.equal(stored.document.schemaVersion, 1);
      assert.equal(stored.revision, draft.draftRevision + 2);
      assert.equal(await probe.externalLink.count(), linksBefore);
    });

    it("loads a version 2 draft by version and keeps it out of the version 1 loader", async () => {
      const draft = await upgradedDraft();
      const loaded = await service.loadVersionedHomepageStudioDraft(actor);
      assert.equal(loaded.ok, true);
      if (!loaded.ok || loaded.data.schemaVersion !== 2) {
        throw new Error("versioned load did not return version 2");
      }
      assert.equal(loaded.data.draftRevision, draft.draftRevision);
      assert.equal(loaded.data.draftFingerprint, draft.draftFingerprint);
      assert.equal(
        loaded.data.draftFingerprint,
        fingerprintVersionedHomepageStudioDocument(loaded.data.document),
      );
      assert.notEqual(
        loaded.data.draftFingerprint,
        fingerprintHomepageStudioContent(loaded.data.document.content),
      );
      assert.deepEqual(loaded.data.document.links, draft.document.links);
      assert.deepEqual(loaded.data.document.content, draft.document.content);
      assert.deepEqual(loaded.data.document.design, draft.document.design);

      const workspace = await service.loadHomepageStudioWorkspace(actor);
      assert.equal(workspace.ok, false);
      if (!workspace.ok) assert.equal(workspace.code, "DRAFT_UPGRADED");
      const ensured = await service.ensureHomepageStudioWorkspace(actor);
      assert.equal(ensured.ok, false);
      if (!ensured.ok) assert.equal(ensured.code, "DRAFT_UPGRADED");
      assert.equal((await storedRow()).revision, draft.draftRevision);
    });

    it("rejects an unsupported stored version and an unknown stored field without writing", async () => {
      const draft = await upgradedDraft();
      const row = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const unsupported = structuredClone(row.draftJson) as Record<string, unknown>;
      unsupported.schemaVersion = 3;
      await probe.homepageStudioState.update({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        data: { draftJson: unsupported as HomepageStudioDocument },
      });
      const rejected = await service.loadVersionedHomepageStudioDraft(actor);
      assert.equal(rejected.ok, false);
      if (!rejected.ok) assert.equal(rejected.code, "UNSUPPORTED_SCHEMA_VERSION");
      assert.equal((await storedRow()).revision, draft.draftRevision);
      assert.equal((await storedRow()).document.schemaVersion, 3);

      await probe.homepageStudioState.update({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        data: { draftJson: row.draftJson as HomepageStudioDocument },
      });
      const unknown = structuredClone(row.draftJson) as Record<string, unknown>;
      unknown.extra = true;
      await probe.homepageStudioState.update({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        data: { draftJson: unknown as HomepageStudioDocument },
      });
      const invalid = await service.loadVersionedHomepageStudioDraft(actor);
      assert.equal(invalid.ok, false);
      if (!invalid.ok) assert.equal(invalid.code, "INVALID_DRAFT");
      const stored = await storedRow();
      assert.equal(stored.revision, draft.draftRevision);
      assert.equal(stored.document.extra, true);
    });

    it("saves version 2 links and refuses a stale revision or fingerprint", async () => {
      const urlsBefore = await profileNow();
      const linksBefore = await probe.externalLink.count();
      const placementsBefore = await probe.externalLinkPlacement.count();
      const draft = await upgradedDraft();
      const before = await storedRow();
      const edited = withLabel(draft.document, "Book via Headway today");
      const auditsBefore = await probe.auditLog.count({ where: { action: SAVE_V2_AUDIT } });

      const saved = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: edited,
        expectedDraftRevision: draft.draftRevision,
        expectedDraftFingerprint: draft.draftFingerprint,
      });
      assert.equal(saved.ok, true, saved.ok ? "" : saved.message);
      if (!saved.ok) return;
      assert.equal(saved.data.schemaVersion, 2);
      assert.equal(saved.data.draftRevision, draft.draftRevision + 1);
      assert.notEqual(saved.data.draftFingerprint, draft.draftFingerprint);
      const stored = await storedRow();
      assert.equal(stored.document.schemaVersion, 2);
      assert.deepEqual(stored.document.content, draft.document.content);
      assert.deepEqual(stored.document.design, draft.document.design);
      const links = stored.document.links as { destinations: unknown[]; placements: Array<{ label: string }> };
      assert.deepEqual(
        links.destinations,
        draft.document.links.destinations,
      );
      assert.equal(links.placements.length, draft.document.links.placements.length);
      assert.equal(links.placements[0].label, "Book via Headway today");
      assert.equal(stored.baselineContentFingerprint, before.baselineContentFingerprint);
      assert.equal(stored.baselineCanonicalEpoch, before.baselineCanonicalEpoch);
      assert.equal(stored.publishedRevision, before.publishedRevision);
      assert.deepEqual(await profileNow(), urlsBefore);
      assert.equal(await probe.externalLink.count(), linksBefore);
      assert.equal(await probe.externalLinkPlacement.count(), placementsBefore);
      assert.equal(await probe.auditLog.count({ where: { action: SAVE_V2_AUDIT } }), auditsBefore + 1);

      const staleRevision = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: edited,
        expectedDraftRevision: draft.draftRevision,
        expectedDraftFingerprint: saved.data.draftFingerprint,
      });
      assert.equal(staleRevision.ok, false);
      if (!staleRevision.ok) assert.equal(staleRevision.code, "CONFLICT");

      const current = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const tampered = structuredClone(current.draftJson) as typeof draft.document;
      tampered.links.placements[0].label = "Changed underneath";
      await probe.homepageStudioState.update({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        data: { draftJson: tampered },
      });
      const staleFingerprint = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: withLabel(draft.document, "Another label"),
        expectedDraftRevision: saved.data.draftRevision,
        expectedDraftFingerprint: saved.data.draftFingerprint,
      });
      assert.equal(staleFingerprint.ok, false);
      if (!staleFingerprint.ok) assert.equal(staleFingerprint.code, "STALE_FINGERPRINT");
      const after = await storedRow();
      assert.equal(after.revision, saved.data.draftRevision);
      assert.equal(
        (after.document.links as { placements: Array<{ label: string }> }).placements[0].label,
        "Changed underneath",
      );
    });

    it("refuses a version mismatch, invalid links, and unknown save fields without writing", async () => {
      const version1 = await freshV1();
      const urls = await profileNow();
      const projected = projectLegacyPublicLinks({
        headwayUrl: urls.headwayUrl,
        psychologyTodayUrl: urls.psychologyTodayUrl,
      });
      assert.equal(projected.ok, true, projected.ok ? "" : projected.message);
      if (!projected.ok) return;
      const candidate = parseHomepageStudioDocumentV2({
        schemaVersion: 2,
        content: version1.document.content,
        design: version1.document.design,
        links: {
          destinations: projected.destinations,
          placements: projected.placements,
        },
      });
      assert.equal(candidate.ok, true);
      if (!candidate.ok) return;
      const againstVersion1 = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: candidate.document,
        expectedDraftRevision: version1.draftRevision,
        expectedDraftFingerprint: version1.fingerprint,
      });
      assert.equal(againstVersion1.ok, false);
      if (!againstVersion1.ok) assert.equal(againstVersion1.code, "VERSION_MISMATCH");
      assert.equal((await storedRow()).document.schemaVersion, 1);
      assert.equal((await storedRow()).revision, version1.draftRevision);

      const draft = await upgradedDraft();
      const version1Request = await service.saveHomepageStudioDraft({
        actor,
        document: draft.version1,
        expectedDraftRevision: draft.draftRevision,
      });
      assert.equal(version1Request.ok, false);
      if (!version1Request.ok) assert.equal(version1Request.code, "DRAFT_UPGRADED");

      const version2Payload = await service.saveHomepageStudioDraft({
        actor,
        document: draft.document,
        expectedDraftRevision: draft.draftRevision,
      });
      assert.equal(version2Payload.ok, false);
      if (!version2Payload.ok) assert.equal(version2Payload.code, "INVALID_DOCUMENT");

      const invalid = structuredClone(draft.document);
      invalid.links.destinations[0].url = "not a url";
      const badLinks = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: invalid,
        expectedDraftRevision: draft.draftRevision,
        expectedDraftFingerprint: draft.draftFingerprint,
      });
      assert.equal(badLinks.ok, false);
      if (!badLinks.ok) assert.equal(badLinks.code, "INVALID_DOCUMENT");

      const unknown = await service.saveVersionedHomepageStudioDraft({
        actor,
        document: { ...draft.document, extra: true },
        expectedDraftRevision: draft.draftRevision,
        expectedDraftFingerprint: draft.draftFingerprint,
      });
      assert.equal(unknown.ok, false);
      if (!unknown.ok) assert.equal(unknown.code, "INVALID_DOCUMENT");
      const stored = await storedRow();
      assert.equal(stored.revision, draft.draftRevision);
      assert.deepEqual(stored.document.links, draft.document.links);
    });

    it("lets one of two version 2 saves win, and a version 1 save cannot overwrite", async () => {
      const draft = await upgradedDraft();
      const [first, second] = await Promise.all([
        service.saveVersionedHomepageStudioDraft({
          actor,
          document: withLabel(draft.document, "Label A"),
          expectedDraftRevision: draft.draftRevision,
          expectedDraftFingerprint: draft.draftFingerprint,
        }),
        service.saveVersionedHomepageStudioDraft({
          actor,
          document: withLabel(draft.document, "Label B"),
          expectedDraftRevision: draft.draftRevision,
          expectedDraftFingerprint: draft.draftFingerprint,
        }),
      ]);
      assert.equal([first, second].filter((item) => item.ok).length, 1);
      const raced = [first, second].find((item) => !item.ok);
      assert.ok(raced && !raced.ok && raced.code === "CONFLICT");
      let stored = await storedRow();
      assert.equal(stored.document.schemaVersion, 2);
      assert.equal(stored.revision, draft.draftRevision + 1);

      const current = await service.loadVersionedHomepageStudioDraft(actor);
      assert.equal(current.ok, true);
      if (!current.ok || current.data.schemaVersion !== 2) return;
      const [version1Save, version2Save] = await Promise.all([
        service.saveHomepageStudioDraft({
          actor,
          document: draft.version1,
          expectedDraftRevision: current.data.draftRevision,
        }),
        service.saveVersionedHomepageStudioDraft({
          actor,
          document: withLabel(current.data.document, "Kept version 2"),
          expectedDraftRevision: current.data.draftRevision,
          expectedDraftFingerprint: current.data.draftFingerprint,
        }),
      ]);
      assert.equal(version1Save.ok, false);
      if (!version1Save.ok) assert.equal(version1Save.code, "DRAFT_UPGRADED");
      assert.equal(version2Save.ok, true, version2Save.ok ? "" : version2Save.message);
      stored = await storedRow();
      assert.equal(stored.document.schemaVersion, 2);
      assert.equal(stored.revision, current.data.draftRevision + 1);
      assert.equal(
        (stored.document.links as { placements: Array<{ label: string }> }).placements[0].label,
        "Kept version 2",
      );
    });

    it("does not revert a profile URL that changes while a version 2 save waits", async () => {
      const draft = await upgradedDraft();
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
            data: { headwayUrl: "https://booking.example/changed-during-save" },
          });
          ready();
          await gate;
        },
        { timeout: 20_000 },
      );
      await readyP;
      let finished = false;
      const pending = service
        .saveVersionedHomepageStudioDraft({
          actor,
          document: withLabel(draft.document, "Saved after the profile edit"),
          expectedDraftRevision: draft.draftRevision,
          expectedDraftFingerprint: draft.draftFingerprint,
        })
        .then((result) => {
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
      assert.equal(result.ok, true, result.ok ? "" : result.message);
      assert.equal((await profileNow()).headwayUrl, "https://booking.example/changed-during-save");
      const stored = await storedRow();
      assert.equal(stored.document.schemaVersion, 2);
      assert.equal(stored.revision, draft.draftRevision + 1);
    });

    it("rolls back the version 2 save when the audit insert fails", async () => {
      const draft = await upgradedDraft();
      const auditsBefore = await probe.auditLog.count({ where: { action: SAVE_V2_AUDIT } });
      await probe.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION h56g_save_v2_audit_fail() RETURNS trigger AS $f$
        BEGIN
          IF NEW."action" = 'SAVE_HOMEPAGE_STUDIO_DRAFT_V2' THEN
            RAISE EXCEPTION 'h56g forced audit insert failure';
          END IF;
          RETURN NEW;
        END
        $f$ LANGUAGE plpgsql
      `);
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56g_save_v2_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`
        CREATE TRIGGER h56g_save_v2_audit_fail
        BEFORE INSERT ON "AuditLog"
        FOR EACH ROW EXECUTE FUNCTION h56g_save_v2_audit_fail()
      `);
      try {
        const result = await service.saveVersionedHomepageStudioDraft({
          actor,
          document: withLabel(draft.document, "Should roll back"),
          expectedDraftRevision: draft.draftRevision,
          expectedDraftFingerprint: draft.draftFingerprint,
        });
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.code, "ERROR");
        const stored = await storedRow();
        assert.equal(stored.revision, draft.draftRevision);
        assert.deepEqual(stored.document.links, draft.document.links);
        assert.equal(await probe.auditLog.count({ where: { action: SAVE_V2_AUDIT } }), auditsBefore);
      } finally {
        await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h56g_save_v2_audit_fail ON "AuditLog"`);
        await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h56g_save_v2_audit_fail()`);
      }
    });

    it("refuses to reset a version 2 draft and leaves its links in place", async () => {
      const draft = await upgradedDraft();
      const before = await storedRow();
      const auditsBefore = await probe.auditLog.count({
        where: { action: "RESET_HOMEPAGE_STUDIO_DRAFT" },
      });
      const reset = await service.resetHomepageStudioDraftFromLive({
        actor,
        expectedDraftRevision: draft.draftRevision,
        confirmExplicitIntent: true,
      });
      assert.equal(reset.ok, false);
      if (!reset.ok) assert.equal(reset.code, "DRAFT_UPGRADED");
      const after = await storedRow();
      assert.equal(after.revision, before.revision);
      assert.deepEqual(after.document, before.document);
      assert.equal(
        await probe.auditLog.count({ where: { action: "RESET_HOMEPAGE_STUDIO_DRAFT" } }),
        auditsBefore,
      );
    });
  },
);
