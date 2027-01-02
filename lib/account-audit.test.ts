/**
 * NFT-STUDIO-010-E-C-C — account and authentication audit contracts.
 * Source, eligibility, and authorization checks. No database writes.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  canOfferAuditRollback,
  evaluateStaticRollbackEligibility,
} from "@/lib/audit-rollback-eligibility";
import { isDeveloper } from "@/lib/rbac";

const accountSource = readFileSync("lib/account-audit.ts", "utf8");
const usersRoute = readFileSync("app/api/cms/users/route.ts", "utf8");
const passwordActions = readFileSync("lib/actions/password.ts", "utf8");
const changePasswordRoute = readFileSync(
  "app/api/user/change-password/route.ts",
  "utf8",
);
const magicIssue = readFileSync("app/api/admin/magic-link/route.ts", "utf8");
const magicConsume = readFileSync("app/api/auth/magic-login/route.ts", "utf8");
const eligibilitySource = readFileSync(
  "lib/audit-rollback-eligibility.ts",
  "utf8",
);
const activityUi = readFileSync("components/admin/AuditActivityPanel.tsx", "utf8");

const accountEvents = [
  {
    action: "USER_CREATED",
    entity: "User",
    entityId: "user_created",
    previousState: null,
    newState: JSON.stringify({
      email: "created@example.test",
      role: "EDITOR",
      mustChangePassword: true,
      actorRole: "DEVELOPER",
    }),
  },
  {
    action: "PASSWORD_CHANGED",
    entity: "User",
    entityId: "user_self",
    previousState: null,
    newState: JSON.stringify({
      targetUserId: "user_self",
      targetEmail: "self@example.test",
      actorKind: "self",
      mustChangePassword: false,
    }),
  },
  {
    action: "PASSWORD_RESET",
    entity: "User",
    entityId: "user_reset",
    previousState: null,
    newState: JSON.stringify({
      targetUserId: "user_reset",
      targetEmail: "reset@example.test",
      actorKind: "admin",
      mustChangePassword: true,
      actorRole: "DEVELOPER",
    }),
  },
  {
    action: "MUST_CHANGE_PASSWORD_SET",
    entity: "User",
    entityId: "user_flag",
    previousState: null,
    newState: JSON.stringify({
      targetUserId: "user_flag",
      targetEmail: "flag@example.test",
      previousMustChangePassword: false,
      mustChangePassword: true,
      actorRole: "DEVELOPER",
    }),
  },
  {
    action: "MAGIC_LINK_ISSUED",
    entity: "MagicToken",
    entityId: "token_row",
    previousState: null,
    newState: JSON.stringify({
      targetUserId: "user_magic",
      targetEmail: "magic@example.test",
      expiresAt: "2026-12-30T00:15:00.000Z",
      actorRole: "DEVELOPER",
    }),
  },
] as const;

describe("account audit source contracts", () => {
  it("writes the five events through writeAuditLogTx inside a transaction", () => {
    assert.match(accountSource, /prisma\.\$transaction/);
    assert.match(accountSource, /writeAuditLogTx/);
    assert.match(accountSource, /FOR UPDATE/);
    assert.match(accountSource, /USER_CREATED/);
    assert.match(accountSource, /PASSWORD_CHANGED/);
    assert.match(accountSource, /PASSWORD_RESET/);
    assert.match(accountSource, /MUST_CHANGE_PASSWORD_SET/);
    assert.match(accountSource, /MAGIC_LINK_ISSUED/);
    assert.doesNotMatch(accountSource, /writeAuditLog\(/);
    assert.doesNotMatch(accountSource, /INVITATION_SENT/);
    assert.doesNotMatch(accountSource, /MAGIC_LINK_CONSUMED/);
  });

  it("routes and actions call the transactional helpers after authorization", () => {
    assert.match(usersRoute, /isDeveloper\(session\?\.user\?\.role\)/);
    assert.match(usersRoute, /createAuditedUser/);
    assert.match(usersRoute, /trustedSessionActor/);
    assert.match(passwordActions, /changeOwnPasswordAudited/);
    assert.match(passwordActions, /resetUserPasswordAudited/);
    assert.match(passwordActions, /setMustChangePasswordAudited/);
    assert.match(changePasswordRoute, /changeOwnPasswordAudited/);
    assert.match(changePasswordRoute, /userId: actor\.id/);
    assert.match(magicIssue, /issueMagicLinkAudited/);
    assert.match(magicIssue, /isDeveloper\(session\?\.user\?\.role\)/);
    assert.doesNotMatch(usersRoute, /body\.actor/);
    assert.doesNotMatch(changePasswordRoute, /raw\.userId/);
  });

  it("does not add a current-password requirement that the live paths lack", () => {
    assert.doesNotMatch(passwordActions, /currentPassword/);
    assert.doesNotMatch(changePasswordRoute, /currentPassword/);
    assert.doesNotMatch(changePasswordRoute, /compare\(/);
  });

  it("keeps magic-link delivery after token persistence and preserves 010-E-B logs", () => {
    assert.ok(
      magicIssue.indexOf("issueMagicLinkAudited") < magicIssue.indexOf("const url ="),
    );
    assert.doesNotMatch(magicIssue, /console\.info\(\s*"\[magic-link\]"/);
    assert.match(magicIssue, /console\.error\("\[magic-link\]", \{ status: "failed" \}\)/);
    assert.match(magicConsume, /\{ status: "rejected" \}/);
    assert.match(magicIssue, /randomBytes\(32\)\.toString\("hex"\)/);
    assert.match(magicIssue, /15 \* 60 \* 1000/);
  });

  it("does not store passwords, hashes, tokens, or login URLs in audit metadata", () => {
    const metadataBlocks = [...accountSource.matchAll(/newState:\s*\{[\s\S]*?\}/g)].map(
      (match) => match[0],
    );
    assert.equal(metadataBlocks.length, 6);
    for (const block of metadataBlocks) {
      assert.doesNotMatch(block, /passwordHash/);
      assert.doesNotMatch(block, /input\.token/);
      assert.doesNotMatch(block, /magic-login/);
      assert.doesNotMatch(block, /\burl\b/);
    }
    assert.match(accountSource, /targetUserId/);
    assert.match(accountSource, /actorKind: "self"/);
    assert.match(accountSource, /actorKind: "admin"/);
  });

  it("keeps developer-only account administration", () => {
    assert.equal(isDeveloper("DEVELOPER"), true);
    assert.equal(isDeveloper("EDITOR"), false);
    assert.match(passwordActions, /isDeveloper\(session\?\.user\?\.role\)/);
  });
});

describe("account events remain non-revertible", () => {
  it("R. rejects all five account events", () => {
    for (const event of accountEvents) {
      const result = evaluateStaticRollbackEligibility(event);
      assert.equal(result.eligible, false);
      assert.equal(canOfferAuditRollback(event), false);
      if (!result.eligible) {
        assert.equal(result.reason, "missing_previous_state");
      }
    }
  });

  it("does not add User or MagicToken to the 010-D rollback allowlist", () => {
    assert.match(
      eligibilitySource,
      /"BlogPost",\s*"BookshelfItem",\s*"PractitionerProfile",\s*"AnnouncementBanner",\s*"SiteConfig",\s*"PracticeDetail"/,
    );
    assert.doesNotMatch(eligibilitySource, /"User"/);
    assert.doesNotMatch(eligibilitySource, /MagicToken/);
  });

  it("keeps Activity rendering on the existing action and entity labels", () => {
    assert.match(activityUi, /\{log\.action\} · \{log\.entity\}/);
    assert.match(activityUi, /canOfferAuditRollback\(log\)/);
  });
});
