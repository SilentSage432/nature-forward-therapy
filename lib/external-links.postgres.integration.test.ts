/**
 * NFT-STUDIO-009-H5.6-B — empty external-link tables on disposable local PostgreSQL.
 *
 * Applies the additive SQL only when HOMEPAGE_STUDIO_TEST_DATABASE_URL names
 * nft_h53_integration_test. The process gate rejects a missing override and
 * any non-loopback target. No profile or Studio rows are written.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { validateExternalLinkConfiguration } from "@/lib/external-links";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";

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

const sqlPath = path.resolve(
  __dirname,
  "../prisma/migrations-manual/nft-studio-009-h56b-external-links.sql",
);

let probe: PrismaClient;
let headwayBefore = "";
let psychologyBefore = "";
let studioCountBefore = 0;

async function clearLinks() {
  await probe.externalLinkPlacement.deleteMany();
  await probe.externalLink.deleteMany();
}

describe(
  "H5.6-B external link tables (disposable local PostgreSQL)",
  { skip: !enabled },
  () => {
    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      execFileSync("psql", [rawUrl, "-X", "-v", "ON_ERROR_STOP=1", "-f", sqlPath], {
        stdio: "pipe",
      });
      await clearLinks();
      assert.equal(await probe.externalLink.count(), 0);
      assert.equal(await probe.externalLinkPlacement.count(), 0);

      const profile = await probe.practitionerProfile.findFirstOrThrow({
        orderBy: { createdAt: "asc" },
      });
      headwayBefore = profile.headwayUrl;
      psychologyBefore = profile.psychologyTodayUrl;
      studioCountBefore = await probe.homepageStudioState.count();
    });

    after(async () => {
      await clearLinks();
      const profile = await probe.practitionerProfile.findFirstOrThrow({
        orderBy: { createdAt: "asc" },
      });
      assert.equal(profile.headwayUrl, headwayBefore);
      assert.equal(profile.psychologyTodayUrl, psychologyBefore);
      assert.equal(await probe.homepageStudioState.count(), studioCountBefore);
      await probe.$disconnect();
    });

    it("stores one destination on two surfaces and leaves the tables empty of imports", async () => {
      const decision = validateExternalLinkConfiguration({
        destinations: [
          {
            id: "h56b-dest",
            url: "https://portal.example/start?ref=nft#welcome",
            enabled: true,
          },
        ],
        placements: [
          {
            id: "h56b-hero",
            linkId: "h56b-dest",
            surface: "hero",
            label: "Open the portal",
            sortOrder: 0,
            visible: true,
            emphasis: "secondary",
          },
          {
            id: "h56b-article",
            linkId: "h56b-dest",
            surface: "article",
            label: "Patient portal",
            sortOrder: 0,
            visible: true,
            emphasis: "primary",
          },
        ],
      });
      assert.equal(decision.ok, true);
      if (!decision.ok) return;

      await probe.externalLink.create({
        data: {
          id: decision.destinations[0].id,
          url: decision.destinations[0].url,
          purpose: decision.destinations[0].purpose,
          enabled: decision.destinations[0].enabled,
          placements: {
            create: decision.placements.map((item) => ({
              id: item.id,
              surface: item.surface,
              label: item.label,
              sortOrder: item.sortOrder,
              visible: item.visible,
              emphasis: item.emphasis,
            })),
          },
        },
      });

      const stored = await probe.externalLink.findUniqueOrThrow({
        where: { id: "h56b-dest" },
        include: { placements: { orderBy: { surface: "asc" } } },
      });
      assert.equal(stored.purpose, "resource");
      assert.equal(stored.url, "https://portal.example/start?ref=nft#welcome");
      assert.deepEqual(
        stored.placements.map((item) => [item.surface, item.label]),
        [
          ["hero", "Open the portal"],
          ["article", "Patient portal"],
        ],
      );
      await clearLinks();
    });

    it("rejects a javascript URL, embedded credentials, a duplicate id, and a shared order", async () => {
      await probe.externalLink.create({
        data: {
          id: "h56b-ok",
          url: "https://example.com/resource",
          placements: {
            create: {
              id: "h56b-ok-hero",
              surface: "hero",
              label: "Resource",
              sortOrder: 2,
              emphasis: "secondary",
            },
          },
        },
      });

      await assert.rejects(
        probe.externalLink.create({
          data: { id: "h56b-js", url: "javascript:alert(1)" },
        }),
      );
      await assert.rejects(
        probe.externalLink.create({
          data: { id: "h56b-cred", url: "https://user:secret@example.com/a" },
        }),
      );
      await assert.rejects(
        probe.externalLink.create({
          data: { id: "h56b-ok", url: "https://example.com/other" },
        }),
      );
      await assert.rejects(
        probe.externalLinkPlacement.create({
          data: {
            id: "h56b-order",
            linkId: "h56b-ok",
            surface: "hero",
            label: "Another",
            sortOrder: 2,
            emphasis: "secondary",
          },
        }),
      );
      await clearLinks();
    });

    it("refuses to delete a destination that still has a placement", async () => {
      await probe.externalLink.create({
        data: {
          id: "h56b-keep",
          url: "https://example.com/keep",
          placements: {
            create: {
              id: "h56b-keep-place",
              surface: "contact",
              label: "Keep me",
              sortOrder: 3,
              emphasis: "secondary",
            },
          },
        },
      });
      await assert.rejects(probe.externalLink.delete({ where: { id: "h56b-keep" } }));
      assert.equal(await probe.externalLink.count(), 1);
      await probe.externalLinkPlacement.delete({ where: { id: "h56b-keep-place" } });
      await probe.externalLink.delete({ where: { id: "h56b-keep" } });
      assert.equal(await probe.externalLink.count(), 0);
    });

    it("rejects a placement whose destination does not exist", async () => {
      await assert.rejects(
        probe.externalLinkPlacement.create({
          data: {
            id: "h56b-orphan",
            linkId: "h56b-missing",
            surface: "article",
            label: "Orphan",
            sortOrder: 0,
            emphasis: "secondary",
          },
        }),
      );
    });
  },
);
