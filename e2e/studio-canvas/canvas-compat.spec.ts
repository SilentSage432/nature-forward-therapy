import { expect, test, type Page } from "@playwright/test";
import { STUDIO_CANVAS_STORAGE_STATE } from "./global-setup";
import {
  h53AuditCount,
  h53DbEnabled,
  h53Epoch,
  h53LiveDigest,
  h53Scalar,
  h53Sql,
} from "./h53-db";

/**
 * NFT-STUDIO-009-H5.4 — F2 in a real browser against the disposable local
 * PostgreSQL database: canonical insurance values that Homepage Studio cannot
 * represent must (1) be named to the operator, (2) never be changed or dropped
 * by Studio, (3) keep draft initialization fail-closed, and (4) stay in place
 * when Details is saved. Removing one is an explicit uncheck, after which
 * initialization succeeds.
 *
 * Self-skipping like the other H5.3 persistence specs.
 */

const enabled =
  process.env.STUDIO_CANVAS_E2E === "1" &&
  Boolean(process.env.STUDIO_CANVAS_EMAIL) &&
  Boolean(process.env.STUDIO_CANVAS_PASSWORD) &&
  h53DbEnabled &&
  process.env.STUDIO_CANVAS_H0_APPLIED === "1";

test.skip(!enabled, "Needs E2E env, editor credentials, H0-applied disposable DB URL.");
test.use({ storageState: enabled ? STUDIO_CANVAS_STORAGE_STATE : undefined });
test.describe.configure({ mode: "serial" });

const UNSUPPORTED = "H54 Unsupported Plan";

async function openCanvas(page: Page) {
  await page.goto("/admin/studio/canvas");
  await expect(page.getByTestId("canvas-workspace")).toBeVisible();
}

async function insuranceNames(): Promise<string[]> {
  return (await h53Sql(`SELECT "name" FROM "Insurance" ORDER BY "sortOrder"`)).map((r) => r[0]);
}

