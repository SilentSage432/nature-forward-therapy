/**
 * NFT-STUDIO-010-E-C-B — maintenance and session-epoch audit contracts.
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

const settingsSource = readFileSync("lib/system-settings.ts", "utf8");
const routeSource = readFileSync("app/api/admin/maintenance/route.ts", "utf8");
const eligibilitySource = readFileSync(
  "lib/audit-rollback-eligibility.ts",
  "utf8",
);
const magicIssue = readFileSync("app/api/admin/magic-link/route.ts", "utf8");
const magicConsume = readFileSync("app/api/auth/magic-login/route.ts", "utf8");
const authSource = readFileSync("lib/auth.ts", "utf8");

const opsEvents = [
  {
    action: "MAINTENANCE_ENABLED",
    entity: "SystemSetting",
    entityId: "MAINTENANCE_MODE",
    previousState: null,
    newState: JSON.stringify({
      previousEnabled: false,
      enabled: true,
      messageChanged: false,
      actorRole: "DEVELOPER",
    }),
  },
  {
    action: "MAINTENANCE_DISABLED",
    entity: "SystemSetting",
    entityId: "MAINTENANCE_MODE",
    previousState: null,
    newState: JSON.stringify({
      previousEnabled: true,
      enabled: false,
      messageChanged: false,
      actorRole: "DEVELOPER",
    }),
  },
  {
    action: "MAINTENANCE_MESSAGE_UPDATED",
    entity: "SystemSetting",
    entityId: "MAINTENANCE_MODE",
    previousState: null,
    newState: JSON.stringify({
      previousEnabled: true,
      enabled: true,
      messageChanged: true,
      actorRole: "DEVELOPER",
    }),
  },
  {
    action: "SESSION_EPOCH_BUMPED",
    entity: "SystemSetting",
    entityId: "SESSION_EPOCH",
    previousState: null,
    newState: JSON.stringify({
      previousEpoch: 3,
      nextEpoch: 4,
      actorRole: "DEVELOPER",
    }),
  },
] as const;

describe("ops audit source contracts", () => {
  it("writes maintenance and epoch events through writeAuditLogTx inside a transaction", () => {
    assert.match(settingsSource, /prisma\.\$transaction/);
    assert.match(settingsSource, /writeAuditLogTx/);
    assert.match(settingsSource, /FOR UPDATE/);
    assert.match(settingsSource, /MAINTENANCE_ENABLED/);
    assert.match(settingsSource, /MAINTENANCE_DISABLED/);
    assert.match(settingsSource, /MAINTENANCE_MESSAGE_UPDATED/);
    assert.match(settingsSource, /SESSION_EPOCH_BUMPED/);
    assert.doesNotMatch(settingsSource, /writeAuditLog\(/);
    assert.doesNotMatch(settingsSource, /ALL_SESSIONS_TERMINATED/);
    assert.doesNotMatch(settingsSource, /SESSION_FLUSHED/);
  });

  it("keeps cache revalidation and the in-process epoch cache after commit", () => {
    const bump = settingsSource.slice(
      settingsSource.indexOf("export async function bumpSessionEpoch"),
    );
    assert.ok(bump.indexOf("prisma.$transaction") < bump.indexOf("sessionEpochCache"));
    const forceOff = routeSource.slice(
      routeSource.indexOf('if (action === "off")'),
      routeSource.indexOf("const maintenance = await getMaintenanceMode()"),
    );
    const postMaintenance = routeSource.slice(
      routeSource.indexOf("const maintenance = await setMaintenanceMode(enabled, message, actor)"),
    );
    assert.ok(
      forceOff.indexOf("setMaintenanceMode") <
        forceOff.indexOf("revalidateMaintenanceSurfaces"),
    );
    assert.ok(
      postMaintenance.indexOf("setMaintenanceMode") <
        postMaintenance.indexOf("revalidateMaintenanceSurfaces"),
    );
  });

  it("attributes mutations to the authenticated developer and rejects others", () => {
    assert.match(routeSource, /isDeveloper\(session\?\.user\?\.role\)/);
    assert.match(routeSource, /session\?\.user\?\.id/);
    assert.match(routeSource, /session\?\.user\?\.email/);
    assert.match(routeSource, /setMaintenanceMode\(false, undefined, actor\)/);
    assert.match(routeSource, /bumpSessionEpoch\(actor\)/);
    assert.match(routeSource, /setMaintenanceMode\(enabled, message, actor\)/);
    assert.doesNotMatch(routeSource, /body\.userId/);
    assert.doesNotMatch(routeSource, /body\.actor/);
    assert.equal(isDeveloper("DEVELOPER"), true);
    assert.equal(isDeveloper("EDITOR"), false);
    assert.equal(isDeveloper(undefined), false);
  });

  it("does not store the maintenance message or session secrets in audit metadata", () => {
    const maintenanceWriter = settingsSource.slice(
      settingsSource.indexOf("export async function setMaintenanceMode"),
      settingsSource.indexOf("export async function getSessionEpoch"),
    );
    assert.match(maintenanceWriter, /previousEnabled/);
    assert.match(maintenanceWriter, /messageChanged/);
    assert.doesNotMatch(maintenanceWriter, /message: next\.message/);
    assert.doesNotMatch(maintenanceWriter, /password/);
    assert.doesNotMatch(maintenanceWriter, /token/);
  });
});

describe("ops events remain non-revertible", () => {
  it("P. rejects all four operations events", () => {
    for (const event of opsEvents) {
      const result = evaluateStaticRollbackEligibility(event);
      assert.equal(result.eligible, false);
      assert.equal(canOfferAuditRollback(event), false);
      if (!result.eligible) {
        assert.equal(result.reason, "missing_previous_state");
      }
    }
  });

  it("does not add SystemSetting to the 010-D rollback allowlist", () => {
    assert.match(
      eligibilitySource,
      /"BlogPost",\s*"BookshelfItem",\s*"PractitionerProfile",\s*"AnnouncementBanner",\s*"SiteConfig",\s*"PracticeDetail"/,
    );
    assert.doesNotMatch(eligibilitySource, /SystemSetting/);
  });
});

describe("010-E-B logging protection remains unchanged", () => {
  it("R. keeps magic-link issuance and consumption logs free of credentials", () => {
    assert.doesNotMatch(magicIssue, /console\.info\(\s*"\[magic-link\]"/);
    assert.match(magicIssue, /console\.error\("\[magic-link\]", \{ status: "failed" \}\)/);
    assert.match(magicConsume, /\{ status: "rejected" \}/);
    assert.match(authSource, /Fail closed/);
    assert.doesNotMatch(routeSource, /magic-login\?token=/);
  });
});
