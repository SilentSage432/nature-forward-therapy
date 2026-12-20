/**
 * NFT-STUDIO-009-H6-D — buttons publication writer on disposable PostgreSQL.
 * Both DATABASE_URL and DIRECT_URL must be 127.0.0.1:5432/nft_h53_integration_test.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, describe, it } from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import {
  BUTTONS_PUBLICATION_AUDIT_ACTION,
  ButtonsPublicationFaultStop,
  commitButtonsPublication,
  type ButtonsPublicationFaultPoint,
  type ButtonsPublicationResult,
} from "@/lib/homepage-studio/buttons-publication-writer";
import { HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY } from "@/lib/homepage-studio/canonical-epoch";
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
const actor = { id: "h6d-writer", email: "h6d@example.test" };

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
let service: typeof import("@/lib/homepage-studio/service");
let createdWorkspace = false;
let epochAtStart = 0;
let epochUpdatedAt: Date | null = null;
let linkCountAtStart = 0;
let placementCountAtStart = 0;
let initialPublishedRevision = 0;
let initialLastPublished: Prisma.JsonValue | null = null;
const preserved = new Map<string, string>();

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

function destination(id: string, enabledFlag = true) {
  return {
    id,
    url: `https://example.com/${id}`,
    purpose: "resource" as const,
    enabled: enabledFlag,
  };
}

function placement(
  id: string,
  linkId: string,
  surface: "hero" | "contact" | "article",
  extras: { visible?: boolean; sortOrder?: number; emphasis?: "primary" | "secondary"; label?: string } = {},
) {
  return {
    id,
    linkId,
    surface,
    label: extras.label ?? id,
    sortOrder: extras.sortOrder ?? 0,
    visible: extras.visible ?? true,
    emphasis: extras.emphasis ?? "secondary",
  };
}

const single = document({
  destinations: [destination("h6d-one")],
  placements: [placement("h6d-one-hero", "h6d-one", "hero", { emphasis: "primary", label: "Open" })],
});

const second = document({
  destinations: [destination("h6d-two")],
  placements: [placement("h6d-two-hero", "h6d-two", "hero", { emphasis: "primary", label: "Next" })],
});

const empty = document({ destinations: [], placements: [] });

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
  return { ...row, epoch: epoch.epoch };
}

async function store(draft: unknown) {
  await probe.homepageStudioState.update({
    where: { key: HOMEPAGE_STUDIO_STATE_KEY },
    data: { draftJson: draft as Prisma.InputJsonValue },
  });
}

async function publish(
  draft: unknown,
  fault?: ButtonsPublicationFaultPoint,
): Promise<ButtonsPublicationResult> {
  await store(draft);
  const current = await tokens();
  return commitButtonsPublication(
    {
      actor,
      workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
      expectedDraftRevision: current.draftRevision,
      expectedCanonicalEpoch: current.epoch,
      expectedGeneration: current.buttonPublicationGeneration,
    },
    fault ? { fault } : undefined,
  );
}

async function linkIds() {
  const destinations = await probe.externalLink.findMany({
    orderBy: { id: "asc" },
    select: { id: true, enabled: true },
  });
  const placements = await probe.externalLinkPlacement.findMany({
    orderBy: { id: "asc" },
    select: { id: true, linkId: true, visible: true, surface: true },
  });
  return { destinations, placements };
}

async function auditCount(): Promise<number> {
  return probe.auditLog.count({
    where: { userId: actor.id, action: BUTTONS_PUBLICATION_AUDIT_ACTION },
  });
}

function succeeded(result: ButtonsPublicationResult) {
  if (!result.ok) throw new Error(`${result.code} ${result.message}`);
  return result;
}

describe(
  "H6-D buttons publication writer (disposable local PostgreSQL)",
  { skip: !enabled, concurrency: 1 },
  () => {
    before(async () => {
      assertStudioSuiteDatabaseEnvironment({ DATABASE_URL: databaseUrl, DIRECT_URL: directUrl });
      const live = psql(
        "SELECT current_database() || '|' || inet_server_addr()::text || '|' || inet_server_port()",
      );
      assert.match(live, new RegExp(`^${STUDIO_SUITE_DATABASE_NAME}\\|127\\.0\\.0\\.1/\\d+\\|5432$`));
      probe = new PrismaClient({ datasourceUrl: databaseUrl });
      service = await import("@/lib/homepage-studio/service");
      const epoch = await probe.homepageCanonicalEpoch.findUniqueOrThrow({ where: { key: "default" } });
      epochAtStart = epoch.epoch;
      epochUpdatedAt = epoch.updatedAt;
      linkCountAtStart = await probe.externalLink.count();
      placementCountAtStart = await probe.externalLinkPlacement.count();
      for (const table of [
        "PractitionerProfile",
        "SiteDesignState",
        "Specialty",
        "Insurance",
        "PracticeDetail",
        "BlogPost",
        "BookshelfItem",
        "AnnouncementBanner",
      ]) {
        const rows = await probe.$queryRawUnsafe<{ hash: string }[]>(
          `SELECT md5(COALESCE(string_agg("id" || ':' || "updatedAt"::text, ',' ORDER BY "id"), '')) AS hash FROM public."${table}"`,
        );
        preserved.set(table, rows[0]?.hash ?? "");
      }
      const versions = await probe.$queryRawUnsafe<{ hash: string }[]>(
        `SELECT md5(COALESCE(string_agg("id" || ':' || "createdAt"::text, ',' ORDER BY "id"), '')) AS hash FROM public."SiteDesignVersion"`,
      );
      preserved.set("SiteDesignVersion", versions[0]?.hash ?? "");
      const existing = await probe.homepageStudioState.findUnique({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      if (!existing) {
        const ensured = await service.ensureHomepageStudioWorkspace(actor);
        assert.equal(ensured.ok, true, ensured.ok ? "" : ensured.message);
        createdWorkspace = true;
      }
      const workspace = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        select: { publishedRevision: true, lastPublishedDocumentJson: true },
      });
      initialPublishedRevision = workspace.publishedRevision;
      initialLastPublished = workspace.lastPublishedDocumentJson;
    });

    after(async () => {
      if (!probe) return;
      await probe.auditLog.deleteMany({ where: { userId: actor.id } });
      if (linkCountAtStart === 0 && placementCountAtStart === 0) {
        await probe.externalLinkPlacement.deleteMany({});
        await probe.externalLink.deleteMany({});
      }
      if (createdWorkspace) {
        await probe.homepageStudioState.deleteMany({ where: { key: HOMEPAGE_STUDIO_STATE_KEY } });
      }
      if (epochUpdatedAt) {
        await probe.$executeRaw`
          UPDATE public."HomepageCanonicalEpoch"
          SET "epoch" = ${epochAtStart}, "updatedAt" = ${epochUpdatedAt}
          WHERE "key" = 'default'
        `;
      }
      await probe.$disconnect();
    });

    it("A and B. first and subsequent publications replace the snapshot and advance once each", async () => {
      const start = await tokens();
      const first = succeeded(await publish(single));
      assert.equal(first.generation, start.buttonPublicationGeneration + 1);
      assert.equal(first.canonicalEpoch, start.epoch + 1);
      assert.equal(first.destinationCount, 1);
      let links = await linkIds();
      assert.deepEqual(links.destinations.map((row) => row.id), ["h6d-one"]);
      assert.deepEqual(links.placements.map((row) => row.id), ["h6d-one-hero"]);

      const next = succeeded(await publish(second));
      assert.equal(next.generation, first.generation + 1);
      assert.equal(next.canonicalEpoch, first.canonicalEpoch + 1);
      links = await linkIds();
      assert.deepEqual(links.destinations.map((row) => row.id), ["h6d-two"]);
      assert.deepEqual(links.placements.map((row) => row.linkId), ["h6d-two"]);
      assert.equal((await tokens()).publishedRevision, start.publishedRevision);
      assert.deepEqual((await tokens()).lastPublishedDocumentJson, start.lastPublishedDocumentJson);
    });

    it("C. an empty draft still advances generation and epoch", async () => {
      const start = await tokens();
      const result = succeeded(await publish(empty));
      assert.equal(result.destinationCount, 0);
      assert.equal(result.placementCount, 0);
      assert.equal(result.generation, start.buttonPublicationGeneration + 1);
      assert.equal(result.canonicalEpoch, start.epoch + 1);
      assert.equal(await probe.externalLink.count(), 0);
      assert.equal(await probe.externalLinkPlacement.count(), 0);
    });

    it("D. keeps a hidden placement in the committed snapshot", async () => {
      const result = succeeded(
        await publish(
          document({
            destinations: [destination("h6d-hidden")],
            placements: [
              placement("h6d-hidden-hero", "h6d-hidden", "hero", {
                visible: false,
                emphasis: "primary",
                label: "Hidden",
              }),
            ],
          }),
        ),
      );
      assert.equal(result.placementCount, 1);
      const links = await linkIds();
      assert.equal(links.placements[0]?.visible, false);
    });

    it("E. keeps a disabled destination in the committed snapshot", async () => {
      const result = succeeded(
        await publish(
          document({
            destinations: [destination("h6d-disabled", false)],
            placements: [
              placement("h6d-disabled-hero", "h6d-disabled", "hero", {
                emphasis: "primary",
                label: "Disabled",
              }),
            ],
          }),
        ),
      );
      assert.equal(result.destinationCount, 1);
      const links = await linkIds();
      assert.equal(links.destinations[0]?.enabled, false);
    });

    it("F. stores one shared destination for two placements", async () => {
      const result = succeeded(
        await publish(
          document({
            destinations: [destination("h6d-shared")],
            placements: [
              placement("h6d-shared-hero", "h6d-shared", "hero", { emphasis: "primary", label: "Hero" }),
              placement("h6d-shared-contact", "h6d-shared", "contact", { label: "Contact" }),
            ],
          }),
        ),
      );
      assert.equal(result.destinationCount, 1);
      assert.equal(result.placementCount, 2);
      const links = await linkIds();
      assert.deepEqual(
        links.placements.map((row) => row.linkId),
        ["h6d-shared", "h6d-shared"],
      );
    });

    it("G, H, and I. stale revision, generation, and epoch write nothing", async () => {
      await store(single);
      const start = await tokens();
      const audits = await auditCount();
      const revision = await commitButtonsPublication({
        actor,
        workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
        expectedDraftRevision: start.draftRevision + 1,
        expectedCanonicalEpoch: start.epoch,
        expectedGeneration: start.buttonPublicationGeneration,
      });
      assert.equal(revision.ok, false);
      if (!revision.ok) assert.equal(revision.code, "STALE_REVISION");

      const generation = await commitButtonsPublication({
        actor,
        workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
        expectedDraftRevision: start.draftRevision,
        expectedCanonicalEpoch: start.epoch,
        expectedGeneration: start.buttonPublicationGeneration + 1,
      });
      assert.equal(generation.ok, false);
      if (!generation.ok) assert.equal(generation.code, "STALE_GENERATION");

      const epoch = await commitButtonsPublication({
        actor,
        workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
        expectedDraftRevision: start.draftRevision,
        expectedCanonicalEpoch: start.epoch + 1,
        expectedGeneration: start.buttonPublicationGeneration,
      });
      assert.equal(epoch.ok, false);
      if (!epoch.ok) assert.equal(epoch.code, "STALE_EPOCH");

      const afterTokens = await tokens();
      assert.equal(afterTokens.buttonPublicationGeneration, start.buttonPublicationGeneration);
      assert.equal(afterTokens.epoch, start.epoch);
      assert.equal(await auditCount(), audits);
    });

    it("J. a missing workspace is not generation 0 and writes nothing", async () => {
      const row = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const start = await tokens();
      await probe.homepageStudioState.delete({ where: { id: row.id } });
      try {
        const result = await commitButtonsPublication({
          actor,
          workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
          expectedDraftRevision: row.draftRevision,
          expectedCanonicalEpoch: start.epoch,
          expectedGeneration: row.buttonPublicationGeneration,
        });
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.code, "WORKSPACE_MISSING");
        assert.equal(await probe.homepageCanonicalEpoch.findUniqueOrThrow({ where: { key: "default" } }).then((item) => item.epoch), start.epoch);
      } finally {
        await probe.homepageStudioState.create({
          data: {
            id: row.id,
            key: row.key,
            draftJson: row.draftJson as Prisma.InputJsonValue,
            draftRevision: row.draftRevision,
            publishedRevision: row.publishedRevision,
            baselineCanonicalEpoch: row.baselineCanonicalEpoch,
            baselineContentFingerprint: row.baselineContentFingerprint,
            lastPublishedDocumentJson:
              row.lastPublishedDocumentJson === null
                ? Prisma.DbNull
                : (row.lastPublishedDocumentJson as Prisma.InputJsonValue),
            buttonPublicationGeneration: row.buttonPublicationGeneration,
            draftUpdatedAt: row.draftUpdatedAt,
            draftUpdatedById: row.draftUpdatedById,
            draftUpdatedByEmail: row.draftUpdatedByEmail,
            publishedAt: row.publishedAt,
            publishedById: row.publishedById,
            publishedByEmail: row.publishedByEmail,
          },
        });
      }
    });

    it("K. an invalid stored draft is rejected without repair", async () => {
      const start = await tokens();
      await store({ schemaVersion: 1 });
      const result = await commitButtonsPublication({
        actor,
        workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
        expectedDraftRevision: start.draftRevision,
        expectedCanonicalEpoch: start.epoch,
        expectedGeneration: start.buttonPublicationGeneration,
      });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "INVALID_DRAFT");
      const afterTokens = await tokens();
      assert.equal(afterTokens.buttonPublicationGeneration, start.buttonPublicationGeneration);
      assert.equal(afterTokens.epoch, start.epoch);
    });

    it("L through P. injected faults roll back links, generation, epoch, and audit", async () => {
      const committed = succeeded(await publish(single));
      const points: ButtonsPublicationFaultPoint[] = [
        "after-placements-deleted",
        "after-destinations-deleted",
        "during-insertion",
        "before-generation",
        "before-epoch",
        "before-audit",
      ];
      for (const point of points) {
        const beforeLinks = await linkIds();
        const beforeTokens = await tokens();
        const beforeAudits = await auditCount();
        await assert.rejects(
          () =>
            publish(
              document({
                destinations: [destination("h6d-fault-a"), destination("h6d-fault-b")],
                placements: [
                  placement("h6d-fault-a-hero", "h6d-fault-a", "hero", { emphasis: "primary", label: "A" }),
                  placement("h6d-fault-b-hero", "h6d-fault-b", "hero", { sortOrder: 1, label: "B" }),
                ],
              }),
              point,
            ),
          ButtonsPublicationFaultStop,
        );
        assert.deepEqual(await linkIds(), beforeLinks);
        const afterTokens = await tokens();
        assert.equal(afterTokens.buttonPublicationGeneration, beforeTokens.buttonPublicationGeneration);
        assert.equal(afterTokens.epoch, beforeTokens.epoch);
        assert.equal(await auditCount(), beforeAudits);
      }
      assert.equal((await tokens()).buttonPublicationGeneration, committed.generation);
    });

    it("Q, R, S, and T. one lock lets one publication advance generation and epoch", async () => {
      await store(single);
      const start = await tokens();
      const input = {
        actor,
        workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
        expectedDraftRevision: start.draftRevision,
        expectedCanonicalEpoch: start.epoch,
        expectedGeneration: start.buttonPublicationGeneration,
      };
      const results = await Promise.all([
        commitButtonsPublication(input),
        commitButtonsPublication(input),
      ]);
      assert.equal(results.filter((result) => result.ok).length, 1);
      const loser = results.find((result) => !result.ok);
      assert.ok(loser && !loser.ok);
      assert.match(loser.code, /STALE_GENERATION|STALE_EPOCH|STALE_REVISION/);
      const afterTokens = await tokens();
      assert.equal(afterTokens.buttonPublicationGeneration, start.buttonPublicationGeneration + 1);
      assert.equal(afterTokens.epoch, start.epoch + 1);
    });

    it("U. generation overflow is rejected before mutation", async () => {
      await store(single);
      const start = await tokens();
      await probe.$executeRaw`
        UPDATE public."HomepageStudioState"
        SET "buttonPublicationGeneration" = 2147483647
        WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
      `;
      try {
        const result = await commitButtonsPublication({
          actor,
          workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
          expectedDraftRevision: start.draftRevision,
          expectedCanonicalEpoch: start.epoch,
          expectedGeneration: 2147483647,
        });
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.code, "GENERATION_OVERFLOW");
        assert.equal(await probe.homepageCanonicalEpoch.findUniqueOrThrow({ where: { key: "default" } }).then((row) => row.epoch), start.epoch);
      } finally {
        await probe.$executeRaw`
          UPDATE public."HomepageStudioState"
          SET "buttonPublicationGeneration" = ${start.buttonPublicationGeneration}
          WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
        `;
      }
    });

    it("V, W, X, and Y. CMS, SiteDesign, articles, and full-document fields stay put", async () => {
      for (const [table, hash] of preserved) {
        const stamp = table === "SiteDesignVersion" ? "createdAt" : "updatedAt";
        const rows = await probe.$queryRawUnsafe<{ hash: string }[]>(
          `SELECT md5(COALESCE(string_agg("id" || ':' || "${stamp}"::text, ',' ORDER BY "id"), '')) AS hash FROM public."${table}"`,
        );
        assert.equal(rows[0]?.hash, hash, table);
      }
      const row = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        select: { publishedRevision: true, lastPublishedDocumentJson: true },
      });
      assert.equal(row.publishedRevision, initialPublishedRevision);
      assert.deepEqual(row.lastPublishedDocumentJson, initialLastPublished);
    });

    it("Z and AA. audit commits with the publication, and a stale retry does not replay it", async () => {
      const result = succeeded(await publish(single));
      const audit = await probe.auditLog.findFirstOrThrow({
        where: {
          userId: actor.id,
          action: BUTTONS_PUBLICATION_AUDIT_ACTION,
          entityId: HOMEPAGE_STUDIO_STATE_KEY,
        },
        orderBy: { createdAt: "desc" },
      });
      const previous = JSON.parse(audit.previousState ?? "{}") as {
        generation: number;
        canonicalEpoch: number;
        draftRevision: number;
      };
      const next = JSON.parse(audit.newState ?? "{}") as {
        outcome: string;
        generation: number;
        canonicalEpoch: number;
        destinationCount: number;
      };
      assert.equal(previous.generation, result.previousGeneration);
      assert.equal(previous.canonicalEpoch, result.previousCanonicalEpoch);
      assert.equal(next.generation, result.generation);
      assert.equal(next.canonicalEpoch, result.canonicalEpoch);
      assert.equal(next.outcome, "committed");
      assert.equal(next.destinationCount, 1);
      assert.equal(audit.previousState?.includes("http"), false);
      assert.equal(audit.newState?.includes("http"), false);
      assert.ok(audit.createdAt instanceof Date);

      const replay = await commitButtonsPublication({
        actor,
        workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
        expectedDraftRevision: result.draftRevision,
        expectedCanonicalEpoch: result.previousCanonicalEpoch,
        expectedGeneration: result.previousGeneration,
      });
      assert.equal(replay.ok, false);
      if (!replay.ok) assert.match(replay.code, /STALE_/);
      const afterReplay = await tokens();
      assert.equal(afterReplay.buttonPublicationGeneration, result.generation);
      assert.equal(afterReplay.epoch, result.canonicalEpoch);
    });

    it("AB. a failed replacement does not commit a mix of old and new links", async () => {
      succeeded(await publish(single));
      const beforeLinks = await linkIds();
      await assert.rejects(
        () =>
          publish(
            document({
              destinations: [destination("h6d-new-a"), destination("h6d-new-b")],
              placements: [
                placement("h6d-new-a-hero", "h6d-new-a", "hero", { emphasis: "primary", label: "A" }),
                placement("h6d-new-b-contact", "h6d-new-b", "contact", { label: "B" }),
              ],
            }),
            "during-insertion",
          ),
        ButtonsPublicationFaultStop,
      );
      assert.deepEqual(await linkIds(), beforeLinks);
      assert.deepEqual((await linkIds()).destinations.map((row) => row.id), ["h6d-one"]);
    });

    it("AC. a second connection reads the committed generation and links", async () => {
      const result = succeeded(await publish(single));
      await probe.$disconnect();
      const second = new PrismaClient({ datasourceUrl: databaseUrl });
      try {
        const row = await second.homepageStudioState.findUniqueOrThrow({
          where: { key: HOMEPAGE_STUDIO_STATE_KEY },
          select: { buttonPublicationGeneration: true },
        });
        const links = await second.externalLink.findMany({ select: { id: true } });
        assert.equal(row.buttonPublicationGeneration, result.generation);
        assert.deepEqual(links.map((item) => item.id), ["h6d-one"]);
      } finally {
        await second.$disconnect();
        probe = new PrismaClient({ datasourceUrl: databaseUrl });
      }
    });

    it("AD. Prisma holds the transaction advisory lock on the direct session", async () => {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let markReady: () => void = () => {};
      const ready = new Promise<void>((resolve) => {
        markReady = resolve;
      });
      let isolation = "";
      const holder = probe.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY})`;
        const rows = await tx.$queryRaw<Array<{ transaction_isolation: string }>>`
          SELECT current_setting('transaction_isolation') AS transaction_isolation
        `;
        isolation = rows[0]?.transaction_isolation ?? "";
        const identity = await tx.$queryRaw<Array<{ db: string; port: number }>>`
          SELECT current_database() AS db, inet_server_port() AS port
        `;
        assert.equal(identity[0]?.db, STUDIO_SUITE_DATABASE_NAME);
        assert.equal(Number(identity[0]?.port), 5432);
        markReady();
        await gate;
      });
      await ready;
      const other = new PrismaClient({ datasourceUrl: databaseUrl });
      try {
        const blocked = await other.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(${HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY}) AS locked
        `;
        assert.equal(blocked[0]?.locked, false);
        assert.match(isolation, /read committed/i);
      } finally {
        release();
        await holder;
        const free = await other.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(${HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY}) AS locked
        `;
        assert.equal(free[0]?.locked, true);
        await other.$disconnect();
      }
    });
  },
);
