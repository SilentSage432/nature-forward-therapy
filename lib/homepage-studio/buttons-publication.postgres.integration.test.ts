/**
 * NFT-STUDIO-009-H6-F — buttons publication boundary on disposable PostgreSQL.
 * Both DATABASE_URL and DIRECT_URL must be 127.0.0.1:5432/nft_h53_integration_test.
 * The writer transaction is real. The session is injected. The buttons flag
 * is set only inside a test and restored afterward.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, describe, it } from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import { publishHomepageStudioButtons } from "@/lib/homepage-studio/buttons-publication";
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
const editor = { user: { id: "h6f-editor", email: "h6f-editor@example.test", role: "EDITOR" } };
const developer = { user: { id: "h6f-developer", email: "h6f-developer@example.test", role: "DEVELOPER" } };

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
    select: { draftRevision: true, buttonPublicationGeneration: true, publishedRevision: true, lastPublishedDocumentJson: true },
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

function onlyRequest(request: {
  expectedDraftRevision: number;
  expectedCanonicalEpoch: number;
  expectedGeneration: number;
}) {
  return {
    expectedDraftRevision: request.expectedDraftRevision,
    expectedCanonicalEpoch: request.expectedCanonicalEpoch,
    expectedGeneration: request.expectedGeneration,
  };
}

async function publishAs(
  session: typeof editor,
  request: {
    expectedDraftRevision: number;
    expectedCanonicalEpoch: number;
    expectedGeneration: number;
  },
  flag: string | undefined = "1",
) {
  restoreFlag(HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV, flag);
  try {
    return await publishHomepageStudioButtons(onlyRequest(request), {
      readSession: async () => session,
    });
  } finally {
    restoreFlag(HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV, originalFlags.buttons);
  }
}

function succeeded<T extends { ok: boolean; code?: string; message?: string }>(
  result: T,
): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(`${result.code ?? "FAILED"} ${result.message ?? ""}`);
  return result as Extract<T, { ok: true }>;
}

async function auditCount(userId = editor.user.id): Promise<number> {
  return probe.auditLog.count({
    where: { userId, action: BUTTONS_PUBLICATION_AUDIT_ACTION },
  });
}

describe(
  "H6-F buttons publication boundary (disposable local PostgreSQL)",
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
        throw new Error("Refusing H6-F fixture: external link tables are not empty.");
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
            id: "h6f-workspace",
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

    it("A through E and S. an editor publication commits once and the reader sees it", async () => {
      const current = await store(oneLink("h6f-one", "Published"));
      const beforeAudits = await auditCount();
      const result = succeeded(await publishAs(editor, current));
      assert.equal(result.generation, current.expectedGeneration + 1);
      assert.equal(result.canonicalEpoch, current.expectedCanonicalEpoch + 1);
      assert.equal(result.previousGeneration, current.expectedGeneration);
      assert.equal(result.previousCanonicalEpoch, current.expectedCanonicalEpoch);
      assert.equal(result.destinationCount, 1);
      assert.equal(result.placementCount, 1);
      const links = await probe.externalLink.findMany({ select: { id: true } });
      assert.deepEqual(links.map((row) => row.id), ["h6f-one"]);
      assert.equal(await auditCount(), beforeAudits + 1);
      const after = await tokens();
      assert.equal(after.publishedRevision, current.publishedRevision);
      assert.deepEqual(after.lastPublishedDocumentJson, current.lastPublishedDocumentJson);
      const read = await readPublishedButtons(probe);
      assert.equal(read.status, "ready");
      if (read.status === "ready") {
        assert.equal(read.source, "STUDIO");
        assert.equal(read.generation, result.generation);
        assert.deepEqual(
          read.surfaces.flatMap((surface) => surface.buttons.map((button) => button.label)),
          ["Published"],
        );
      }
    });

    it("F and G. an empty publication and a developer publication each advance once", async () => {
      const emptyTokens = await store(emptyDraft);
      const emptyResult = succeeded(await publishAs(editor, emptyTokens));
      assert.equal(emptyResult.destinationCount, 0);
      assert.equal(emptyResult.placementCount, 0);
      assert.equal(emptyResult.generation, emptyTokens.expectedGeneration + 1);
      assert.equal(emptyResult.canonicalEpoch, emptyTokens.expectedCanonicalEpoch + 1);
      const emptyRead = await readPublishedButtons(probe);
      if (emptyRead.status === "ready") {
        assert.equal(emptyRead.source, "STUDIO");
        assert.deepEqual(
          emptyRead.surfaces.flatMap((surface) => surface.buttons),
          [],
        );
      } else {
        assert.fail(emptyRead.reason);
      }

      const next = await store(oneLink("h6f-dev", "Developer"));
      const developed = succeeded(await publishAs(developer, next));
      assert.equal(developed.generation, next.expectedGeneration + 1);
      assert.equal(developed.canonicalEpoch, next.expectedCanonicalEpoch + 1);
      assert.equal(await auditCount(developer.user.id), 1);
      const read = await readPublishedButtons(probe);
      if (read.status === "ready") {
        assert.deepEqual(
          read.surfaces.flatMap((surface) => surface.buttons.map((button) => button.label)),
          ["Developer"],
        );
      }
    });

    it("G, H, and I. stale revision, generation, and epoch are conflicts and do not retry", async () => {
      const current = await store(oneLink("h6f-stale", "Stale"));
      const revision = await publishAs(editor, {
        ...current,
        expectedDraftRevision: current.expectedDraftRevision + 1,
      });
      assert.equal(revision.ok, false);
      if (!revision.ok && revision.code === "CONFLICT") assert.equal(revision.reason, "STALE_REVISION");
      const generation = await publishAs(editor, {
        ...current,
        expectedGeneration: current.expectedGeneration + 1,
      });
      assert.equal(generation.ok, false);
      if (!generation.ok && generation.code === "CONFLICT") assert.equal(generation.reason, "STALE_GENERATION");
      const epoch = await publishAs(editor, {
        ...current,
        expectedCanonicalEpoch: current.expectedCanonicalEpoch + 1,
      });
      assert.equal(epoch.ok, false);
      if (!epoch.ok && epoch.code === "CONFLICT") assert.equal(epoch.reason, "STALE_EPOCH");
      const after = await tokens();
      assert.equal(after.expectedGeneration, current.expectedGeneration);
      assert.equal(after.expectedCanonicalEpoch, current.expectedCanonicalEpoch);
      assert.equal(await probe.externalLink.count(), 1);
    });

    it("J. a malformed request is rejected before any publication", async () => {
      const current = await tokens();
      const negative = await publishAs(editor, {
        ...current,
        expectedDraftRevision: -1,
      });
      assert.equal(negative.ok, false);
      if (!negative.ok) assert.equal(negative.code, "INVALID_REQUEST");
      const forged = await publishAs(editor, current);
      assert.equal(forged.ok, true);
      const extra = await publishHomepageStudioButtons(
        { ...onlyRequest(current), actorId: "forged-actor" },
        { readSession: async () => editor, enabled: () => true },
      );
      assert.equal(extra.ok, false);
      if (!extra.ok) assert.equal(extra.code, "INVALID_REQUEST");
      const after = await tokens();
      assert.equal(after.expectedGeneration, current.expectedGeneration + 1);
    });

    it("K. a missing workspace is unavailable", async () => {
      const existing = await probe.homepageStudioState.findUnique({ where: { key: HOMEPAGE_STUDIO_STATE_KEY } });
      assert.ok(existing);
      await probe.homepageStudioState.delete({ where: { id: existing.id } });
      try {
        const result = await publishAs(editor, {
          expectedDraftRevision: existing.draftRevision,
          expectedCanonicalEpoch: epochAtStart,
          expectedGeneration: existing.buttonPublicationGeneration,
        });
        assert.equal(result.ok, false);
        if (!result.ok && result.code === "UNAVAILABLE") assert.equal(result.reason, "WORKSPACE_MISSING");
      } finally {
        await probe.homepageStudioState.create({
          data: {
            id: existing.id,
            key: existing.key,
            draftJson: existing.draftJson as Prisma.InputJsonValue,
            draftRevision: existing.draftRevision,
            publishedRevision: existing.publishedRevision,
            baselineCanonicalEpoch: existing.baselineCanonicalEpoch,
            baselineContentFingerprint: existing.baselineContentFingerprint,
            lastPublishedDocumentJson:
              existing.lastPublishedDocumentJson === null
                ? Prisma.DbNull
                : (existing.lastPublishedDocumentJson as Prisma.InputJsonValue),
            buttonPublicationGeneration: existing.buttonPublicationGeneration,
          },
        });
      }
    });

    it("L through P. an invalid draft does not change the snapshot, generation, epoch, or audit", async () => {
      const current = await store(oneLink("h6f-keep", "Keep"));
      const committed = succeeded(await publishAs(editor, current));
      const audits = await auditCount();
      const epoch = committed.canonicalEpoch;
      await probe.homepageStudioState.update({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        data: { draftJson: { schemaVersion: 2 } as Prisma.InputJsonValue },
      });
      const broken = await tokens();
      const result = await publishAs(editor, broken);
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "INVALID_REQUEST");
      const links = await probe.externalLink.findMany({ select: { id: true } });
      assert.deepEqual(links.map((row) => row.id), ["h6f-keep"]);
      const after = await tokens();
      assert.equal(after.expectedGeneration, committed.generation);
      assert.equal(after.expectedCanonicalEpoch, epoch);
      assert.equal(await auditCount(), audits);
    });

    it("Q and R. profile rows and full-document publication metadata stay unchanged", async () => {
      const current = await tokens();
      assert.equal(current.publishedRevision, publishedRevisionAtStart);
      assert.deepEqual(current.lastPublishedDocumentJson, lastPublishedAtStart);
      const profile = await probe.$queryRawUnsafe<{ hash: string }[]>(
        `SELECT md5(COALESCE(string_agg("id" || ':' || "updatedAt"::text, ',' ORDER BY "id"), '')) AS hash FROM public."PractitionerProfile"`,
      );
      assert.equal(profile[0]?.hash ?? "", preserved.get("PractitionerProfile"));
    });

    it("T and feature flags. disabled publication and the other flags do not publish", async () => {
      const current = await store(oneLink("h6f-disabled", "Disabled"));
      const audits = await auditCount();
      const linksBefore = await probe.externalLink.count();
      const disabled = await publishAs(editor, current, "");
      assert.equal(disabled.ok, false);
      if (!disabled.ok) assert.equal(disabled.code, "DISABLED");
      process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = "1";
      process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
      try {
        const unified = await publishAs(editor, current, "");
        assert.equal(unified.ok, false);
        if (!unified.ok) assert.equal(unified.code, "DISABLED");
        const held = await tokens();
        assert.equal(held.expectedGeneration, current.expectedGeneration);
        assert.equal(held.expectedCanonicalEpoch, current.expectedCanonicalEpoch);
        assert.equal(await auditCount(), audits);
        assert.equal(await probe.externalLink.count(), linksBefore);
        const allowed = succeeded(await publishAs(editor, current, "1"));
        assert.equal(allowed.generation, current.expectedGeneration + 1);
        assert.equal(allowed.canonicalEpoch, current.expectedCanonicalEpoch + 1);
      } finally {
        delete process.env[HOMEPAGE_STUDIO_PUBLISH_ENV];
        delete process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV];
      }
    });

    it("concurrent publications leave one committed snapshot", async () => {
      const current = await store(oneLink("h6f-race", "Race"));
      const editorAudits = await auditCount(editor.user.id);
      const developerAudits = await auditCount(developer.user.id);
      process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = "1";
      let results: Awaited<ReturnType<typeof publishHomepageStudioButtons>>[] = [];
      try {
        results = await Promise.all([
          publishHomepageStudioButtons(onlyRequest(current), { readSession: async () => editor }),
          publishHomepageStudioButtons(onlyRequest(current), { readSession: async () => developer }),
        ]);
      } finally {
        restoreFlag(HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV, originalFlags.buttons);
      }
      assert.equal(results.filter((result) => result.ok).length, 1);
      assert.equal(results.filter((result) => !result.ok && result.code === "CONFLICT").length, 1);
      const after = await tokens();
      assert.equal(after.expectedGeneration, current.expectedGeneration + 1);
      assert.equal(after.expectedCanonicalEpoch, current.expectedCanonicalEpoch + 1);
      const links = await probe.externalLink.findMany({ select: { id: true } });
      assert.deepEqual(links.map((row) => row.id), ["h6f-race"]);
      assert.equal(
        (await auditCount(editor.user.id)) -
          editorAudits +
          ((await auditCount(developer.user.id)) - developerAudits),
        1,
      );
    });
  },
);
