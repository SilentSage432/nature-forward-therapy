/**
 * NFT-STUDIO-009-H6-G — buttons publication server-action adapter.
 * The writer and session are injected. Disposable PostgreSQL covers the
 * real writer. The server action itself is called only when that cannot
 * reach authentication or the database.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  publishHomepageStudioButtonsAction,
  reviewHomepageStudioButtonsAction,
} from "@/lib/actions/homepage-studio-buttons";
import {
  buttonsCommitAvailability,
  buttonsCommitRequest,
  reduceButtonsCommit,
  rejectButtonsPublicationRequest,
  type ButtonsCommitPhase,
  type ButtonsCommitReview,
  type ReadyButtonsCommitReview,
} from "@/lib/homepage-studio/buttons-commit";
import {
  projectButtonsCommitReview,
  runButtonsPublicationAdapter,
  runHomepageStudioButtonsReview,
} from "@/lib/homepage-studio/buttons-commit-server";
import type { ButtonsPublicationInput, ButtonsPublicationResult } from "@/lib/homepage-studio/buttons-publication-writer";
import {
  HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV,
  HOMEPAGE_STUDIO_PUBLISH_ENV,
  HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV,
} from "@/lib/homepage-studio/flags";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

const root = path.resolve(import.meta.dirname, "../..");
const originalButtons = process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
const originalPublish = process.env[HOMEPAGE_STUDIO_PUBLISH_ENV];
const originalWrites = process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV];

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  restore(HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV, originalButtons);
  restore(HOMEPAGE_STUDIO_PUBLISH_ENV, originalPublish);
  restore(HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV, originalWrites);
});

const request = {
  expectedDraftRevision: 4,
  expectedCanonicalEpoch: 8,
  expectedGeneration: 0,
};

function session(role: string | null) {
  return { user: { id: "h6g-editor", email: "h6g-editor@example.test", role } };
}

function harness(result?: ButtonsPublicationResult | Error) {
  const calls: ButtonsPublicationInput[] = [];
  return {
    calls,
    async commit(input: ButtonsPublicationInput): Promise<ButtonsPublicationResult> {
      calls.push(input);
      if (result instanceof Error) throw result;
      return (
        result ?? {
          ok: true,
          workspaceKey: "default",
          draftRevision: input.expectedDraftRevision,
          previousGeneration: input.expectedGeneration,
          generation: input.expectedGeneration + 1,
          previousCanonicalEpoch: input.expectedCanonicalEpoch,
          canonicalEpoch: input.expectedCanonicalEpoch + 1,
          destinationCount: 1,
          placementCount: 1,
        }
      );
    },
  };
}

function editorAdapter(writer = harness(), role: string | null = "EDITOR") {
  return runButtonsPublicationAdapter(request, {
    enabled: () => true,
    readSession: async () => session(role),
    commit: writer.commit,
  });
}

function draft(links: {
  destinations: Array<{ id: string; url: string; purpose: "resource"; enabled: boolean }>;
  placements: Array<{
    id: string;
    linkId: string;
    surface: "hero" | "contact" | "article";
    label: string;
    sortOrder: number;
    visible: boolean;
    emphasis: "primary" | "secondary";
  }>;
}) {
  const base = sampleHomepageStudioDocument();
  return { schemaVersion: 2, content: base.content, design: base.design, links };
}

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    workspaceCount: 1,
    draft: draft({ destinations: [], placements: [] }),
    draftRevision: 4,
    generation: 0,
    epochCount: 1,
    epoch: 8,
    ...overrides,
  };
}

describe("H6-G buttons publication server action", () => {
  it("A and B. the action publishes nothing when the flag is absent or not exactly 1", async () => {
    delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
    const absent = await publishHomepageStudioButtonsAction(request);
    assert.equal(absent.ok, false);
    if (!absent.ok) assert.equal(absent.code, "DISABLED");
    const review = await reviewHomepageStudioButtonsAction();
    assert.equal(review.ok, false);
    if (!review.ok) assert.equal(review.code, "DISABLED");

    for (const value of ["", "true", "0", "yes"]) {
      process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = value;
      const disabled = await publishHomepageStudioButtonsAction(request);
      assert.equal(disabled.ok, false);
      if (!disabled.ok) assert.equal(disabled.code, "DISABLED");
    }
  });

  it("C. an enabled adapter accepts only the three counters", async () => {
    const writer = harness();
    const result = await editorAdapter(writer);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.generation, 1);
    assert.equal(writer.calls.length, 1);
    assert.deepEqual(writer.calls[0], {
      actor: { id: "h6g-editor", email: "h6g-editor@example.test" },
      workspaceKey: "default",
      ...request,
    });
    assert.equal(Object.prototype.hasOwnProperty.call(writer.calls[0], "draft"), false);
  });

  it("D and E. a missing session or a non-editor never reaches the writer", async () => {
    const writer = harness();
    const missing = await runButtonsPublicationAdapter(request, {
      enabled: () => true,
      readSession: async () => null,
      commit: writer.commit,
    });
    const thrown = await runButtonsPublicationAdapter(request, {
      enabled: () => true,
      readSession: async () => {
        throw new Error("headers outside a request");
      },
      commit: writer.commit,
    });
    const forbidden = await editorAdapter(writer, "CLIENT");
    assert.equal(missing.ok, false);
    assert.equal(thrown.ok, false);
    assert.equal(forbidden.ok, false);
    if (!missing.ok) assert.equal(missing.code, "UNAUTHENTICATED");
    if (!thrown.ok) assert.equal(thrown.code, "UNAUTHENTICATED");
    if (!forbidden.ok) assert.equal(forbidden.code, "FORBIDDEN");
    assert.equal(writer.calls.length, 0);
  });

  it("F and G. an editor and a developer each invoke the writer once", async () => {
    for (const role of ["EDITOR", "DEVELOPER"]) {
      const writer = harness();
      const result = await editorAdapter(writer, role);
      assert.equal(result.ok, true);
      assert.equal(writer.calls.length, 1);
      assert.equal(writer.calls[0]?.actor.email, "h6g-editor@example.test");
    }
  });

  it("H through N. forged identity, a client draft, and bad counters are rejected", async () => {
    process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = "1";
    const writer = harness();
    const cases = [
      { ...request, actorId: "forged" },
      { ...request, role: "DEVELOPER" },
      { ...request, draft: { schemaVersion: 2 } },
      { ...request, draftJson: {} },
      { expectedCanonicalEpoch: 8, expectedGeneration: 0 },
      { ...request, expectedGeneration: 1.5 },
      { ...request, expectedGeneration: -1 },
      { ...request, expectedCanonicalEpoch: "8" },
      { ...request, workspaceKey: "other" },
      null,
      [],
    ];
    for (const input of cases) {
      const fromAction = await publishHomepageStudioButtonsAction(input);
      const fromAdapter = await runButtonsPublicationAdapter(input, {
        enabled: () => true,
        readSession: async () => session("EDITOR"),
        commit: writer.commit,
      });
      assert.equal(fromAction.ok, false);
      assert.equal(fromAdapter.ok, false);
      if (!fromAction.ok) assert.equal(fromAction.code, "INVALID_REQUEST");
      if (!fromAdapter.ok) assert.equal(fromAdapter.code, "INVALID_REQUEST");
    }
    assert.equal(writer.calls.length, 0);
    assert.equal(rejectButtonsPublicationRequest(request), null);
    assert.deepEqual(buttonsCommitRequest(request), request);
  });

  it("O. an authorized request invokes the writer once and does not retry a conflict", async () => {
    const writer = harness({
      ok: false,
      code: "STALE_REVISION",
      message: "SELECT secret",
    });
    const result = await editorAdapter(writer);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "CONFLICT");
      assert.equal(result.message.includes("secret"), false);
      assert.equal(result.message.includes("SELECT"), false);
    }
    assert.equal(writer.calls.length, 1);
  });

  it("P and Q. the writer is not called when the flag is off or the role is forbidden", async () => {
    const writer = harness();
    delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
    process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = "1";
    process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
    const disabled = await runButtonsPublicationAdapter(request, {
      readSession: async () => session("EDITOR"),
      commit: writer.commit,
    });
    const forbidden = await editorAdapter(writer, null);
    assert.equal(disabled.ok, false);
    if (!disabled.ok) assert.equal(disabled.code, "DISABLED");
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) assert.equal(forbidden.code, "FORBIDDEN");
    assert.equal(writer.calls.length, 0);
  });

  it("R and S. conflicts and unknown outcomes keep the writer call count at one", async () => {
    const conflict = harness({ ok: false, code: "STALE_EPOCH", message: "changed" });
    const conflicted = await editorAdapter(conflict);
    assert.equal(conflicted.ok, false);
    if (!conflicted.ok) assert.equal(conflicted.code, "CONFLICT");
    assert.equal(conflict.calls.length, 1);

    const unknown = harness(new Error("commit may have landed: password"));
    const unresolved = await editorAdapter(unknown);
    assert.equal(unresolved.ok, false);
    if (!unresolved.ok) {
      assert.equal(unresolved.code, "UNKNOWN_OUTCOME");
      assert.equal(unresolved.message.includes("password"), false);
    }
    assert.equal(unknown.calls.length, 1);
  });

  it("does not pass a dependency seam through the server action", () => {
    const source = fs.readFileSync(path.join(root, "lib/actions/homepage-studio-buttons.ts"), "utf8");
    assert.match(source, /^\s*["']use server["'];?\s*$/m);
    assert.match(source, /isHomepageStudioButtonsPublishEnabled\(\)/);
    assert.match(source, /rejectButtonsPublicationRequest\(request\)/);
    assert.match(source, /publishHomepageStudioButtons\(counters\)/);
    assert.doesNotMatch(source, /publishHomepageStudioButtons\(request/);
    assert.doesNotMatch(source, /dependencies/);
    assert.match(source, /attachPublishedButtonRefresh/);
    assert.doesNotMatch(source, /draftJson|actorId/);
    assert.equal(source.split("publishHomepageStudioButtons(").length, 2);
    assert.equal(source.includes("HOMEPAGE_STUDIO_PUBLISH"), false);
  });
});

describe("H6-G publication review", () => {
  it("F. the review is the stored draft, including an explicit empty snapshot", () => {
    const ready = projectButtonsCommitReview(
      snapshot({
        draft: draft({
          destinations: [
            { id: "portal", url: "https://example.com/portal", purpose: "resource", enabled: true },
            { id: "unused", url: "https://example.com/unused", purpose: "resource", enabled: true },
          ],
          placements: [
            {
              id: "hero",
              linkId: "portal",
              surface: "hero",
              label: "Portal",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
          ],
        }),
      }),
    );
    assert.equal(ready.ok, true);
    if (!ready.ok) return;
    assert.equal(ready.publicIntegration, "after-refresh");
    assert.equal(ready.visibleButtonCount, 1);
    assert.equal(ready.expectedDraftRevision, 4);
    assert.equal(ready.expectedGeneration, 0);
    assert.equal(ready.expectedCanonicalEpoch, 8);
    assert.equal(ready.buttons[0]?.surface, "hero");
    assert.equal(ready.buttons[0]?.label, "Portal");
    assert.equal(ready.buttons[0]?.destination, "https://example.com/portal");
    assert.equal(ready.buttons[0]?.visible, true);
    assert.equal(ready.buttons[0]?.emphasis, "primary");
    assert.equal(ready.buttons[0]?.enabled, true);
    assert.match(ready.findings.join(" "), /no placement/);
    assert.equal(JSON.stringify(ready).includes("unused"), false);

    const empty = projectButtonsCommitReview(snapshot());
    assert.equal(empty.ok, true);
    if (!empty.ok) return;
    assert.equal(empty.visibleButtonCount, 0);
    assert.deepEqual(empty.buttons, []);
    assert.match(empty.findings.join(" "), /Hero will show no button/);
  });

  it("E. a missing workspace or an invalid saved draft cannot be confirmed", () => {
    const missing = projectButtonsCommitReview(snapshot({ workspaceCount: 0, draftRevision: null }));
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.code, "UNAVAILABLE");
    const invalid = projectButtonsCommitReview(snapshot({ draft: { schemaVersion: 2 } }));
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.code, "NOT_READY");
  });

  it("does not read the stored draft for a disabled, anonymous, or forbidden review", async () => {
    let reads = 0;
    const readSnapshot = async () => {
      reads += 1;
      return snapshot();
    };
    const disabled = await runHomepageStudioButtonsReview({
      enabled: () => false,
      readSession: async () => session("EDITOR"),
      readSnapshot,
    });
    const anonymous = await runHomepageStudioButtonsReview({
      enabled: () => true,
      readSession: async () => null,
      readSnapshot,
    });
    const forbidden = await runHomepageStudioButtonsReview({
      enabled: () => true,
      readSession: async () => session("CLIENT"),
      readSnapshot,
    });
    assert.equal(disabled.code, "DISABLED");
    assert.equal(anonymous.code, "UNAUTHENTICATED");
    assert.equal(forbidden.code, "FORBIDDEN");
    assert.equal(reads, 0);
  });
});

function readyReview(overrides: Partial<ReadyButtonsCommitReview> = {}): ReadyButtonsCommitReview {
  return {
    ok: true,
    code: "READY",
    expectedDraftRevision: 4,
    expectedCanonicalEpoch: 8,
    expectedGeneration: 0,
    visibleButtonCount: 1,
    buttons: [],
    findings: ["No validation findings."],
    publicIntegration: "after-refresh",
    ...overrides,
  };
}

function successResult(generation = 1) {
  return {
    ok: true as const,
    code: "SUCCESS" as const,
    draftRevision: 4,
    previousGeneration: 0,
    generation,
    previousCanonicalEpoch: 8,
    canonicalEpoch: 9,
    destinationCount: 1,
    placementCount: 1,
    publicRefresh: "requested" as const,
  };
}

describe("H6-G confirmation state", () => {
  it("G through L. confirmation, empty acknowledgment, stale review, conflict, and unknown outcome", () => {
    let phase: ButtonsCommitPhase = { kind: "idle" };
    phase = reduceButtonsCommit(phase, { type: "review-received", review: readyReview() });
    assert.equal(phase.kind, "idle");

    phase = reduceButtonsCommit(phase, { type: "review-started" });
    phase = reduceButtonsCommit(phase, { type: "review-received", review: readyReview() });
    assert.equal(phase.kind, "review");
    const stale = reduceButtonsCommit(phase, {
      type: "publish-started",
      request: { ...request, expectedDraftRevision: 3 },
    });
    assert.equal(stale.kind, "review");
    if (stale.kind === "review") assert.equal(stale.publishing, false);

    const started = reduceButtonsCommit(phase, { type: "publish-started", request });
    assert.equal(started.kind, "review");
    if (started.kind !== "review") return;
    assert.equal(started.publishing, true);
    const conflict = reduceButtonsCommit(started, {
      type: "publish-result",
      result: { ok: false, code: "CONFLICT", reason: "STALE_GENERATION", message: "changed" },
    });
    assert.equal(conflict.kind, "conflict");
    const retry = reduceButtonsCommit(conflict, { type: "publish-started", request });
    assert.equal(retry.kind, "conflict");

    const empty = reduceButtonsCommit(
      { kind: "review", review: readyReview({ visibleButtonCount: 0 }), acknowledgedEmpty: false, publishing: false },
      { type: "publish-started", request },
    );
    assert.equal(empty.kind, "review");
    if (empty.kind === "review") assert.equal(empty.publishing, false);
    const acknowledged = reduceButtonsCommit(empty, { type: "acknowledge-empty", acknowledged: true });
    const emptyStart = reduceButtonsCommit(acknowledged, { type: "publish-started", request });
    assert.equal(emptyStart.kind, "review");
    if (emptyStart.kind === "review") assert.equal(emptyStart.publishing, true);

    const unknown = reduceButtonsCommit(started, {
      type: "publish-result",
      result: { ok: false, code: "UNKNOWN_OUTCOME", message: "check the audit" },
    });
    assert.equal(unknown.kind, "unknown");
    assert.equal(reduceButtonsCommit(unknown, { type: "publish-started", request }).kind, "unknown");
  });

  it("M. success waits for an authoritative review that matches the committed counters", () => {
    const publishing = reduceButtonsCommit(
      { kind: "review", review: readyReview(), acknowledgedEmpty: false, publishing: true },
      { type: "publish-result", result: successResult() },
    );
    assert.equal(publishing.kind, "refreshing");
    const mismatch = reduceButtonsCommit(publishing, {
      type: "authoritative-refresh",
      review: readyReview({ expectedGeneration: 0 }),
    });
    assert.equal(mismatch.kind, "unknown");
    const confirmed = reduceButtonsCommit(publishing, {
      type: "authoritative-refresh",
      review: readyReview({ expectedGeneration: 1, expectedCanonicalEpoch: 9 }),
    });
    assert.equal(confirmed.kind, "success");
    if (confirmed.kind === "success") {
      assert.equal(confirmed.generation, 1);
      assert.equal(confirmed.canonicalEpoch, 9);
    }
  });

  it("C through E. unsaved edits, an invalid draft, and a missing workspace block review", () => {
    assert.equal(
      buttonsCommitAvailability({ dirty: true, storageKind: "persisted", schemaVersion: 2 }).canReview,
      false,
    );
    assert.equal(
      buttonsCommitAvailability({ dirty: false, storageKind: "invalid-draft", schemaVersion: null }).canReview,
      false,
    );
    assert.equal(
      buttonsCommitAvailability({ dirty: false, storageKind: "not-initialized", schemaVersion: null }).canReview,
      false,
    );
    assert.equal(
      buttonsCommitAvailability({ dirty: false, storageKind: "persisted", schemaVersion: 2 }).canReview,
      true,
    );
    const discarded = reduceButtonsCommit(
      { kind: "review", review: readyReview(), acknowledgedEmpty: false, publishing: false },
      { type: "invalidate" },
    );
    assert.equal(discarded.kind, "error");
  });

  it("ignores a review payload that is not a ready publication", () => {
    const blocked: ButtonsCommitReview = {
      ok: false,
      code: "NOT_READY",
      message: "The saved draft cannot be published. Nothing was written.",
      findings: ["links"],
    };
    const phase = reduceButtonsCommit({ kind: "reviewing" }, { type: "review-received", review: blocked });
    assert.equal(phase.kind, "error");
    assert.equal(reduceButtonsCommit(phase, { type: "publish-started", request }).kind, "error");
  });
});
