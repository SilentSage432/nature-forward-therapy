/**
 * NFT-STUDIO-009-H5.4 — pre-publication compatibility + audit hardening
 * (no database required).
 *
 * Covers:
 *  - F2: unsupported insurance / payment names are identified exactly, never
 *    normalized, never dropped, never expand the curated list.
 *  - Live projection throws the actionable error WITHOUT touching data.
 *  - Canvas client maps the new failure to a visible, non-destructive state.
 *  - Static contracts: the shared mutation utility has no best-effort audit
 *    path, every caller uses it, and every canonical collection writer in the
 *    runtime source goes through the shared locking contract.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";
import {
  CanonicalContentIncompatibleError,
  describeUnsupportedCanonicalValues,
  findUnsupportedCanonicalValues,
} from "@/lib/homepage-studio/canonical-compat";
import {
  canvasReducer,
  createInitialCanvasState,
  type CanvasInitialLoad,
} from "@/lib/homepage-studio/canvas-state";
import { loadLiveHomepageStudioContent } from "@/lib/homepage-studio/live-content";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";
import { FALLBACK_CONTENT } from "@/lib/types";

const root = path.resolve(__dirname, "..", "..");

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}
function read(rel: string): string {
  return stripComments(fs.readFileSync(path.join(root, rel), "utf8"));
}
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("H5.4 F2 — unsupported canonical insurance / payment values", () => {
  it("supported curated values are accepted unchanged", () => {
    assert.deepEqual(
      findUnsupportedCanonicalValues({
        insurances: [...INSURANCE_OPTIONS],
        paymentMethods: [...PAYMENT_OPTIONS],
      }),
      [],
    );
  });

  it("identifies each unsupported value exactly, in canonical order, once", () => {
    const result = findUnsupportedCanonicalValues({
      insurances: [INSURANCE_OPTIONS[0], "Cigna", "Humana", "Cigna", INSURANCE_OPTIONS[1]],
      paymentMethods: [],
    });
    assert.equal(result.length, 1);
    assert.equal(result[0].field, "practice.insurances");
    assert.deepEqual(result[0].values, ["Cigna", "Humana"]);
  });

  it("does not normalize: case and whitespace near-misses are reported, not 'fixed'", () => {
    const near = [INSURANCE_OPTIONS[0].toLowerCase(), ` ${INSURANCE_OPTIONS[1]}`];
    const result = findUnsupportedCanonicalValues({ insurances: near, paymentMethods: [] });
    assert.deepEqual(result[0].values, near);
  });

  it("reports payment methods with the same mechanism", () => {
    const result = findUnsupportedCanonicalValues({
      insurances: [],
      paymentMethods: ["Venmo", PAYMENT_OPTIONS[0]],
    });
    assert.equal(result[0].field, "practice.paymentMethods");
    assert.deepEqual(result[0].values, ["Venmo"]);
  });

  it("never expands the curated list and never mutates its inputs", () => {
    const optionsBefore = [...INSURANCE_OPTIONS];
    const input = { insurances: ["Cigna"], paymentMethods: ["Venmo"] };
    const frozen = JSON.stringify(input);
    findUnsupportedCanonicalValues(input);
    assert.equal(JSON.stringify(input), frozen);
    assert.deepEqual([...INSURANCE_OPTIONS], optionsBefore);
    assert.ok(!(INSURANCE_OPTIONS as readonly string[]).includes("Cigna"));
  });

  it("explains the problem with the exact values, reassurance, and next step", () => {
    const text = describeUnsupportedCanonicalValues(
      findUnsupportedCanonicalValues({
        insurances: ["Cigna", "Humana"],
        paymentMethods: ["Venmo"],
      }),
    );
    assert.match(text, /"Cigna", "Humana"/);
    assert.match(text, /payment method option "Venmo"/);
    assert.match(text, /Nothing was changed or removed/);
    assert.match(text, /reconcil/i);
    assert.match(text, /NFT-STUDIO-009-H5\.4-REPORT\.md/);
  });

  it("truncates very long lists in the message but keeps every value in structured data", () => {
    const many = Array.from({ length: 30 }, (_, i) => `Plan ${i}`);
    const unsupported = findUnsupportedCanonicalValues({ insurances: many, paymentMethods: [] });
    assert.equal(unsupported[0].values.length, 30);
    assert.match(describeUnsupportedCanonicalValues(unsupported), /and 18 more/);
  });

  it("the error carries structured unsupported values and a code", () => {
    const unsupported = findUnsupportedCanonicalValues({ insurances: ["Cigna"], paymentMethods: [] });
    const error = new CanonicalContentIncompatibleError({ unsupported });
    assert.equal(error.code, "UNSUPPORTED_CANONICAL_CONTENT");
    assert.deepEqual(error.unsupported[0].values, ["Cigna"]);
    assert.match(error.message, /Cigna/);
    assert.ok(error.unsupported[0].supportedOptions.length > 0);
  });
});

/** Minimal fake transaction client: read-only, records any write attempt. */
function fakeTx(overrides: { insurances: string[]; paymentMethods: string[] }) {
  const writes: string[] = [];
  const profile = {
    ...FALLBACK_CONTENT.profile,
    id: "p",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const mutate = (name: string) => async () => {
    writes.push(name);
    throw new Error(`unexpected write ${name}`);
  };
  const tx = {
    practitionerProfile: { findFirst: async () => profile, update: mutate("profile.update") },
    specialty: {
      findMany: async () =>
        FALLBACK_CONTENT.specialties.map((s, i) => ({ ...s, id: `s${i}` })),
      deleteMany: mutate("specialty.deleteMany"),
    },
    focusTag: {
      findMany: async () => FALLBACK_CONTENT.focusTags.map((t, i) => ({ ...t, id: `f${i}` })),
    },
    practiceDetail: {
      findFirst: async () => ({
        id: "pd",
        expertise: FALLBACK_CONTENT.practice.expertise,
        paymentMethods: overrides.paymentMethods,
        therapyTypes: FALLBACK_CONTENT.practice.therapyTypes,
        processSteps: FALLBACK_CONTENT.practice.processSteps,
      }),
      update: mutate("practice.update"),
    },
    insurance: {
      findMany: async () => overrides.insurances.map((name, i) => ({ id: `i${i}`, name, sortOrder: i })),
      deleteMany: mutate("insurance.deleteMany"),
      createMany: mutate("insurance.createMany"),
    },
  };
  return { tx, writes };
}

describe("H5.4 F2 — live projection fails closed with actionable detail", () => {
  it("supported content projects normally", async () => {
    const { tx } = fakeTx({
      insurances: [...INSURANCE_OPTIONS],
      paymentMethods: [...PAYMENT_OPTIONS],
    });
    const content = await loadLiveHomepageStudioContent(tx as never);
    assert.deepEqual(content.practice.insurances, [...INSURANCE_OPTIONS]);
  });

  it("unsupported insurance throws the actionable error and performs no write", async () => {
    const stored = [INSURANCE_OPTIONS[0], "Cigna"];
    const { tx, writes } = fakeTx({ insurances: stored, paymentMethods: [...PAYMENT_OPTIONS] });
    await assert.rejects(
      () => loadLiveHomepageStudioContent(tx as never),
      (error: unknown) => {
        assert.ok(error instanceof CanonicalContentIncompatibleError);
        assert.deepEqual(error.unsupported[0].values, ["Cigna"]);
        assert.match(error.message, /"Cigna"/);
        return true;
      },
    );
    assert.deepEqual(writes, [], "projection must be read-only");
  });

  it("other validation failures become an actionable incompatibility with issue paths", async () => {
    const { tx } = fakeTx({ insurances: [...INSURANCE_OPTIONS], paymentMethods: [...PAYMENT_OPTIONS] });
    const original = tx.practitionerProfile.findFirst;
    tx.practitionerProfile.findFirst = async () => ({
      ...(await original()),
      headwayUrl: "not a url",
    });
    await assert.rejects(
      () => loadLiveHomepageStudioContent(tx as never),
      (error: unknown) => {
        assert.ok(error instanceof CanonicalContentIncompatibleError);
        assert.equal(error.unsupported.length, 0);
        assert.ok(error.issues.some((issue) => issue.includes("headwayUrl")));
        return true;
      },
    );
  });
});

describe("H5.4 F2 — canvas client treats the failure as visible and non-destructive", () => {
  const load: CanvasInitialLoad = {
    storage: { kind: "not-initialized", message: "none" },
    persisted: null,
    liveDocument: sampleHomepageStudioDocument(),
    liveError: null,
    drift: null,
  };

  it("keeps local edits and reports the actionable message as unavailable storage", () => {
    let state = createInitialCanvasState(load);
    state = canvasReducer(state, {
      type: "edit",
      path: "content.profile.tagline",
      value: "Keep my edit",
    });
    const message = describeUnsupportedCanonicalValues(
      findUnsupportedCanonicalValues({ insurances: ["Cigna"], paymentMethods: [] }),
    );
    const after = canvasReducer(state, {
      type: "ensure-result",
      outcome: { ok: false, code: "UNSUPPORTED_CANONICAL_CONTENT", message },
    });
    assert.equal(after.storage.kind, "unavailable");
    if (after.storage.kind === "unavailable") {
      assert.equal(after.storage.code, "UNSUPPORTED_CANONICAL_CONTENT");
      assert.match(after.storage.message, /Cigna/);
    }
    assert.equal(after.local?.content.profile.tagline, "Keep my edit");
    assert.equal(after.persisted, null);
  });
});

describe("H5.4 audit atomicity (static contract)", () => {
  it("the shared mutation utility has no best-effort / post-commit audit path", () => {
    const source = read("lib/homepage-studio/canonical-epoch.ts");
    assert.doesNotMatch(source, /best-effort/);
    assert.doesNotMatch(source, /auditMode/);
    assert.doesNotMatch(source, /\bwriteAuditLog\(/, "post-commit audit write must not exist");
    assert.match(source, /writeAuditLogTx\(tx,/);
    // Audit insert must come after the domain run + epoch bump inside the same callback.
    const run = source.indexOf("await input.run(tx)");
    const bump = source.indexOf("bumpHomepageCanonicalEpoch(tx)", run);
    const audit = source.indexOf("writeAuditLogTx(tx,", bump);
    assert.ok(run > 0 && bump > run && audit > bump, "run → bump → audit order");
  });

  it("the profile action, legacy profile API and insurance/payments action use the shared utility and no direct audit writer", () => {
    for (const rel of [
      "lib/actions/profile.ts",
      "app/api/cms/profile/route.ts",
      "lib/actions/details.ts",
      "app/api/cms/practice/route.ts",
      "app/api/cms/specialties/route.ts",
    ]) {
      const source = read(rel);
      assert.match(source, /runHomepageCmsMutation\(/, `${rel} uses the shared mutation utility`);
      assert.doesNotMatch(source, /\bwriteAuditLog\(/, `${rel} must not use best-effort audit`);
      assert.doesNotMatch(source, /auditMode/, `${rel} must not select an audit mode`);
    }
  });
});

describe("H5.4 F1 — every canonical collection writer is under the shared contract (static)", () => {
  const WRITE_RE =
    /\b(?:tx|prisma|probe|db)\.(specialty|insurance|focusTag|practiceDetail|practitionerProfile)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g;

  const runtimeFiles = [
    ...walk(path.join(root, "app")),
    ...walk(path.join(root, "lib")),
    ...walk(path.join(root, "components")),
  ].filter((file) => !/\.(test|spec)\.tsx?$/.test(file) && !/test-fixtures\.ts$/.test(file) && !/h54-pool-child\.ts$/.test(file));

  /** Files that legitimately write canonical homepage tables and why. */
  const SHARED_CONTRACT_WRITERS = new Set([
    "app/api/cms/practice/route.ts",
    "app/api/cms/profile/route.ts",
    "app/api/cms/specialties/route.ts",
    "lib/actions/details.ts",
    "lib/actions/profile.ts",
    "lib/audit.ts", // rollbackAuditLog (PractitionerProfile / PracticeDetail) — H5.4
  ]);

  it("only the five mutation entry points and the audit rollback write canonical homepage tables", () => {
    const writers = runtimeFiles
      .filter((file) => {
        WRITE_RE.lastIndex = 0;
        return WRITE_RE.test(stripComments(fs.readFileSync(file, "utf8")));
      })
      .map((file) => path.relative(root, file));
    assert.deepEqual(writers.sort(), [...SHARED_CONTRACT_WRITERS].sort());
  });

  it("every canonical write inside those files runs on the transaction client (`tx`), never the global client", () => {
    for (const rel of SHARED_CONTRACT_WRITERS) {
      const source = read(rel);
      const globalWrites = [...source.matchAll(WRITE_RE)]
        .filter((match) => match[0].startsWith("prisma."))
        .map((match) => match[0]);
      if (rel === "lib/audit.ts") {
        // Only the legacy (non-homepage) entities may still use the global client.
        assert.deepEqual(
          globalWrites.filter((w) => /practice|practitioner|insurance|specialty/i.test(w)),
          [],
          "audit rollback must not write canonical homepage tables outside the shared transaction",
        );
      } else {
        assert.deepEqual(globalWrites, [], `${rel} writes via the global client`);
      }
    }
  });

  it("audit rollback routes canonical entities through runHomepageCmsMutation", () => {
    const source = read("lib/audit.ts");
    const profileCase = source.slice(source.indexOf('case "PractitionerProfile"'), source.indexOf('case "AnnouncementBanner"'));
    const practiceCase = source.slice(source.indexOf('case "PracticeDetail"'), source.indexOf("default:", source.indexOf('case "PracticeDetail"')));
    assert.match(profileCase, /runHomepageCmsMutation\(/);
    assert.match(practiceCase, /runHomepageCmsMutation\(/);
    assert.doesNotMatch(practiceCase, /prisma\.insurance/);
  });

  it("the Studio draft service takes the advisory lock before the epoch row and domain rows", () => {
    const source = read("lib/homepage-studio/service.ts");
    const ensure = source.slice(source.indexOf("export async function ensureHomepageStudioWorkspace"));
    assert.ok(
      ensure.indexOf("pg_advisory_xact_lock") < ensure.indexOf("buildBaselineDocument(tx)"),
      "advisory lock precedes baseline (epoch + domain locks)",
    );
    const baseline = source.slice(
      source.indexOf("async function buildBaselineDocument"),
      source.indexOf("export async function ensureHomepageStudioWorkspace"),
    );
    assert.ok(
      baseline.indexOf("acquireHomepageCanonicalEpochLock(tx)") < baseline.indexOf("lockStudioDomainRows(tx)"),
      "epoch lock precedes domain row locks",
    );
  });
});