test.describe("F2: unsupported canonical insurance (real PostgreSQL)", () => {
  let curated: string[] = [];

  test("setup: no draft; one unsupported insurance stored directly (operator-style data problem)", async () => {
    await h53Sql(`DELETE FROM "HomepageStudioState"`);
    curated = await insuranceNames();
    expect(curated.length).toBeGreaterThan(0);
    await h53Sql(
      `INSERT INTO "Insurance"("id","name","sortOrder","updatedAt") VALUES ('h54-unsupported','${UNSUPPORTED}',${curated.length},CURRENT_TIMESTAMP)`,
    );
    expect(await insuranceNames()).toContain(UNSUPPORTED);
  });

  test("canvas names the unsupported value up front; creating a draft stays fail-closed and changes nothing", async ({
    page,
  }) => {
    const digest0 = await h53LiveDigest();
    const epoch0 = await h53Epoch();
    const audit0 = Number(await h53Scalar(`SELECT count(*) FROM "AuditLog"`));

    await openCanvas(page);
    await expect(page.getByTestId("notice-live-error")).toContainText(UNSUPPORTED);
    await expect(page.getByTestId("notice-live-error")).toContainText("Nothing was changed or removed");

    await page.getByTestId("ensure-draft").click();
    const unavailable = page.getByTestId("notice-unavailable");
    await expect(unavailable).toBeVisible();
    await unavailable.getByRole("button", { name: "Details" }).click();
    await expect(unavailable).toContainText(UNSUPPORTED);

    expect(Number(await h53Scalar(`SELECT count(*) FROM "HomepageStudioState"`))).toBe(0);
    expect(await h53LiveDigest(), "canonical data untouched").toBe(digest0);
    expect(await h53Epoch()).toBe(epoch0);
    expect(Number(await h53Scalar(`SELECT count(*) FROM "AuditLog"`))).toBe(audit0);
    expect(await insuranceNames()).toContain(UNSUPPORTED);
  });

  test("Details keeps an outside plan on an ordinary save, and removes it only when unchecked", async ({
    page,
  }) => {
    await page.goto("/admin/details");
    const outside = page.getByRole("checkbox", { name: UNSUPPORTED });
    await expect(outside).toBeChecked();
    await expect(page.getByText("Outside the curated list").first()).toBeVisible();
    await expect(page.getByText("Checked means keep it.")).toBeVisible();

    await page.getByRole("button", { name: "Save insurance & payments" }).click();
    await expect(page.getByText("Changes saved successfully.")).toBeVisible();
    expect(await insuranceNames()).toContain(UNSUPPORTED);

    await openCanvas(page);
    await expect(page.getByTestId("notice-live-error")).toContainText(UNSUPPORTED);
    await expect(page.getByTestId("notice-live-error")).toContainText("Nothing was changed or removed");

    await page.goto("/admin/details");
    await page.getByRole("checkbox", { name: UNSUPPORTED }).uncheck();
    await page.getByRole("button", { name: "Save insurance & payments" }).click();
    await expect(page.getByText("Changes saved successfully.")).toBeVisible();
    expect(await insuranceNames()).not.toContain(UNSUPPORTED);

    const previous = await h53Scalar(
      `SELECT "previousState" FROM "AuditLog" WHERE "action"='CHANGE_INSURANCE' ORDER BY "createdAt" DESC LIMIT 1`,
    );
    expect(previous).toContain(UNSUPPORTED);

    await openCanvas(page);
    await expect(page.getByTestId("notice-live-error")).toHaveCount(0);
    await page.getByTestId("ensure-draft").click();
    await expect(page.getByTestId("draft-status-storage")).toContainText("Draft (private) · revision 0");
    expect(Number(await h53Scalar(`SELECT count(*) FROM "HomepageStudioState"`))).toBe(1);
    expect(await h53AuditCount("ENSURE_HOMEPAGE_STUDIO_DRAFT")).toBeGreaterThan(0);
  });

  test("cleanup: remove the draft created by this spec", async () => {
    await h53Sql(`DELETE FROM "HomepageStudioState"`);
    await h53Sql(`DELETE FROM "Insurance" WHERE "id"='h54-unsupported'`);
  });

  test("Details keeps an outside payment method, and removes it only when unchecked", async ({
    page,
  }) => {
    const method = "H55 Outside Method";
    await h53Sql(`DELETE FROM "HomepageStudioState"`);
    await h53Sql(`
      UPDATE "PracticeDetail"
      SET "paymentMethods" = "paymentMethods"::jsonb || jsonb_build_array('${method}')
      WHERE "id" = (SELECT "id" FROM "PracticeDetail" ORDER BY "createdAt" ASC LIMIT 1)
    `);

    await page.goto("/admin/details");
    const outside = page.getByRole("checkbox", { name: method });
    await expect(outside).toBeChecked();
    await expect(page.getByText("Saved method. Outside the curated list.").first()).toBeVisible();

    await page.getByRole("button", { name: "Save insurance & payments" }).click();
    await expect(page.getByText("Changes saved successfully.")).toBeVisible();
    expect(await h53Scalar(`SELECT "paymentMethods"::text FROM "PracticeDetail" ORDER BY "createdAt" ASC LIMIT 1`)).toContain(method);

    await openCanvas(page);
    await expect(page.getByTestId("notice-live-error")).toContainText(method);
    await expect(page.getByTestId("notice-live-error")).toContainText("Nothing was changed or removed");

    await page.goto("/admin/details");
    await page.getByRole("checkbox", { name: method }).uncheck();
    await page.getByRole("button", { name: "Save insurance & payments" }).click();
    await expect(page.getByText("Changes saved successfully.")).toBeVisible();
    expect(await h53Scalar(`SELECT "paymentMethods"::text FROM "PracticeDetail" ORDER BY "createdAt" ASC LIMIT 1`)).not.toContain(method);

    await openCanvas(page);
    await expect(page.getByTestId("notice-live-error")).toHaveCount(0);
    await page.getByTestId("ensure-draft").click();
    await expect(page.getByTestId("draft-status-storage")).toContainText("Draft (private) · revision 0");
    await h53Sql(`DELETE FROM "HomepageStudioState"`);
  });
});
