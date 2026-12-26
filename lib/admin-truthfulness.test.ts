import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  authSecretLabel,
  databaseCheckLabel,
  endpointCheckLabel,
} from "./admin-status-labels";
import {
  CMS_EXPORT_EXCLUDED,
  CMS_EXPORT_INCLUDED,
  CMS_EXPORT_RESTORE_LIMIT,
  CMS_EXPORT_SUMMARY,
} from "./cms-export-disclosure";

function read(rel: string): string {
  return readFileSync(rel, "utf8");
}

const overview = read("components/admin/DeveloperDashboard.tsx");
const editorHome = read("components/admin/EditorDashboard.tsx");
const supportDrawer = read("components/admin/SupportChatDrawer.tsx");
const supportAction = read("lib/actions/support.ts");
const diagnosticsPage = read("app/admin/diagnostics/page.tsx");
const diagnosticsPanel = read("components/admin/DiagnosticsPanel.tsx");
const backupPage = read("app/admin/backup/page.tsx");
const backupPanel = read("components/admin/BackupExportPanel.tsx");
const backupRoute = read("app/api/admin/backup/route.ts");
const backupBuilder = read("lib/admin-ops.ts");
const diagnosticsRoute = read("app/api/admin/diagnostics/route.ts");
const health = read("lib/system-health.ts");
const sidebar = read("components/admin/AdminSidebar.tsx");
const auditPanel = read("components/admin/AuditActivityPanel.tsx");
const rollback = read("lib/audit.ts");

describe("admin operational truth wording", () => {
  it("maps existing status tokens to honest display labels", () => {
    assert.equal(databaseCheckLabel("Operational"), "Check succeeded");
    assert.equal(databaseCheckLabel("Degraded"), "Check slow");
    assert.equal(databaseCheckLabel("Unavailable"), "Check failed");
    assert.equal(authSecretLabel("Active"), "Configured");
    assert.equal(authSecretLabel("Misconfigured"), "Missing");
    assert.equal(endpointCheckLabel("not-configured", false), "Not configured");
    assert.equal(endpointCheckLabel("reachable", true), "Endpoint responded");
    assert.equal(endpointCheckLabel("unreachable", false), "Check failed");
  });

  it("removes unsupported presence, live, and authentication-success claims", () => {
    assert.equal(supportDrawer.includes("Developer Online"), false);
    assert.equal(editorHome.includes("Practice portal live"), false);
    assert.equal(overview.includes("Authentication: Active"), false);
    assert.equal(overview.includes("System Health Monitor"), false);
    assert.equal(overview.includes("Live infrastructure"), false);
    assert.match(editorHome, /Practice portal/);
    assert.match(overview, /Auth secret:/);
    assert.match(overview, /Operations snapshot/);
    assert.match(supportAction, /Delivery is not confirmed/);
    assert.equal(supportAction.includes("Message received"), false);
  });

  it("describes diagnostics as on-demand endpoint checks", () => {
    assert.match(diagnosticsPage, /On-demand external endpoint checks/);
    assert.match(diagnosticsPanel, /On-demand HTTP checks/);
    assert.match(diagnosticsPanel, /Last checked/);
    assert.match(diagnosticsPanel, /Endpoint responded/);
    assert.match(diagnosticsPanel, /Check failed/);
    assert.equal(diagnosticsPage.includes("website health"), false);
    assert.equal(diagnosticsPanel.includes("continuous"), false);
    assert.match(
      diagnosticsPage,
      /does not prove booking, email delivery, or website/,
    );
  });

  it("identifies the download as a partial CMS JSON export with exclusions and no restore", () => {
    assert.match(CMS_EXPORT_SUMMARY, /partial JSON export/);
    assert.match(CMS_EXPORT_SUMMARY, /not a full website backup/);
    assert.match(CMS_EXPORT_RESTORE_LIMIT, /no in-app restore/);
    for (const item of [
      "Homepage Studio state",
      "Theme state",
      "Published button placements",
      "Media files",
      "Audit history",
      "Authentication credentials, including passwords",
      "Deployment configuration",
    ] as const) {
      assert.equal(
        (CMS_EXPORT_EXCLUDED as readonly string[]).includes(item),
        true,
        item,
      );
    }
    assert.equal(
      CMS_EXPORT_INCLUDED.includes("Site title and description"),
      true,
    );
    assert.match(backupPage, /CMS Content Export/);
    assert.match(backupPanel, /Download CMS export \(JSON\)/);
    assert.match(sidebar, /CMS Content Export/);
    assert.equal(backupPage.includes("Site Backups"), false);
    assert.equal(overview.includes("full CMS snapshot"), false);
  });

  it("keeps the existing export action and backup implementation", () => {
    assert.match(backupPanel, /fetch\("\/api\/admin\/backup"\)/);
    assert.match(overview, /fetch\("\/api\/admin\/backup"\)/);
    assert.match(backupRoute, /buildSiteBackup\(\)/);
    assert.match(backupRoute, /nature-forward-backup-/);
    assert.match(backupBuilder, /prisma\.practitionerProfile\.findMany\(\)/);
    assert.equal(backupBuilder.includes("passwordHash"), false);
    assert.equal(backupBuilder.includes("prisma.auditLog"), false);
    assert.equal(backupBuilder.includes("prisma.siteDesignState"), false);
    assert.equal(backupBuilder.includes("prisma.homepageStudioState"), false);
    assert.equal(backupBuilder.includes("prisma.externalLink"), false);
  });

  it("does not change health calculation, diagnostic probes, revert, or audit rollback", () => {
    assert.match(health, /dbStatus = responseTimeMs > 1500 \? "Degraded" : "Operational"/);
    assert.match(health, /authStatus = process\.env\.AUTH_SECRET \? "Active" : "Misconfigured"/);
    assert.match(diagnosticsRoute, /psychologytoday\.com/);
    assert.match(diagnosticsRoute, /https:\/\/privateemail\.com/);
    assert.match(diagnosticsRoute, /timeout = setTimeout\(\(\) => controller\.abort\(\), 5000\)/);
    assert.match(auditPanel, /Revert to This Snapshot/);
    assert.match(rollback, /export async function rollbackAuditLog/);
    assert.match(supportAction, /console\.info\("\[support-request\]"/);
  });
});
