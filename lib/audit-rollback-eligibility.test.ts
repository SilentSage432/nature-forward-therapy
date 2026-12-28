import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  canOfferAuditRollback,
  evaluateRuntimeRollbackEligibility,
  evaluateStaticRollbackEligibility,
} from "@/lib/audit-rollback-eligibility";
import { isDeveloper } from "@/lib/rbac";

const supportedUpdate = {
  action: "UPDATE_ARTICLE",
  entity: "BlogPost",
  entityId: "post-1",
  previousState: JSON.stringify({
    id: "post-1",
    title: "Before",
    slug: "before",
    excerpt: "Excerpt",
    content: "Body",
    category: "Practice",
    coverImage: null,
    published: false,
    publishedAt: null,
  }),
  newState: JSON.stringify({
    id: "post-1",
    title: "After",
    slug: "after",
    excerpt: "Excerpt",
    content: "Body",
    category: "Practice",
    coverImage: null,
    published: false,
    publishedAt: null,
  }),
};

describe("Activity Log revert eligibility", () => {
  it("A. accepts a supported UPDATE record with a valid before-state", () => {
    const result = evaluateStaticRollbackEligibility(supportedUpdate);
    assert.equal(result.eligible, true);
    assert.equal(canOfferAuditRollback(supportedUpdate), true);
  });

  it("B. rejects an unsupported action type", () => {
    const created = evaluateStaticRollbackEligibility({
      ...supportedUpdate,
      action: "CREATE_ARTICLE",
    });
    const deleted = evaluateStaticRollbackEligibility({
      ...supportedUpdate,
      action: "DELETE_ARTICLE",
    });
    const rolledBack = evaluateStaticRollbackEligibility({
      ...supportedUpdate,
      action: "ROLLBACK",
    });
    assert.equal(created.eligible, false);
    assert.equal(deleted.eligible, false);
    assert.equal(rolledBack.eligible, false);
    assert.equal(canOfferAuditRollback({ ...supportedUpdate, action: "DELETE_ARTICLE" }), false);
  });

  it("C. rejects an unsupported target type", () => {
    const result = evaluateStaticRollbackEligibility({
      ...supportedUpdate,
      action: "UPDATE_SPECIALTIES",
      entity: "Specialty",
      entityId: "collection",
      previousState: JSON.stringify({ specialties: [], focusTags: [] }),
    });
    assert.equal(result.eligible, false);
    if (!result.eligible) assert.equal(result.reason, "unsupported_entity");
  });

  it("D. rejects a missing before-state", () => {
    const result = evaluateStaticRollbackEligibility({
      ...supportedUpdate,
      previousState: null,
    });
    assert.equal(result.eligible, false);
    if (!result.eligible) assert.equal(result.reason, "missing_previous_state");
  });

  it("E. rejects a malformed snapshot", () => {
    const invalidJson = evaluateStaticRollbackEligibility({
      ...supportedUpdate,
      previousState: "{not-json",
    });
    const incompatible = evaluateStaticRollbackEligibility({
      ...supportedUpdate,
      previousState: JSON.stringify({ unrelated: true }),
    });
    assert.equal(invalidJson.eligible, false);
    assert.equal(incompatible.eligible, false);
    if (!invalidJson.eligible) {
      assert.equal(invalidJson.reason, "invalid_previous_state");
    }
    if (!incompatible.eligible) {
      assert.equal(incompatible.reason, "incompatible_snapshot");
    }
  });

  it("F/G/H. runtime rejects missing, already-reverted, and stale targets", () => {
    const previous = JSON.parse(supportedUpdate.previousState) as Record<
      string,
      unknown
    >;
    const currentAfter = JSON.parse(supportedUpdate.newState) as Record<
      string,
      unknown
    >;

    const missing = evaluateRuntimeRollbackEligibility({
      entity: "BlogPost",
      previous,
      newStateRaw: supportedUpdate.newState,
      current: null,
      laterAuditExists: false,
    });
    const already = evaluateRuntimeRollbackEligibility({
      entity: "BlogPost",
      previous,
      newStateRaw: supportedUpdate.newState,
      current: previous,
      laterAuditExists: true,
    });
    const stale = evaluateRuntimeRollbackEligibility({
      entity: "BlogPost",
      previous,
      newStateRaw: supportedUpdate.newState,
      current: { ...currentAfter, title: "Newer title" },
      laterAuditExists: false,
    });
    const superseded = evaluateRuntimeRollbackEligibility({
      entity: "BlogPost",
      previous,
      newStateRaw: supportedUpdate.newState,
      current: currentAfter,
      laterAuditExists: true,
    });
    const current = evaluateRuntimeRollbackEligibility({
      entity: "BlogPost",
      previous,
      newStateRaw: supportedUpdate.newState,
      current: currentAfter,
      laterAuditExists: false,
    });

    assert.equal(missing.eligible, false);
    assert.equal(already.eligible, false);
    assert.equal(stale.eligible, false);
    assert.equal(superseded.eligible, false);
    assert.equal(current.eligible, true);
    if (!missing.eligible) assert.equal(missing.reason, "missing_target");
    if (!already.eligible) assert.equal(already.reason, "already_reverted");
    if (!stale.eligible) assert.equal(stale.reason, "stale");
    if (!superseded.eligible) assert.equal(superseded.reason, "superseded");
  });

  it("I/J/K. only DEVELOPER callers are authorized for Activity rollback", () => {
    assert.equal(isDeveloper(undefined), false);
    assert.equal(isDeveloper(null), false);
    assert.equal(isDeveloper("EDITOR"), false);
    assert.equal(isDeveloper("DEVELOPER"), true);
  });

  it("L. server rollback evaluates eligibility before any restore write", () => {
    const source = readFileSync("lib/audit.ts", "utf8");
    const eligibilityAt = source.indexOf("evaluateStaticRollbackEligibility(log)");
    const lockAt = source.indexOf('FROM "BlogPost" WHERE "id" = ${entityId} FOR UPDATE');
    const runtimeAt = source.indexOf("evaluateRuntimeRollbackEligibility(");
    const firstUpdateAt = source.indexOf("tx.blogPost.update");
    assert.ok(eligibilityAt > 0);
    assert.ok(lockAt > 0);
    assert.ok(runtimeAt > lockAt);
    assert.ok(firstUpdateAt > runtimeAt);
    assert.match(source, /assertRuntimeRollbackSafe\(tx, log, eligibility\)/);
    assert.match(source, /prisma\.\$transaction/);
    assert.doesNotMatch(source, /prisma\.blogPost\.update/);
    const profileCase = source.slice(
      source.indexOf('case "PractitionerProfile"'),
      source.indexOf('case "AnnouncementBanner"'),
    );
    const practiceCase = source.slice(
      source.indexOf('case "PracticeDetail"'),
      source.indexOf("default:", source.indexOf('case "PracticeDetail"')),
    );
    assert.ok(
      profileCase.indexOf("FOR UPDATE") <
        profileCase.indexOf("assertRuntimeRollbackSafe"),
    );
    assert.ok(
      practiceCase.indexOf("FOR UPDATE") <
        practiceCase.indexOf("assertRuntimeRollbackSafe"),
    );
    assert.match(source, /message: "Rollback failed\."/);
    assert.doesNotMatch(source, /Rollback failed: \$\{error\.message\}/);
  });

  it("route authorization remains DEVELOPER-only and reads only auditId", () => {
    const route = readFileSync("app/api/admin/audit/rollback/route.ts", "utf8");
    assert.match(route, /isDeveloper\(session\.user\.role\)/);
    assert.match(route, /auditId: z\.string\(\)\.min\(1\)/);
    assert.match(route, /rollbackAuditLog\(parsed\.data\.auditId/);
    assert.doesNotMatch(route, /previousState/);
  });

  it("N. Studio Restore to Draft remains a separate supported path", () => {
    const history = readFileSync(
      "components/admin/studio/HistoryRestorePanel.tsx",
      "utf8",
    );
    const dialog = readFileSync(
      "components/admin/studio/RestoreDesignDialog.tsx",
      "utf8",
    );
    assert.match(history, /Restore to Draft/);
    assert.match(dialog, /Restore to Draft/);
    assert.doesNotMatch(history, /canOfferAuditRollback/);
    assert.doesNotMatch(dialog, /rollbackAuditLog/);
  });

  it("Activity UI offers Revert only through the shared static predicate", () => {
    const panel = readFileSync("components/admin/AuditActivityPanel.tsx", "utf8");
    assert.match(panel, /canOfferAuditRollback\(log\)/);
    assert.match(panel, /Revert to This Snapshot/);
    assert.match(panel, /Revert is not available for this entry\./);
    assert.doesNotMatch(
      panel,
      /Boolean\(log\.previousState\) && log\.action !== "ROLLBACK"/,
    );
  });
});
