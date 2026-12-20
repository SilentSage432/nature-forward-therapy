/**
 * NFT-STUDIO-009-H6-E — published button reader on disposable PostgreSQL.
 * Both DATABASE_URL and DIRECT_URL must be 127.0.0.1:5432/nft_h53_integration_test.
 * The reader is only called. Fixture setup writes, then the cleanup hook
 * restores the workspace, link rows, profile, and canonical epoch.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { readExternalLinkUrl } from "@/lib/external-links";
import {
  interpretPublishedButtonSnapshot,
  readPublishedButtons,
  type PublishedButtonsRead,
} from "@/lib/homepage-studio/published-buttons";
import {
  STUDIO_SUITE_DATABASE_NAME,
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";

const databaseUrl = process.env.DATABASE_URL?.trim() || "";
const directUrl = process.env.DIRECT_URL?.trim() || "";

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
let reader: PrismaClient;
let createdWorkspace = false;
let setupComplete = false;
let generationAtStart = 0;
let epochAtStart = 0;
let epochUpdatedAtText = "";
let profileUpdatedAtText = "";
let linkCountAtStart = 0;
let placementCountAtStart = 0;
let profileAtStart: {
  id: string;
  headwayUrl: string;
  psychologyTodayUrl: string;
  updatedAt: Date;
} | null = null;
const preserved = new Map<string, string>();

class RollbackSignal extends Error {
  constructor() {
    super("H6E_ROLLBACK");
    this.name = "RollbackSignal";
  }
}

function psql(sql: string): string {
  const env = { ...process.env };
  for (const key of ["PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD"]) delete env[key];
  return execFileSync("psql", [databaseUrl, "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    encoding: "utf8",
    env,
  }).trim();
}

function ready(result: PublishedButtonsRead) {
  if (result.status !== "ready") throw new Error(result.reason);
  return result;
}

function labels(result: PublishedButtonsRead): string[] {
  if (result.status !== "ready") return [];
  return result.surfaces.flatMap((surface) => surface.buttons.map((button) => button.label));
}

function legacyLabels(headway: string | null, psychologyToday: string | null): string[] {
  const headwayHref = readExternalLinkUrl(headway);
  const psychologyHref = readExternalLinkUrl(psychologyToday);
  const result: string[] = [];
  if (headwayHref) result.push("Book via Headway");
  if (psychologyHref) result.push("View Psychology Today Profile");
  if (psychologyHref) result.push("Psychology Today");
  if (headwayHref) result.push("Headway");
  if (headwayHref) result.push("Book a Consultation on Headway");
  return result;
}

async function generation(): Promise<number> {
  const row = await probe.homepageStudioState.findUniqueOrThrow({
    where: { key: HOMEPAGE_STUDIO_STATE_KEY },
    select: { buttonPublicationGeneration: true },
  });
  return row.buttonPublicationGeneration;
}

async function epoch(): Promise<number> {
  const row = await probe.homepageCanonicalEpoch.findUniqueOrThrow({
    where: { key: "default" },
    select: { epoch: true },
  });
  return row.epoch;
}

async function commitFixture(
  nextGeneration: number,
  destinations: { id: string; url: string; enabled?: boolean }[],
  placements: {
    id: string;
    linkId: string;
    surface: "hero" | "contact" | "article";
    label: string;
    sortOrder: number;
    visible?: boolean;
    emphasis?: "primary" | "secondary";
  }[],
) {
  await probe.$transaction(async (tx) => {
    await tx.externalLinkPlacement.deleteMany({});
    await tx.externalLink.deleteMany({});
    for (const destination of destinations) {
      await tx.externalLink.create({
        data: {
          id: destination.id,
          url: destination.url,
          purpose: "resource",
          enabled: destination.enabled ?? true,
        },
      });
    }
    for (const placement of placements) {
      await tx.externalLinkPlacement.create({
        data: {
          id: placement.id,
          linkId: placement.linkId,
          surface: placement.surface,
          label: placement.label,
          sortOrder: placement.sortOrder,
          visible: placement.visible ?? true,
          emphasis: placement.emphasis ?? "secondary",
        },
      });
    }
    await tx.$executeRaw`
      UPDATE public."HomepageStudioState"
      SET "buttonPublicationGeneration" = ${nextGeneration}
      WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
    `;
  });
}

function placement(
  id: string,
  linkId: string,
  surface: "hero" | "contact" | "article",
  label: string,
  sortOrder: number,
  extras: { visible?: boolean; emphasis?: "primary" | "secondary" } = {},
) {
  return {
    id,
    linkId,
    surface,
    label,
    sortOrder,
    visible: extras.visible,
    emphasis: extras.emphasis,
  };
}

async function expectRejection(run: () => Promise<unknown>) {
  await assert.rejects(run, (error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    return /invalid input value|violates|check constraint|23514|23503|23505|22P02/i.test(message);
  });
}

describe(
  "H6-E published button reader (disposable local PostgreSQL)",
  { skip: !enabled, concurrency: 1 },
  () => {
    before(async () => {
      assertStudioSuiteDatabaseEnvironment({ DATABASE_URL: databaseUrl, DIRECT_URL: directUrl });
      const live = psql(
        "SELECT current_database() || '|' || inet_server_addr()::text || '|' || inet_server_port()",
      );
      assert.match(live, new RegExp(`^${STUDIO_SUITE_DATABASE_NAME}\\|127\\.0\\.0\\.1/\\d+\\|5432$`));
      probe = new PrismaClient({ datasourceUrl: databaseUrl });
      reader = new PrismaClient({ datasourceUrl: databaseUrl });
      const epochRow = await probe.homepageCanonicalEpoch.findUniqueOrThrow({ where: { key: "default" } });
      epochAtStart = epochRow.epoch;
      const epochText = await probe.$queryRaw<{ updatedAt: string }[]>`
        SELECT "updatedAt"::text AS "updatedAt"
        FROM public."HomepageCanonicalEpoch"
        WHERE "key" = 'default'
      `;
      epochUpdatedAtText = epochText[0]?.updatedAt ?? "";
      linkCountAtStart = await probe.externalLink.count();
      placementCountAtStart = await probe.externalLinkPlacement.count();
      if (linkCountAtStart !== 0 || placementCountAtStart !== 0) {
        throw new Error("Refusing H6-E fixture: external link tables are not empty.");
      }
      const profile = await probe.practitionerProfile.findFirst({
        orderBy: { createdAt: "asc" },
        select: { id: true, headwayUrl: true, psychologyTodayUrl: true, updatedAt: true },
      });
      assert.ok(profile, "A profile row is required for the legacy read.");
      profileAtStart = profile;
      const profileText = await probe.$queryRaw<{ updatedAt: string }[]>`
        SELECT "updatedAt"::text AS "updatedAt"
        FROM public."PractitionerProfile"
        WHERE "id" = ${profile.id}
      `;
      profileUpdatedAtText = profileText[0]?.updatedAt ?? "";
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
        select: { buttonPublicationGeneration: true },
      });
      if (!existing) {
        await probe.homepageStudioState.create({
          data: {
            id: "h6e-workspace",
            key: HOMEPAGE_STUDIO_STATE_KEY,
            draftJson: {},
            baselineContentFingerprint: "c".repeat(64),
            buttonPublicationGeneration: 0,
          },
        });
        createdWorkspace = true;
        generationAtStart = 0;
      } else {
        generationAtStart = existing.buttonPublicationGeneration;
      }
      setupComplete = true;
    });

    after(async () => {
      if (!probe) return;
      try {
        if (!setupComplete) {
          if (createdWorkspace) {
            await probe.homepageStudioState.deleteMany({ where: { key: HOMEPAGE_STUDIO_STATE_KEY } });
          }
          return;
        }
        if (linkCountAtStart === 0 && placementCountAtStart === 0) {
          await probe.externalLinkPlacement.deleteMany({});
          await probe.externalLink.deleteMany({});
        }
        if (createdWorkspace) {
          await probe.homepageStudioState.deleteMany({ where: { key: HOMEPAGE_STUDIO_STATE_KEY } });
        } else {
          await probe.$executeRaw`
            UPDATE public."HomepageStudioState"
            SET "buttonPublicationGeneration" = ${generationAtStart}
            WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
          `;
        }
        if (profileAtStart) {
          const current = await probe.$queryRaw<
            { headwayUrl: string; psychologyTodayUrl: string; updatedAt: string }[]
          >`
            SELECT "headwayUrl", "psychologyTodayUrl", "updatedAt"::text AS "updatedAt"
            FROM public."PractitionerProfile"
            WHERE "id" = ${profileAtStart.id}
          `;
          const row = current[0];
          if (
            !row ||
            row.headwayUrl !== profileAtStart.headwayUrl ||
            row.psychologyTodayUrl !== profileAtStart.psychologyTodayUrl ||
            row.updatedAt !== profileUpdatedAtText
          ) {
            await probe.$executeRaw`
              UPDATE public."PractitionerProfile"
              SET "headwayUrl" = ${profileAtStart.headwayUrl},
                  "psychologyTodayUrl" = ${profileAtStart.psychologyTodayUrl},
                  "updatedAt" = CAST(${profileUpdatedAtText} AS timestamp)
              WHERE "id" = ${profileAtStart.id}
            `;
          }
        }
        const epochNow = await probe.$queryRaw<{ epoch: number; updatedAt: string }[]>`
          SELECT "epoch", "updatedAt"::text AS "updatedAt"
          FROM public."HomepageCanonicalEpoch"
          WHERE "key" = 'default'
        `;
        const epochRow = epochNow[0];
        if (!epochRow || epochRow.epoch !== epochAtStart || epochRow.updatedAt !== epochUpdatedAtText) {
          await probe.$executeRaw`
            UPDATE public."HomepageCanonicalEpoch"
            SET "epoch" = ${epochAtStart},
                "updatedAt" = CAST(${epochUpdatedAtText} AS timestamp)
            WHERE "key" = 'default'
          `;
        }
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
          assert.equal(rows[0]?.hash ?? "", preserved.get(table), table);
        }
        const versions = await probe.$queryRawUnsafe<{ hash: string }[]>(
          `SELECT md5(COALESCE(string_agg("id" || ':' || "createdAt"::text, ',' ORDER BY "id"), '')) AS hash FROM public."SiteDesignVersion"`,
        );
        assert.equal(versions[0]?.hash ?? "", preserved.get("SiteDesignVersion"), "SiteDesignVersion");
      } finally {
        await reader?.$disconnect();
        await probe.$disconnect();
      }
    });

    it("A. generation 0 selects legacy links and ignores stored studio rows", async () => {
      assert.ok(profileAtStart);
      await commitFixture(
        0,
        [{ id: "h6e-ignored", url: "https://example.com/h6e-studio-marker" }],
        [placement("h6e-ignored-hero", "h6e-ignored", "hero", "Studio only", 0, { emphasis: "primary" })],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.equal(result.source, "LEGACY");
      assert.equal(result.generation, 0);
      assert.deepEqual(
        labels(result),
        legacyLabels(profileAtStart.headwayUrl, profileAtStart.psychologyTodayUrl),
      );
      assert.equal(JSON.stringify(result).includes("h6e-studio-marker"), false);
      assert.equal(JSON.stringify(result).includes("Studio only"), false);
      const headway = readExternalLinkUrl(profileAtStart.headwayUrl);
      if (headway) assert.equal(result.surfaces[0]?.buttons[0]?.href, headway);
    });

    it("B. generation 1 selects studio links", async () => {
      await commitFixture(
        1,
        [{ id: "h6e-one", url: "https://example.com/h6e-one" }],
        [placement("h6e-one-hero", "h6e-one", "hero", "Studio one", 0, { emphasis: "primary" })],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.equal(result.source, "STUDIO");
      assert.equal(result.generation, 1);
      assert.deepEqual(labels(result), ["Studio one"]);
      assert.equal(result.surfaces[0]?.buttons[0]?.href, "https://example.com/h6e-one");
      assert.equal(JSON.stringify(result).includes("Book via Headway"), false);
    });

    it("C. generation 2 selects the latest committed studio links", async () => {
      await commitFixture(
        1,
        [{ id: "h6e-old", url: "https://example.com/h6e-old" }],
        [placement("h6e-old-hero", "h6e-old", "hero", "Old", 0, { emphasis: "primary" })],
      );
      assert.deepEqual(labels(ready(await readPublishedButtons(probe))), ["Old"]);
      await commitFixture(
        2,
        [{ id: "h6e-new", url: "https://example.com/h6e-new" }],
        [placement("h6e-new-hero", "h6e-new", "hero", "Latest", 0, { emphasis: "primary" })],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.equal(result.generation, 2);
      assert.deepEqual(labels(result), ["Latest"]);
      assert.equal(JSON.stringify(result).includes("Old"), false);
    });

    it("D and X. a positive generation with no rows stays empty", async () => {
      await commitFixture(4, [], []);
      const result = ready(await readPublishedButtons(probe));
      assert.equal(result.source, "STUDIO");
      assert.equal(result.generation, 4);
      assert.deepEqual(labels(result), []);
      assert.deepEqual(
        result.surfaces.map((surface) => [surface.surface, surface.renderable, surface.buttons.length]),
        [
          ["hero", true, 0],
          ["contact", true, 0],
          ["article", true, 0],
        ],
      );
      assert.deepEqual(result.diagnostics, []);
      assert.equal(JSON.stringify(result).includes("Book via Headway"), false);
      assert.equal(JSON.stringify(result).includes("Psychology Today"), false);
    });

    it("E. a missing workspace is unavailable and is not generation 0", async () => {
      await assert.rejects(
        () =>
          probe.$transaction(async (tx) => {
            await tx.homepageStudioState.deleteMany({ where: { key: HOMEPAGE_STUDIO_STATE_KEY } });
            const read = await readPublishedButtons(tx);
            assert.equal(read.status, "unavailable");
            if (read.status === "unavailable") assert.equal(read.reason, "workspace-missing");
            assert.equal(JSON.stringify(read).includes("Book via Headway"), false);
            throw new RollbackSignal();
          }),
        (error: unknown) => error instanceof RollbackSignal,
      );
      const restored = await readPublishedButtons(probe);
      assert.equal(restored.status, "ready");
    });

    it("F. an invalid generation fails closed and a rejected write leaves the committed read", async () => {
      await commitFixture(
        1,
        [{ id: "h6e-keep", url: "https://example.com/h6e-keep" }],
        [placement("h6e-keep-hero", "h6e-keep", "hero", "Keep", 0, { emphasis: "primary" })],
      );
      const beforeRead = await readPublishedButtons(probe);
      await expectRejection(
        () => probe.$executeRaw`
          UPDATE public."HomepageStudioState"
          SET "buttonPublicationGeneration" = -1
          WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
        `,
      );
      assert.equal(await generation(), 1);
      assert.deepEqual(await readPublishedButtons(probe), beforeRead);
      for (const value of [-1, 1.5, 2_147_483_648]) {
        const invalid = interpretPublishedButtonSnapshot({
          workspaceCount: 1,
          generation: value,
          profileCount: 1,
          headwayUrl: "https://example.com/headway",
          psychologyTodayUrl: "https://example.com/psychology-today",
          destinations: [],
          placements: [],
        });
        assert.equal(invalid.status, "unavailable");
        if (invalid.status === "unavailable") assert.equal(invalid.reason, "generation-invalid");
      }
    });

    it("G. an invalid legacy URL is omitted and the profile write rolls back", async () => {
      assert.ok(profileAtStart);
      await commitFixture(0, [], []);
      await assert.rejects(
        () =>
          probe.$transaction(async (tx) => {
            await tx.practitionerProfile.update({
              where: { id: profileAtStart!.id },
              data: { headwayUrl: "not a url" },
            });
            const read = ready(await readPublishedButtons(tx));
            assert.equal(read.source, "LEGACY");
            assert.equal(labels(read).includes("Book via Headway"), false);
            assert.equal(labels(read).includes("Book a Consultation on Headway"), false);
            assert.equal(JSON.stringify(read).includes("not a url"), false);
            if (readExternalLinkUrl(profileAtStart!.psychologyTodayUrl)) {
              assert.equal(labels(read).includes("Psychology Today"), true);
            }
            throw new RollbackSignal();
          }),
        (error: unknown) => error instanceof RollbackSignal,
      );
      await assert.rejects(
        () =>
          probe.$transaction(async (tx) => {
            await tx.practitionerProfile.update({
              where: { id: profileAtStart!.id },
              data: { psychologyTodayUrl: "" },
            });
            const read = ready(await readPublishedButtons(tx));
            assert.equal(read.source, "LEGACY");
            assert.equal(labels(read).includes("Psychology Today"), false);
            assert.equal(labels(read).includes("View Psychology Today Profile"), false);
            throw new RollbackSignal();
          }),
        (error: unknown) => error instanceof RollbackSignal,
      );
      const current = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: profileAtStart.id },
        select: { headwayUrl: true, psychologyTodayUrl: true, updatedAt: true },
      });
      assert.equal(current.headwayUrl, profileAtStart.headwayUrl);
      assert.equal(current.psychologyTodayUrl, profileAtStart.psychologyTodayUrl);
      assert.equal(current.updatedAt.getTime(), profileAtStart.updatedAt.getTime());
    });

    it("H. an invalid published URL is omitted without a legacy fallback", async () => {
      await commitFixture(
        3,
        [
          { id: "h6e-bad-url", url: "http://example.com:99999" },
          { id: "h6e-good-url", url: "https://example.com/h6e-good" },
        ],
        [
          placement("h6e-bad-url-hero", "h6e-bad-url", "hero", "Broken", 0, { emphasis: "primary" }),
          placement("h6e-good-url-hero", "h6e-good-url", "hero", "Sound", 1, { emphasis: "secondary" }),
        ],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.equal(result.source, "STUDIO");
      assert.deepEqual(labels(result), ["Sound"]);
      assert.deepEqual(result.diagnostics, ["INVALID_URL"]);
      assert.equal(JSON.stringify(result).includes("99999"), false);
      assert.equal(JSON.stringify(result).includes("Book via Headway"), false);
    });

    it("I. a hidden placement is not rendered", async () => {
      await commitFixture(
        3,
        [{ id: "h6e-hide", url: "https://example.com/h6e-hide" }],
        [
          placement("h6e-hide-hero", "h6e-hide", "hero", "Hidden", 0, { visible: false, emphasis: "primary" }),
          placement("h6e-show-hero", "h6e-hide", "hero", "Shown", 1, { emphasis: "secondary" }),
        ],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.deepEqual(labels(result), ["Shown"]);
      assert.equal(result.surfaces[0]?.renderable, true);
      assert.deepEqual(result.diagnostics, []);
    });

    it("J. a disabled destination is not rendered on any surface", async () => {
      await commitFixture(
        3,
        [{ id: "h6e-off", url: "https://example.com/h6e-off", enabled: false }],
        [
          placement("h6e-off-hero", "h6e-off", "hero", "Off hero", 0, { emphasis: "primary" }),
          placement("h6e-off-contact", "h6e-off", "contact", "Off contact", 0, { emphasis: "primary" }),
        ],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.deepEqual(labels(result), []);
      assert.deepEqual(
        result.surfaces.map((surface) => surface.renderable),
        [true, true, true],
      );
      assert.equal(JSON.stringify(result).includes("Book via Headway"), false);
    });

    it("K and L. a shared destination repeats, and placement order is deterministic", async () => {
      await commitFixture(
        3,
        [{ id: "h6e-shared", url: "https://example.com/h6e-shared" }],
        [
          placement("h6e-shared-late", "h6e-shared", "hero", "Later", 2, { emphasis: "secondary" }),
          placement("h6e-shared-early", "h6e-shared", "hero", "Earlier", 0, { emphasis: "primary" }),
          placement("h6e-shared-contact", "h6e-shared", "contact", "Shared", 0, { emphasis: "secondary" }),
        ],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.deepEqual(labels(result), ["Earlier", "Later", "Shared"]);
      assert.deepEqual(
        result.surfaces.map((surface) => surface.surface),
        ["hero", "contact", "article"],
      );
      assert.equal(result.surfaces[0]?.buttons[0]?.destinationId, "h6e-shared");
      assert.equal(result.surfaces[1]?.buttons[0]?.destinationId, "h6e-shared");
      assert.equal(result.surfaces[0]?.buttons[0]?.href, result.surfaces[1]?.buttons[0]?.href);
      assert.deepEqual(
        result.surfaces[0]?.buttons.map((button) => button.sortOrder),
        [0, 2],
      );
    });

    it("M. an empty hero surface stays empty", async () => {
      await commitFixture(
        3,
        [{ id: "h6e-contact-only", url: "https://example.com/h6e-contact-only" }],
        [placement("h6e-contact-only", "h6e-contact-only", "contact", "Contact only", 0, { emphasis: "primary" })],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.deepEqual(result.surfaces[0]?.buttons, []);
      assert.equal(result.surfaces[0]?.renderable, true);
      assert.deepEqual(labels(result), ["Contact only"]);
    });

    it("N. an empty contact surface stays empty", async () => {
      await commitFixture(
        3,
        [{ id: "h6e-hero-only", url: "https://example.com/h6e-hero-only" }],
        [placement("h6e-hero-only", "h6e-hero-only", "hero", "Hero only", 0, { emphasis: "primary" })],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.deepEqual(result.surfaces[1]?.buttons, []);
      assert.equal(result.surfaces[1]?.renderable, true);
      assert.deepEqual(labels(result), ["Hero only"]);
    });

    it("O. an empty article surface stays empty", async () => {
      await commitFixture(
        3,
        [{ id: "h6e-no-article", url: "https://example.com/h6e-no-article" }],
        [placement("h6e-no-article", "h6e-no-article", "hero", "No article", 0, { emphasis: "primary" })],
      );
      const result = ready(await readPublishedButtons(probe));
      assert.deepEqual(result.surfaces[2]?.buttons, []);
      assert.equal(result.surfaces[2]?.renderable, true);
      assert.equal(result.source, "STUDIO");
    });

    it("P. a missing destination cannot be stored, and the interpreter omits one", async () => {
      await commitFixture(
        3,
        [{ id: "h6e-anchor", url: "https://example.com/h6e-anchor" }],
        [placement("h6e-anchor-hero", "h6e-anchor", "hero", "Anchor", 0, { emphasis: "primary" })],
      );
      const beforeRead = await readPublishedButtons(probe);
      await expectRejection(
        () => probe.$executeRaw`
          INSERT INTO public."ExternalLinkPlacement"
            ("id", "linkId", "surface", "label", "sortOrder", "visible", "emphasis", "createdAt", "updatedAt")
          VALUES
            ('h6e-dangling', 'h6e-missing-destination', 'hero'::"ExternalLinkSurface", 'Dangling', 1, true, 'secondary'::"ExternalLinkEmphasis", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `,
      );
      assert.deepEqual(await readPublishedButtons(probe), beforeRead);
      const interpreted = ready(
        interpretPublishedButtonSnapshot({
          workspaceCount: 1,
          generation: 3,
          profileCount: 1,
          headwayUrl: null,
          psychologyTodayUrl: null,
          destinations: [{ id: "kept", url: "https://example.com/kept", enabled: true }],
          placements: [
            {
              id: "dangling",
              linkId: "missing",
              surface: "hero",
              label: "Dangling",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
          ],
        }),
      );
      assert.deepEqual(labels(interpreted), []);
      assert.deepEqual(interpreted.diagnostics, ["MISSING_DESTINATION"]);
      assert.equal(interpreted.source, "STUDIO");
    });

    it("Q. an invalid emphasis cannot be stored, and the interpreter omits it", async () => {
      const beforeRead = await readPublishedButtons(probe);
      await expectRejection(
        () => probe.$executeRaw`
          INSERT INTO public."ExternalLinkPlacement"
            ("id", "linkId", "surface", "label", "sortOrder", "visible", "emphasis", "createdAt", "updatedAt")
          VALUES
            ('h6e-tertiary', 'h6e-anchor', 'hero'::"ExternalLinkSurface", 'Tertiary', 4, true, 'tertiary'::"ExternalLinkEmphasis", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `,
      );
      assert.deepEqual(await readPublishedButtons(probe), beforeRead);
      const interpreted = ready(
        interpretPublishedButtonSnapshot({
          workspaceCount: 1,
          generation: 3,
          profileCount: 1,
          headwayUrl: "https://example.com/headway",
          psychologyTodayUrl: "https://example.com/psychology-today",
          destinations: [{ id: "odd", url: "https://example.com/odd", enabled: true }],
          placements: [
            {
              id: "odd",
              linkId: "odd",
              surface: "hero",
              label: "Odd",
              sortOrder: 0,
              visible: true,
              emphasis: "tertiary",
            },
          ],
        }),
      );
      assert.deepEqual(labels(interpreted), []);
      assert.deepEqual(interpreted.diagnostics, ["INVALID_EMPHASIS"]);
      assert.equal(JSON.stringify(interpreted).includes("Book via Headway"), false);
    });

    it("R. an invalid surface cannot be stored, and the interpreter omits it", async () => {
      const beforeRead = await readPublishedButtons(probe);
      await expectRejection(
        () => probe.$executeRaw`
          INSERT INTO public."ExternalLinkPlacement"
            ("id", "linkId", "surface", "label", "sortOrder", "visible", "emphasis", "createdAt", "updatedAt")
          VALUES
            ('h6e-footer', 'h6e-anchor', 'footer'::"ExternalLinkSurface", 'Footer', 5, true, 'primary'::"ExternalLinkEmphasis", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `,
      );
      assert.deepEqual(await readPublishedButtons(probe), beforeRead);
      const interpreted = ready(
        interpretPublishedButtonSnapshot({
          workspaceCount: 1,
          generation: 3,
          profileCount: 1,
          headwayUrl: null,
          psychologyTodayUrl: null,
          destinations: [{ id: "footer", url: "https://example.com/footer", enabled: true }],
          placements: [
            {
              id: "footer",
              linkId: "footer",
              surface: "footer",
              label: "Footer",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
          ],
        }),
      );
      assert.deepEqual(labels(interpreted), []);
      assert.deepEqual(interpreted.diagnostics, ["INVALID_SURFACE"]);
    });

    it("S. a published surface over its visible cap is not renderable", async () => {
      await commitFixture(
        3,
        [0, 1, 2, 3].map((index) => ({
          id: `h6e-cap-${index}`,
          url: `https://example.com/h6e-cap-${index}`,
        })),
        [0, 1, 2, 3].map((index) =>
          placement(`h6e-cap-hero-${index}`, `h6e-cap-${index}`, "hero", `Cap ${index}`, index, {
            emphasis: index === 0 ? "primary" : "secondary",
          }),
        ),
      );
      const result = ready(await readPublishedButtons(probe));
      assert.equal(result.source, "STUDIO");
      assert.equal(result.surfaces[0]?.renderable, false);
      assert.deepEqual(result.surfaces[0]?.buttons, []);
      assert.deepEqual(result.diagnostics, ["VISIBLE_CAP"]);
      assert.equal(result.surfaces[1]?.renderable, true);
      assert.equal(JSON.stringify(result).includes("h6e-cap-"), false);
      assert.equal(JSON.stringify(result).includes("Book via Headway"), false);
    });

    it("T. a reader sees the old snapshot or the new one, never a partial replacement", async () => {
      await commitFixture(
        1,
        [{ id: "h6e-committed", url: "https://example.com/h6e-committed" }],
        [placement("h6e-committed-hero", "h6e-committed", "hero", "Committed", 0, { emphasis: "primary" })],
      );
      const committed = ready(await readPublishedButtons(reader));
      let release: () => void = () => {};
      const hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      let opened: () => void = () => {};
      const started = new Promise<void>((resolve) => {
        opened = resolve;
      });
      const pending = probe
        .$transaction(
          async (tx) => {
            try {
              const isolation = await tx.$queryRaw<{ transaction_isolation: string }[]>`
                SELECT current_setting('transaction_isolation') AS transaction_isolation
              `;
              assert.equal(isolation[0]?.transaction_isolation, "read committed");
              await tx.externalLinkPlacement.deleteMany({});
              await tx.externalLink.deleteMany({});
              await tx.externalLink.create({
                data: {
                  id: "h6e-partial",
                  url: "https://example.com/h6e-partial",
                  purpose: "resource",
                  enabled: true,
                },
              });
              await tx.externalLinkPlacement.create({
                data: {
                  id: "h6e-partial-hero",
                  linkId: "h6e-partial",
                  surface: "hero",
                  label: "Partial",
                  sortOrder: 0,
                  visible: true,
                  emphasis: "primary",
                },
              });
              await tx.$executeRaw`
                UPDATE public."HomepageStudioState"
                SET "buttonPublicationGeneration" = 2
                WHERE "key" = ${HOMEPAGE_STUDIO_STATE_KEY}
              `;
            } finally {
              opened();
            }
            await hold;
            throw new RollbackSignal();
          },
          { maxWait: 15000, timeout: 20000 },
        )
        .catch((error: unknown) => error);

      await started;
      const during = ready(await readPublishedButtons(reader));
      const duringIds = await reader.externalLink.findMany({ select: { id: true }, orderBy: { id: "asc" } });
      assert.deepEqual(during, committed);
      assert.equal(during.generation, 1);
      assert.deepEqual(labels(during), ["Committed"]);
      assert.deepEqual(
        duringIds.map((row) => row.id),
        ["h6e-committed"],
      );
      release();
      const finished = await pending;
      assert.ok(finished instanceof RollbackSignal);
      assert.deepEqual(ready(await readPublishedButtons(reader)), committed);

      await commitFixture(2, [], []);
      const empty = ready(await readPublishedButtons(reader));
      assert.equal(empty.source, "STUDIO");
      assert.equal(empty.generation, 2);
      assert.deepEqual(labels(empty), []);
      assert.equal(await reader.externalLink.count(), 0);
      assert.equal(JSON.stringify(empty).includes("Committed"), false);
      assert.equal(JSON.stringify(empty).includes("Book via Headway"), false);
    });

    it("U and W. a read does not change generation, epoch, links, or the profile", async () => {
      const generationBefore = await generation();
      const epochBefore = await epoch();
      const linksBefore = await probe.externalLink.count();
      const placementsBefore = await probe.externalLinkPlacement.count();
      assert.ok(profileAtStart);
      const profileBefore = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: profileAtStart.id },
        select: { updatedAt: true },
      });
      await readPublishedButtons(probe);
      await readPublishedButtons(reader);
      assert.equal(await generation(), generationBefore);
      assert.equal(await epoch(), epochBefore);
      assert.equal(await probe.externalLink.count(), linksBefore);
      assert.equal(await probe.externalLinkPlacement.count(), placementsBefore);
      const profileAfter = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: profileAtStart.id },
        select: { headwayUrl: true, psychologyTodayUrl: true, updatedAt: true },
      });
      assert.equal(profileAfter.headwayUrl, profileAtStart.headwayUrl);
      assert.equal(profileAfter.psychologyTodayUrl, profileAtStart.psychologyTodayUrl);
      assert.equal(profileAfter.updatedAt.getTime(), profileBefore.updatedAt.getTime());
      assert.equal(await epoch(), epochAtStart);
    });

    it("V. the legacy profile still matches the row captured before the suite", async () => {
      assert.ok(profileAtStart);
      const current = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: profileAtStart.id },
        select: { headwayUrl: true, psychologyTodayUrl: true, updatedAt: true },
      });
      assert.equal(current.headwayUrl, profileAtStart.headwayUrl);
      assert.equal(current.psychologyTodayUrl, profileAtStart.psychologyTodayUrl);
      assert.equal(current.updatedAt.getTime(), profileAtStart.updatedAt.getTime());
    });

    it("Y. separate reader calls may observe different committed generations", async () => {
      await commitFixture(
        1,
        [{ id: "h6e-gen-one", url: "https://example.com/h6e-gen-one" }],
        [placement("h6e-gen-one-hero", "h6e-gen-one", "hero", "Generation one", 0, { emphasis: "primary" })],
      );
      const first = ready(await readPublishedButtons(probe));
      await commitFixture(
        2,
        [{ id: "h6e-gen-two", url: "https://example.com/h6e-gen-two" }],
        [placement("h6e-gen-two-hero", "h6e-gen-two", "hero", "Generation two", 0, { emphasis: "primary" })],
      );
      const second = ready(await readPublishedButtons(reader));
      assert.equal(first.generation, 1);
      assert.deepEqual(labels(first), ["Generation one"]);
      assert.equal(second.generation, 2);
      assert.deepEqual(labels(second), ["Generation two"]);
      assert.notDeepEqual(first, second);
      assert.equal(first.snapshot, "single-statement");
      assert.equal(second.snapshot, "single-statement");
    });

    it("Z. the database read uses the stable result shape", async () => {
      const result = ready(await readPublishedButtons(probe));
      assert.deepEqual(Object.keys(result).sort(), [
        "diagnostics",
        "generation",
        "snapshot",
        "source",
        "status",
        "surfaces",
      ]);
      assert.equal(result.snapshot, "single-statement");
      assert.equal(result.surfaces.length, 3);
      const button = result.surfaces.flatMap((surface) => surface.buttons)[0];
      if (button) {
        assert.deepEqual(Object.keys(button).sort(), [
          "destinationId",
          "emphasis",
          "href",
          "id",
          "label",
          "openInNewTab",
          "rel",
          "sortOrder",
          "surface",
          "visible",
        ]);
        assert.equal(button.openInNewTab, true);
        assert.equal(button.rel, "noopener noreferrer");
      }
    });

    it("rejects a duplicate placement order and two primaries without publishing a choice", async () => {
      await commitFixture(
        6,
        [{ id: "h6e-structure", url: "https://example.com/h6e-structure" }],
        [placement("h6e-structure-hero", "h6e-structure", "hero", "Only", 0, { emphasis: "primary" })],
      );
      const beforeRead = await readPublishedButtons(probe);
      await expectRejection(
        () => probe.$executeRaw`
          INSERT INTO public."ExternalLinkPlacement"
            ("id", "linkId", "surface", "label", "sortOrder", "visible", "emphasis", "createdAt", "updatedAt")
          VALUES
            ('h6e-structure-duplicate', 'h6e-structure', 'hero'::"ExternalLinkSurface", 'Duplicate', 0, true, 'secondary'::"ExternalLinkEmphasis", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `,
      );
      assert.deepEqual(await readPublishedButtons(probe), beforeRead);
      const primaries = ready(
        interpretPublishedButtonSnapshot({
          workspaceCount: 1,
          generation: 6,
          profileCount: 1,
          headwayUrl: "https://example.com/headway",
          psychologyTodayUrl: "https://example.com/psychology-today",
          destinations: [{ id: "p", url: "https://example.com/p", enabled: true }],
          placements: [
            {
              id: "p-a",
              linkId: "p",
              surface: "hero",
              label: "A",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
            {
              id: "p-b",
              linkId: "p",
              surface: "hero",
              label: "B",
              sortOrder: 1,
              visible: false,
              emphasis: "primary",
            },
          ],
        }),
      );
      assert.equal(primaries.surfaces[0]?.renderable, false);
      assert.deepEqual(primaries.surfaces[0]?.buttons, []);
      assert.deepEqual(primaries.diagnostics, ["DUPLICATE_PRIMARY"]);
      assert.equal(JSON.stringify(primaries).includes("Book via Headway"), false);
    });
  },
);
