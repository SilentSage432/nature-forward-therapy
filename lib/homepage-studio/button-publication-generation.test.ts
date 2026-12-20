/**
 * NFT-STUDIO-009-H6-C — generation counter read contract.
 * No database. Absence is not generation 0.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  BUTTON_PUBLICATION_GENERATION_MAX,
  readButtonPublicationGeneration,
} from "@/lib/homepage-studio/button-publication-generation";

const root = path.resolve(__dirname, "..", "..");

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("button publication generation reader", () => {
  it("treats a missing row as absent and generation 0 as present", () => {
    assert.deepEqual(readButtonPublicationGeneration(null), { status: "absent" });
    assert.deepEqual(readButtonPublicationGeneration(undefined), { status: "absent" });
    assert.deepEqual(readButtonPublicationGeneration({ buttonPublicationGeneration: 0 }), {
      status: "present",
      generation: 0,
    });
    assert.deepEqual(readButtonPublicationGeneration({ buttonPublicationGeneration: 4 }), {
      status: "present",
      generation: 4,
    });
  });

  it("rejects a negative value, a fraction, and a value past the integer maximum", () => {
    for (const generation of [-1, 1.5, BUTTON_PUBLICATION_GENERATION_MAX + 1, Number.NaN]) {
      const result = readButtonPublicationGeneration({ buttonPublicationGeneration: generation });
      assert.equal(result.status, "invalid");
    }
    assert.equal(BUTTON_PUBLICATION_GENERATION_MAX, 2_147_483_647);
    assert.deepEqual(
      readButtonPublicationGeneration({
        buttonPublicationGeneration: BUTTON_PUBLICATION_GENERATION_MAX,
      }),
      { status: "present", generation: BUTTON_PUBLICATION_GENERATION_MAX },
    );
  });

  it("does not publish, and public and editor code do not write the counter", () => {
    const reader = read("lib/homepage-studio/button-publication-generation.ts")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(reader, /prisma|process\.env|INSERT|UPDATE|increment\s*\(/i);

    const surfaces = [
      ...walk(path.join(root, "app")),
      ...walk(path.join(root, "components")),
      ...walk(path.join(root, "lib/actions")),
    ];
    const mentions = surfaces.filter((file) =>
      fs.readFileSync(file, "utf8").includes("buttonPublicationGeneration"),
    );
    assert.deepEqual(mentions, []);

    const service = read("lib/homepage-studio/service.ts");
    assert.equal(
      service.match(/buttonPublicationGeneration\s*:/g)?.length,
      1,
    );
    assert.match(service, /buttonPublicationGeneration:\s*0/);
    assert.doesNotMatch(read("lib/homepage-studio/upgrade-draft.ts"), /buttonPublicationGeneration/);
    assert.doesNotMatch(
      read("lib/homepage-studio/buttons-publication-plan.ts"),
      /buttonPublicationGeneration/,
    );
  });
});
