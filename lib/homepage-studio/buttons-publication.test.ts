/**
 * NFT-STUDIO-009-H6-F — buttons publication boundary without a database.
 * Session and writer calls are injected. The disposable PostgreSQL file
 * proves the real writer transaction.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  publishHomepageStudioButtons,
  type ButtonsPublicationRequest,
  type ButtonsPublicationSession,
} from "@/lib/homepage-studio/buttons-publication";
import type { ButtonsPublicationInput, ButtonsPublicationResult } from "@/lib/homepage-studio/buttons-publication-writer";
import {
  HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV,
  HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV,
  HOMEPAGE_STUDIO_PUBLISH_ENV,
} from "@/lib/homepage-studio/flags";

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

const request: ButtonsPublicationRequest = {
  expectedDraftRevision: 4,
  expectedCanonicalEpoch: 8,
  expectedGeneration: 0,
};

function session(role: string | null | undefined, extras: { id?: string | null; email?: string | null } = {}): ButtonsPublicationSession {
  return {
    user: {
      id: extras.id === undefined ? "editor-1" : extras.id,
      email: extras.email === undefined ? "editor@example.test" : extras.email,
      role,
    },
  };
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

function enabledReader(value: ButtonsPublicationSession | Error) {
  return async () => {
    if (value instanceof Error) throw value;
    return value;
  };
}

describe("buttons publication authentication", () => {
  it("A, B, and C. missing session, invalid session, and missing identity do not call the writer", async () => {
    for (const current of [null, { user: null }, session("EDITOR", { id: "" }), session("EDITOR", { email: "  " })]) {
      const writer = harness();
      const result = await publishHomepageStudioButtons(request, {
        enabled: () => true,
        readSession: enabledReader(current),
        commit: writer.commit,
      });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "UNAUTHENTICATED");
      assert.equal(writer.calls.length, 0);
    }
  });

  it("D and E. a missing role or an unauthorized role is forbidden", async () => {
    for (const role of [undefined, null, "VIEWER", "editor"]) {
      const writer = harness();
      const result = await publishHomepageStudioButtons(request, {
        enabled: () => true,
        readSession: enabledReader(session(role)),
        commit: writer.commit,
      });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "FORBIDDEN");
      assert.equal(writer.calls.length, 0);
    }
  });

  it("F and G. EDITOR and DEVELOPER may publish, and the actor comes from the session", async () => {
    for (const role of ["EDITOR", "DEVELOPER"]) {
      const writer = harness();
      const result = await publishHomepageStudioButtons(request, {
        enabled: () => true,
        readSession: enabledReader(session(role, { id: `${role}-id`, email: `${role}@example.test` })),
        commit: writer.commit,
      });
      assert.equal(result.ok, true);
      if (result.ok) assert.equal(result.code, "SUCCESS");
      assert.equal(writer.calls[0]?.actor.id, `${role}-id`);
      assert.equal(writer.calls[0]?.actor.email, `${role}@example.test`);
      assert.equal(writer.calls[0]?.workspaceKey, "default");
    }
  });

  it("H. no inactive-user state exists, and mustChangePassword is not a second role system", async () => {
    const writer = harness();
    const result = await publishHomepageStudioButtons(request, {
      enabled: () => true,
      readSession: async () => ({
        user: {
          id: "editor-1",
          email: "editor@example.test",
          role: "EDITOR",
          mustChangePassword: true,
        },
      }),
      commit: writer.commit,
    });
    assert.equal(result.ok, true);
    assert.equal(writer.calls.length, 1);
  });

  it("I and J. a forged actor id or role is rejected and is not passed to the writer", async () => {
    const writer = harness();
    const forged = await publishHomepageStudioButtons(
      {
        ...request,
        actorId: "forged-actor",
        role: "DEVELOPER",
        workspaceKey: "other",
        draft: { links: [] },
      },
      {
        enabled: () => true,
        readSession: enabledReader(session("EDITOR")),
        commit: writer.commit,
      },
    );
    assert.equal(forged.ok, false);
    if (!forged.ok) assert.equal(forged.code, "INVALID_REQUEST");
    assert.equal(writer.calls.length, 0);

    const forgedRole = await publishHomepageStudioButtons(request, {
      enabled: () => true,
      readSession: enabledReader(session("VIEWER")),
      commit: writer.commit,
    });
    assert.equal(forgedRole.ok, false);
    if (!forgedRole.ok) assert.equal(forgedRole.code, "FORBIDDEN");
    assert.equal(writer.calls.length, 0);
  });

  it("K and L. authentication and authorization failures do not invoke the writer", async () => {
    const writer = harness();
    await publishHomepageStudioButtons(request, {
      enabled: () => true,
      readSession: enabledReader(new Error("session store unavailable")),
      commit: writer.commit,
    });
    await publishHomepageStudioButtons(request, {
      enabled: () => true,
      readSession: enabledReader(session("VIEWER")),
      commit: writer.commit,
    });
    assert.equal(writer.calls.length, 0);
  });
});

describe("buttons publication feature gate", () => {
  it("A and B. an absent or non-1 buttons flag does not call the writer", async () => {
    const writer = harness();
    for (const value of [undefined, "", "0", "true", "yes", "on"]) {
      restore(HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV, value);
      const result = await publishHomepageStudioButtons(request, {
        readSession: enabledReader(session("EDITOR")),
        commit: writer.commit,
      });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "DISABLED");
    }
    assert.equal(writer.calls.length, 0);
  });

  it("C and D. the epoch flag and the unified publish flag do not enable buttons publication", async () => {
    const writer = harness();
    delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
    process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
    process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = "1";
    const result = await publishHomepageStudioButtons(request, {
      readSession: enabledReader(session("EDITOR")),
      commit: writer.commit,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "DISABLED");
    assert.equal(writer.calls.length, 0);
  });

  it("E. the boundary does not enable full-document publication or public revalidation", () => {
    const source = fs.readFileSync(path.join(root, "lib/homepage-studio/buttons-publication.ts"), "utf8");
    assert.equal(/^\s*["']use server["'];?\s*$/m.test(source), false);
    assert.equal(source.includes("HOMEPAGE_STUDIO_PUBLISH"), false);
    assert.equal(source.includes("lastPublishedDocumentJson"), false);
    assert.equal(source.includes("revalidate"), false);
    assert.equal(source.includes("publishedRevision"), false);
    assert.match(source, /NODE_ENV === "production"/);
  });

  it("F through I. a disabled gate performs no writer call", async () => {
    const writer = harness();
    delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
    const result = await publishHomepageStudioButtons(request, {
      readSession: enabledReader(session("DEVELOPER")),
      commit: writer.commit,
    });
    assert.equal(result.code, "DISABLED");
    assert.equal(writer.calls.length, 0);
  });
});

describe("buttons publication request and outcomes", () => {
  it("rejects malformed counters without calling the writer or retrying", async () => {
    const writer = harness();
    const samples = [
      null,
      [],
      {},
      { expectedDraftRevision: -1, expectedCanonicalEpoch: 0, expectedGeneration: 0 },
      { expectedDraftRevision: 1.5, expectedCanonicalEpoch: 0, expectedGeneration: 0 },
      { expectedDraftRevision: "1", expectedCanonicalEpoch: 0, expectedGeneration: 0 },
      { expectedCanonicalEpoch: 0, expectedGeneration: 0 },
    ];
    for (const sample of samples) {
      const result = await publishHomepageStudioButtons(sample, {
        enabled: () => true,
        readSession: enabledReader(session("EDITOR")),
        commit: writer.commit,
      });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "INVALID_REQUEST");
    }
    assert.equal(writer.calls.length, 0);
  });

  it("maps stale writer results to conflict and does not retry", async () => {
    for (const code of ["STALE_REVISION", "STALE_GENERATION", "STALE_EPOCH"] as const) {
      const writer = harness({ ok: false, code, message: "SELECT secret FROM internal" });
      const result = await publishHomepageStudioButtons(request, {
        enabled: () => true,
        readSession: enabledReader(session("EDITOR")),
        commit: writer.commit,
      });
      assert.equal(result.ok, false);
      if (!result.ok && result.code === "CONFLICT") {
        assert.equal(result.reason, code);
        assert.equal(result.message.includes("secret"), false);
        assert.equal(result.message.includes("SELECT"), false);
      } else {
        assert.fail(result.ok ? "SUCCESS" : result.code);
      }
      assert.equal(writer.calls.length, 1);
    }
  });

  it("labels a thrown writer error as unknown and does not retry", async () => {
    const writer = harness(new Error("connection reset after COMMIT SELECT password"));
    const result = await publishHomepageStudioButtons(request, {
      enabled: () => true,
      readSession: enabledReader(session("EDITOR")),
      commit: writer.commit,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "UNKNOWN_OUTCOME");
      assert.equal(result.message.includes("password"), false);
      assert.equal(result.message.includes("COMMIT"), false);
    }
    assert.equal(writer.calls.length, 1);
  });

  it("is imported only by the Studio buttons server action", () => {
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
    const files = [
      ...walk(path.join(root, "app")),
      ...walk(path.join(root, "components")),
      ...walk(path.join(root, "lib/actions")),
    ];
    const importers = files
      .filter((file) => fs.readFileSync(file, "utf8").includes("buttons-publication"))
      .map((file) => path.relative(root, file));
    assert.deepEqual(importers, ["lib/actions/homepage-studio-buttons.ts"]);
  });
});
