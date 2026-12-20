/**
 * NFT-STUDIO-009-H6-G — Studio buttons publication on disposable PostgreSQL.
 * Both DATABASE_URL and DIRECT_URL must be 127.0.0.1:5432/nft_h53_integration_test.
 * The review reads the stored draft. The adapter calls the authenticated
 * boundary, which calls the real writer. The buttons flag is set only
 * inside a test and restored afterward.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, describe, it } from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import {
  publishHomepageStudioButtonsAction,
  reviewHomepageStudioButtonsAction,
} from "@/lib/actions/homepage-studio-buttons";
import {
  runButtonsPublicationAdapter,
  runHomepageStudioButtonsReview,
} from "@/lib/homepage-studio/buttons-commit-server";
import { BUTTONS_PUBLICATION_AUDIT_ACTION } from "@/lib/homepage-studio/buttons-publication-writer";
import {
  HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV,
  HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV,
  HOMEPAGE_STUDIO_PUBLISH_ENV,
} from "@/lib/homepage-studio/flags";
import { readPublishedButtons } from "@/lib/homepage-studio/published-buttons";
import {
  STUDIO_SUITE_DATABASE_NAME,
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";
import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";

const databaseUrl = process.env.DATABASE_URL?.trim() || "";
const directUrl = process.env.DIRECT_URL?.trim() || "";
const editor = { user: { id: "h6g-editor", email: "h6g-editor@example.test", role: "EDITOR" as const } };
const developer = { user: { id: "h6g-developer", email: "h6g-developer@example.test", role: "DEVELOPER" as const } };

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
let probe: PrismaClient;
let createdWorkspace = false;
let setupComplete = false;
let generationAtStart = 0;
let epochAtStart = 0;
let epochUpdatedAtText = "";
let linkCountAtStart = 0;
let placementCountAtStart = 0;
let publishedRevisionAtStart = 0;
let lastPublishedAtStart: Prisma.JsonValue | null = null;
let draftAtStart: Prisma.JsonValue | null = null;
let draftUpdatedAtText = "";
const preserved = new Map<string, string>();
const originalFlags = {
  buttons: process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV],
  publish: process.env[HOMEPAGE_STUDIO_PUBLISH_ENV],
  writes: process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV],
};

function restoreFlag(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function psql(sql: string): string {
  const env = { ...process.env };
  for (const key of ["PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD"]) delete env[key];
  return execFileSync("psql", [databaseUrl, "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    encoding: "utf8",
    env,
  }).trim();
}

function document(links: HomepageStudioDocumentV2["links"]): HomepageStudioDocumentV2 {
  const base = sampleHomepageStudioDocument();
  return { schemaVersion: 2, content: base.content, design: base.design, links };
}

function oneLink(id: string, label: string) {
  return document({
    destinations: [{ id, url: `https://example.com/${id}`, purpose: "resource", enabled: true }],
    placements: [
      {
        id: `${id}-hero`,
        linkId: id,
        surface: "hero",
        label,
        sortOrder: 0,
        visible: true,
        emphasis: "primary",
      },
    ],
  });
}

const emptyDraft = document({ destinations: [], placements: [] });

async function tokens() {
  const row = await probe.homepageStudioState.findUniqueOrThrow({
    where: { key: HOMEPAGE_STUDIO_STATE_KEY },
    select: {
      draftRevision: true,
      buttonPublicationGeneration: true,
      publishedRevision: true,
      lastPublishedDocumentJson: true,
    },
  });
  const epoch = await probe.homepageCanonicalEpoch.findUniqueOrThrow({
    where: { key: "default" },
    select: { epoch: true },
  });
  return {
    expectedDraftRevision: row.draftRevision,
    expectedGeneration: row.buttonPublicationGeneration,
    expectedCanonicalEpoch: epoch.epoch,
    publishedRevision: row.publishedRevision,
    lastPublishedDocumentJson: row.lastPublishedDocumentJson,
  };
}

async function store(draft: unknown) {
  await probe.homepageStudioState.update({
    where: { key: HOMEPAGE_STUDIO_STATE_KEY },
    data: { draftJson: draft as Prisma.InputJsonValue },
  });
  return tokens();
}

function onlyRequest(current: {
  expectedDraftRevision: number;
  expectedCanonicalEpoch: number;
  expectedGeneration: number;
}) {
  return {
    expectedDraftRevision: current.expectedDraftRevision,
    expectedCanonicalEpoch: current.expectedCanonicalEpoch,
    expectedGeneration: current.expectedGeneration,
  };
}

async function auditCount(userId = editor.user.id): Promise<number> {
  return probe.auditLog.count({
    where: { userId, action: BUTTONS_PUBLICATION_AUDIT_ACTION },
  });
}

describe(
  "H6-G Studio buttons publication (disposable local PostgreSQL)",
  { skip: !enabled, concurrency: 1 },
  () => {
    before(async () => {
      assertStudioSuiteDatabaseEnvironment({ DATABASE_URL: databaseUrl, DIRECT_URL: directUrl });
      const live = psql(
        "SELECT current_database() || '|' || inet_server_addr()::text || '|' || inet_server_port()",
      );
      assert.match(live, new RegExp(`^${STUDIO_SUITE_DATABASE_NAME}\\|127\\.0\\.0\\.1/\\d+\\|5432$`));
      delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
      delete process.env[HOMEPAGE_STUDIO_PUBLISH_ENV];
      delete process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV];
      probe = new PrismaClient({ datasourceUrl: databaseUrl });
      const epochText = await probe.$queryRaw<{ epoch: number; updatedAt: string }[]>`
        SELECT "epoch", "updatedAt"::text AS "updatedAt"
        FROM public."HomepageCanonicalEpoch"
        WHERE "key" = 'default'
      `;
      epochAtStart = epochText[0]?.epoch ?? 0;
      epochUpdatedAtText = epochText[0]?.updatedAt ?? "";
      linkCountAtStart = await probe.externalLink.count();
      placementCountAtStart = await probe.externalLinkPlacement.count();
      if (linkCountAtStart !== 0 || placementCountAtStart !== 0) {
        throw new Error("Refusing H6-G fixture: external link tables are not empty.");
      }
      for (const table of ["PractitionerProfile", "SiteDesignState", "Specialty", "Insurance", "PracticeDetail", "BlogPost"]) {
        const rows = await probe.$queryRawUnsafe<{ hash: string }[]>(
          `SELECT md5(COALESCE(string_agg("id" || ':' || "updatedAt"::text, ',' ORDER BY "id"), '')) AS hash FROM public."${table}"`,
        );
        preserved.set(table, rows[0]?.hash ?? "");
      }
      const existing = await probe.homepageStudioState.findUnique({ where: { key: HOMEPAGE_STUDIO_STATE_KEY } });
      if (!existing) {
        await probe.homepageStudioState.create({
          data: {
            id: "h6g-workspace",
            key: HOMEPAGE_STUDIO_STATE_KEY,
            draftJson: emptyDraft as unknown as Prisma.InputJsonValue,
            baselineContentFingerprint: "c".repeat(64),
            buttonPublicationGeneration: 0,
          },
        });
        createdWorkspace = true;
        generationAtStart = 0;
        publishedRevisionAtStart = 0;
        lastPublishedAtStart = null;
        draftAtStart = emptyDraft as unknown as Prisma.JsonValue;
      } else {
        generationAtStart = existing.buttonPublicationGeneration;
        publishedRevisionAtStart = existing.publishedRevision;
        lastPublishedAtStart = existing.lastPublishedDocumentJson;
        draftAtStart = existing.draftJson;
        const text = await probe.$queryRaw<{ updatedAt: string }[]>`
          SELECT "updatedAt"::text AS "updatedAt"
          FROM public."HomepageStudioState"
          WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
        `;
        draftUpdatedAtText = text[0]?.updatedAt ?? "";
      }
      setupComplete = true;
    });

    after(async () => {
      restoreFlag(HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV, originalFlags.buttons);
      restoreFlag(HOMEPAGE_STUDIO_PUBLISH_ENV, originalFlags.publish);
      restoreFlag(HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV, originalFlags.writes);
      if (!probe) return;
      try {
        if (!setupComplete) {
          if (createdWorkspace) {
            await probe.homepageStudioState.deleteMany({ where: { key: HOMEPAGE_STUDIO_STATE_KEY } });
          }
          return;
        }
        await probe.auditLog.deleteMany({
          where: { userId: { in: [editor.user.id, developer.user.id] } },
        });
        if (linkCountAtStart === 0 && placementCountAtStart === 0) {
          await probe.externalLinkPlacement.deleteMany({});
          await probe.externalLink.deleteMany({});
        }
        if (createdWorkspace) {
          await probe.homepageStudioState.deleteMany({ where: { key: HOMEPAGE_STUDIO_STATE_KEY } });
        } else if (draftAtStart !== null) {
          await probe.homepageStudioState.update({
            where: { key: HOMEPAGE_STUDIO_STATE_KEY },
            data: {
              draftJson: draftAtStart as Prisma.InputJsonValue,
              buttonPublicationGeneration: generationAtStart,
              publishedRevision: publishedRevisionAtStart,
              lastPublishedDocumentJson:
                lastPublishedAtStart === null
                  ? Prisma.DbNull
                  : (lastPublishedAtStart as Prisma.InputJsonValue),
            },
          });
          if (draftUpdatedAtText) {
            await probe.$executeRaw`
              UPDATE public."HomepageStudioState"
              SET "updatedAt" = CAST(${draftUpdatedAtText} AS timestamp)
              WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
            `;
          }
        }
        const epochNow = await probe.$queryRaw<{ epoch: number; updatedAt: string }[]>`
          SELECT "epoch", "updatedAt"::text AS "updatedAt"
          FROM public."HomepageCanonicalEpoch"
          WHERE "key" = 'default'
        `;
        if (
          !epochNow[0] ||
          epochNow[0].epoch !== epochAtStart ||
          epochNow[0].updatedAt !== epochUpdatedAtText
        ) {
          await probe.$executeRaw`
            UPDATE public."HomepageCanonicalEpoch"
            SET "epoch" = ${epochAtStart},
                "updatedAt" = CAST(${epochUpdatedAtText} AS timestamp)
            WHERE "key" = 'default'
          `;
        }
        for (const table of ["PractitionerProfile", "SiteDesignState", "Specialty", "Insurance", "PracticeDetail", "BlogPost"]) {
          const rows = await probe.$queryRawUnsafe<{ hash: string }[]>(
            `SELECT md5(COALESCE(string_agg("id" || ':' || "updatedAt"::text, ',' ORDER BY "id"), '')) AS hash FROM public."${table}"`,
          );
          assert.equal(rows[0]?.hash ?? "", preserved.get(table), table);
        }
      } finally {
        await probe.$disconnect();
      }
    });

    it("reviews the stored draft, commits it once, and refreshes the authoritative generation", async () => {
      const current = await store(oneLink("h6g-portal", "Portal home"));
      process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = "1";
      const beforeAudits = await auditCount();
      const reviewed = await runHomepageStudioButtonsReview({ readSession: async () => editor });
      assert.equal(reviewed.ok, true);
      if (!reviewed.ok) return;
      assert.equal(reviewed.expectedDraftRevision, current.expectedDraftRevision);
      assert.equal(reviewed.expectedGeneration, current.expectedGeneration);
      assert.equal(reviewed.expectedCanonicalEpoch, current.expectedCanonicalEpoch);
      assert.equal(reviewed.visibleButtonCount, 1);
      assert.equal(reviewed.buttons[0]?.label, "Portal home");
      assert.equal(reviewed.buttons[0]?.surface, "hero");
      assert.equal(reviewed.publicIntegration, "after-refresh");

      const committed = await runButtonsPublicationAdapter(onlyRequest(reviewed), {
        readSession: async () => editor,
      });
      assert.equal(committed.ok, true);
      if (!committed.ok) return;
      assert.equal(committed.generation, current.expectedGeneration + 1);
      assert.equal(committed.canonicalEpoch, current.expectedCanonicalEpoch + 1);
      const refreshed = await runHomepageStudioButtonsReview({ readSession: async () => editor });
      assert.equal(refreshed.ok, true);
      if (!refreshed.ok) return;
      assert.equal(refreshed.expectedGeneration, committed.generation);
      assert.equal(refreshed.expectedCanonicalEpoch, committed.canonicalEpoch);
      assert.equal(refreshed.expectedDraftRevision, committed.draftRevision);
      const links = await probe.externalLink.findMany({ select: { id: true } });
      assert.deepEqual(links.map((row) => row.id), ["h6g-portal"]);
      assert.equal(await auditCount(), beforeAudits + 1);
      const after = await tokens();
      assert.equal(after.publishedRevision, current.publishedRevision);
      assert.deepEqual(after.lastPublishedDocumentJson, current.lastPublishedDocumentJson);
      const read = await readPublishedButtons(probe);
      assert.equal(read.status, "ready");
      if (read.status === "ready") {
        assert.equal(read.source, "STUDIO");
        assert.equal(read.generation, committed.generation);
      }
    });

    it("commits an explicit empty snapshot for a developer and does not restore legacy rows", async () => {
      const current = await store(emptyDraft);
      process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = "1";
      const reviewed = await runHomepageStudioButtonsReview({ readSession: async () => developer });
      assert.equal(reviewed.ok, true);
      if (!reviewed.ok) return;
      assert.equal(reviewed.visibleButtonCount, 0);
      const committed = await runButtonsPublicationAdapter(onlyRequest(reviewed), {
        readSession: async () => developer,
      });
      assert.equal(committed.ok, true);
      if (!committed.ok) return;
      assert.equal(committed.destinationCount, 0);
      assert.equal(committed.placementCount, 0);
      assert.equal(await probe.externalLink.count(), 0);
      assert.equal(await probe.externalLinkPlacement.count(), 0);
      const read = await readPublishedButtons(probe);
      assert.equal(read.status, "ready");
      if (read.status === "ready") {
        assert.equal(read.source, "STUDIO");
        assert.equal(read.surfaces.every((surface) => surface.buttons.length === 0), true);
      }
      assert.equal((await tokens()).expectedGeneration, current.expectedGeneration + 1);
    });

    it("rejects a stale review and an invalid draft without changing the snapshot", async () => {
      const current = await store(oneLink("h6g-keep", "Keep"));
      process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = "1";
      const beforeAudits = await auditCount();
      const stale = await runButtonsPublicationAdapter(
        { ...onlyRequest(current), expectedDraftRevision: current.expectedDraftRevision + 50 },
        { readSession: async () => editor },
      );
      assert.equal(stale.ok, false);
      if (!stale.ok) assert.equal(stale.code, "CONFLICT");
      assert.equal((await tokens()).expectedGeneration, current.expectedGeneration);
      assert.equal((await tokens()).expectedCanonicalEpoch, current.expectedCanonicalEpoch);
      assert.equal(await auditCount(), beforeAudits);

      await store({ schemaVersion: 2 });
      const broken = await tokens();
      const rejected = await runButtonsPublicationAdapter(onlyRequest(broken), {
        readSession: async () => editor,
      });
      assert.equal(rejected.ok, false);
      if (!rejected.ok) assert.equal(rejected.code, "INVALID_REQUEST");
      const after = await tokens();
      assert.equal(after.expectedGeneration, broken.expectedGeneration);
      assert.equal(after.expectedCanonicalEpoch, broken.expectedCanonicalEpoch);
      assert.equal(await probe.externalLink.count(), 0);
      assert.equal(await auditCount(), beforeAudits);
      const unavailable = await runHomepageStudioButtonsReview({ readSession: async () => editor });
      assert.equal(unavailable.ok, false);
      if (!unavailable.ok) assert.equal(unavailable.code, "NOT_READY");
    });

    it("the server action writes nothing when the flag is off or the session is missing", async () => {
      const current = await store(oneLink("h6g-closed", "Closed"));
      const audits = await auditCount();
      delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
      const disabled = await publishHomepageStudioButtonsAction(onlyRequest(current));
      assert.equal(disabled.ok, false);
      if (!disabled.ok) assert.equal(disabled.code, "DISABLED");
      const hiddenReview = await reviewHomepageStudioButtonsAction();
      assert.equal(hiddenReview.ok, false);
      if (!hiddenReview.ok) assert.equal(hiddenReview.code, "DISABLED");

      process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = "1";
      const anonymous = await publishHomepageStudioButtonsAction(onlyRequest(current));
      assert.equal(anonymous.ok, false);
      if (!anonymous.ok) assert.equal(anonymous.code, "UNAUTHENTICATED");
      const after = await tokens();
      assert.equal(after.expectedGeneration, current.expectedGeneration);
      assert.equal(after.expectedCanonicalEpoch, current.expectedCanonicalEpoch);
      assert.equal(await probe.externalLink.count(), 0);
      assert.equal(await auditCount(), audits);
    });
  },
);
