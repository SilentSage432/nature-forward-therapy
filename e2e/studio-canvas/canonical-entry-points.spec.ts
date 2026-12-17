import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FALLBACK_CONTENT } from "../../lib/types";
import { STUDIO_CANVAS_STORAGE_STATE } from "./global-setup";
import {
  H53_EPOCH_WRITES_ON,
  h53AuditCount,
  h53DbEnabled,
  h53Epoch,
  h53LiveDigest,
  h53Scalar,
  h53Sql,
} from "./h53-db";

/**
 * NFT-STUDIO-009-H5.3 — the five REAL canonical CMS mutation entry points,
 * exercised through the running Next.js server against the disposable local
 * PostgreSQL database (no mocks, no re-implemented mutation logic):
 *
 *   1. profile server action            (/admin/profile form → updateProfile)
 *   2. legacy profile API               (PUT /api/cms/profile)
 *   3. specialties API                  (PUT /api/cms/specialties)
 *   4. practice API                     (PUT /api/cms/practice)
 *   5. insurance/payments server action (/admin/details form → updateInsurancesAndPayments)
 *
 * The server's HOMEPAGE_CANONICAL_EPOCH_WRITES setting is declared by the
 * operator through STUDIO_CANVAS_H53_EPOCH_WRITES=1|0 so the same spec proves
 * both states (epoch +1 per mutation when ON, untouched when OFF).
 *
 * Self-skipping. Requires an EDITOR account (see config) plus
 * STUDIO_CANVAS_H53_DB_URL naming nft_h53_integration_test.
 */

const enabled =
  process.env.STUDIO_CANVAS_E2E === "1" &&
  Boolean(process.env.STUDIO_CANVAS_EMAIL) &&
  Boolean(process.env.STUDIO_CANVAS_PASSWORD) &&
  h53DbEnabled;

test.skip(!enabled, "Set STUDIO_CANVAS_E2E=1, editor credentials and STUDIO_CANVAS_H53_DB_URL.");
test.use({ storageState: enabled ? STUDIO_CANVAS_STORAGE_STATE : undefined });
test.describe.configure({ mode: "serial" });

const DELTA = H53_EPOCH_WRITES_ON ? 1 : 0;
const INSURANCES = FALLBACK_CONTENT.practice.insurances;

const ALL_AUDIT_ACTIONS = [
  "UPDATE_PROFILE",
  "UPDATE_BOOKING_LINK",
  "UPDATE_CONTACT",
  "UPDATE_PROFILE_CMS",
  "UPDATE_SPECIALTIES",
  "UPDATE_PRACTICE",
  "CHANGE_INSURANCE",
];

async function auditTotal(): Promise<number> {
  const rows = await Promise.all(ALL_AUDIT_ACTIONS.map(h53AuditCount));
  return rows.reduce((a, b) => a + b, 0);
}

async function tagline(): Promise<string> {
  return h53Scalar(
    `SELECT "tagline" FROM "PractitionerProfile" ORDER BY "createdAt" LIMIT 1`,
  );
}

async function specialtyTitles(): Promise<string> {
  return h53Scalar(
    `SELECT coalesce(string_agg("title", ',' ORDER BY "sortOrder"), '') FROM "Specialty"`,
  );
}

async function insuranceNames(): Promise<string> {
  return h53Scalar(
    `SELECT coalesce(string_agg("name", ',' ORDER BY "sortOrder"), '') FROM "Insurance"`,
  );
}

function splitNames(raw: string): string[] {
  return raw.length > 0 ? raw.split(",") : [];
}

async function paymentNames(): Promise<string[]> {
  const raw = await h53Scalar(
    `SELECT coalesce((SELECT "paymentMethods"::text FROM "PracticeDetail" ORDER BY "createdAt" ASC LIMIT 1), '[]')`,
  );
  const parsed = JSON.parse(raw || "[]") as unknown;
  return Array.isArray(parsed) ? parsed.map(String) : [];
}

async function putPractice(
  request: APIRequestContext,
  data: {
    expertise?: string[];
    paymentMethods?: string[];
    insurances: string[];
    therapyTypes?: string[];
    processSteps?: Array<{ title: string; description: string }>;
    expectedInsurances?: string[];
    confirmRemovedInsurances?: string[];
    expectedPayments?: string[];
    confirmRemovedPayments?: string[];
  },
) {
  const current = data.expectedInsurances ?? splitNames(await insuranceNames());
  const confirmRemovedInsurances =
    data.confirmRemovedInsurances ?? current.filter((name) => !data.insurances.includes(name));
  const currentPayments = data.expectedPayments ?? (await paymentNames());
  const paymentMethods = data.paymentMethods ?? currentPayments;
  const confirmRemovedPayments =
    data.confirmRemovedPayments ??
    currentPayments.filter((name) => !paymentMethods.includes(name));
  return request.put("/api/cms/practice", {
    data: {
      expertise: data.expertise ?? [],
      paymentMethods,
      expectedPayments: currentPayments,
      confirmRemovedPayments,
      therapyTypes: data.therapyTypes ?? [],
      processSteps: data.processSteps ?? [],
      insurances: data.insurances,
      expectedInsurances: current,
      confirmRemovedInsurances,
    },
  });
}

async function saveProfileForm(page: Page, value: string) {
  await page.goto("/admin/profile");
  await page.locator("#tagline").fill(value);
  await page.getByRole("button", { name: "Save profile" }).click();
}

async function saveDetailsForm(page: Page) {
  await page.goto("/admin/details");
  await page.getByRole("checkbox", { name: INSURANCES[0], exact: true }).click();
  await page.getByRole("button", { name: "Save insurance & payments" }).click();
}

async function installAuditFailure(actions: string[]) {
  const list = actions.map((a) => `'${a}'`).join(",");
  await h53Sql(`
    CREATE OR REPLACE FUNCTION h53_http_audit_fail() RETURNS trigger AS $f$
    BEGIN
      IF NEW."action" IN (${list}) THEN
        RAISE EXCEPTION 'h53 forced audit failure';
      END IF;
      RETURN NEW;
    END $f$ LANGUAGE plpgsql;
    DROP TRIGGER IF EXISTS h53_http_audit_fail ON "AuditLog";
    CREATE TRIGGER h53_http_audit_fail BEFORE INSERT ON "AuditLog"
      FOR EACH ROW EXECUTE FUNCTION h53_http_audit_fail();
  `);
}

async function removeAuditFailure() {
  await h53Sql(`
    DROP TRIGGER IF EXISTS h53_http_audit_fail ON "AuditLog";
    DROP FUNCTION IF EXISTS h53_http_audit_fail();
  `);
}

test.afterAll(async () => {
  if (enabled) await removeAuditFailure();
});

test.describe(`canonical entry points (epoch writes ${H53_EPOCH_WRITES_ON ? "ON" : "OFF"})`, () => {
  test("preconditions: disposable DB, H0 present, no publication state", async () => {
    expect(await h53Scalar(`SELECT current_database()`)).toBe(
      "nft_h53_integration_test",
    );
    expect(await h53Scalar(`SELECT count(*) FROM "HomepageCanonicalEpoch"`)).toBe("1");
    expect(await h53Scalar(`SELECT count(*) FROM "HomepageStudioVersion"`)).toBe("0");
  });

  test("1. profile server action: success bumps the epoch (+1 when ON, 0 when OFF)", async ({ page }) => {
    const e0 = await h53Epoch();
    const a0 = await h53AuditCount("UPDATE_PROFILE");
    const value = `entry-1 profile action ${Date.now()}`;
    await saveProfileForm(page, value);
    await expect(page.getByText("Changes saved successfully.").first()).toBeVisible();
    expect(await tagline()).toBe(value);
    expect(await h53Epoch()).toBe(e0 + DELTA);
    expect(await h53AuditCount("UPDATE_PROFILE")).toBe(a0 + 1);
  });

  test("2. legacy profile API: success bumps the epoch", async ({ request }) => {
    const e0 = await h53Epoch();
    const a0 = await h53AuditCount("UPDATE_PROFILE_CMS");
    const value = `entry-2 legacy api ${Date.now()}`;
    const res = await request.put("/api/cms/profile", { data: { tagline: value } });
    expect(res.status()).toBe(200);
    expect(await tagline()).toBe(value);
    expect(await h53Epoch()).toBe(e0 + DELTA);
    expect(await h53AuditCount("UPDATE_PROFILE_CMS")).toBe(a0 + 1);
  });

  test("3. specialties API: collection replace bumps the epoch once", async ({ request }) => {
    const e0 = await h53Epoch();
    const a0 = await h53AuditCount("UPDATE_SPECIALTIES");
    const res = await request.put("/api/cms/specialties", {
      data: {
        specialties: ["S-one", "S-two", "S-three", "S-four"].map((title) => ({
          title,
          icon: "leaf",
          description: `d ${title}`,
        })),
        focusTags: [{ label: "F-one" }, { label: "F-two" }],
      },
    });
    expect(res.status()).toBe(200);
    expect(await specialtyTitles()).toBe("S-one,S-two,S-three,S-four");
    expect(await h53Epoch()).toBe(e0 + DELTA);
    expect(await h53AuditCount("UPDATE_SPECIALTIES")).toBe(a0 + 1);
  });

  test("4. practice API: practice + insurance replacement bumps the epoch once", async ({ request }) => {
    const e0 = await h53Epoch();
    const a0 = await h53AuditCount("UPDATE_PRACTICE");
    const res = await putPractice(request, {
      expertise: ["Grief", "Anxiety"],
      paymentMethods: [FALLBACK_CONTENT.practice.paymentMethods[0]],
      insurances: [INSURANCES[0], INSURANCES[1]],
      therapyTypes: ["CBT"],
      processSteps: [{ title: "Step", description: "Begin" }],
    });
    expect(res.status()).toBe(200);
    expect(await insuranceNames()).toBe(`${INSURANCES[0]},${INSURANCES[1]}`);
    expect(await h53Epoch()).toBe(e0 + DELTA);
    expect(await h53AuditCount("UPDATE_PRACTICE")).toBe(a0 + 1);
  });

  test("5. insurance/payments server action: success bumps the epoch", async ({ page }) => {
    const e0 = await h53Epoch();
    const a0 = await h53AuditCount("CHANGE_INSURANCE");
    const before = await insuranceNames();
    await saveDetailsForm(page);
    await expect(page.getByText("Changes saved successfully.").first()).toBeVisible();
    expect(await insuranceNames()).not.toBe(before);
    expect(await h53Epoch()).toBe(e0 + DELTA);
    expect(await h53AuditCount("CHANGE_INSURANCE")).toBe(a0 + 1);
  });

  test("failed mutations do not bump the epoch (validation + not-found)", async ({ request }) => {
    const e0 = await h53Epoch();
    const digest0 = await h53LiveDigest();

    const invalid = await request.put("/api/cms/profile", { data: { location: "" } });
    expect(invalid.status()).toBe(400);

    // Not-found thrown INSIDE the transaction after the epoch lock is taken.
    await h53Sql(`
      DROP TABLE IF EXISTS h53_practice_backup;
      CREATE TABLE h53_practice_backup AS SELECT * FROM "PracticeDetail";
      DELETE FROM "PracticeDetail";
    `);
    try {
      const res = await putPractice(request, {
        expertise: ["X"],
        insurances: [INSURANCES[0]],
      });
      expect(res.status()).toBe(404);
    } finally {
      await h53Sql(`
        INSERT INTO "PracticeDetail" SELECT * FROM h53_practice_backup;
        DROP TABLE h53_practice_backup;
      `);
    }
    expect(await h53Epoch()).toBe(e0);
    expect(await h53LiveDigest()).toBe(digest0);
  });

  test("audit failure at every entry point rolls back the content mutation (H5.4: atomic in both epoch modes)", async ({
    request,
    page,
  }) => {
    await installAuditFailure(ALL_AUDIT_ACTIONS);
    try {
      type Case = {
        name: string;
        durable: boolean;
        invoke: () => Promise<{ ok: boolean }>;
      };
      const cases: Case[] = [
        {
          name: "profile action",
          durable: true,
          invoke: async () => {
            await saveProfileForm(page, `audit-fail profile ${Date.now()}`);
            const failed = page.getByText("Could not save profile changes.");
            const succeeded = page.getByText("Changes saved successfully.");
            await expect(failed.or(succeeded).first()).toBeVisible();
            return { ok: await succeeded.first().isVisible() };
          },
        },
        {
          name: "legacy profile API",
          durable: true,
          invoke: async () => {
            const res = await request.put("/api/cms/profile", {
              data: { tagline: `audit-fail legacy ${Date.now()}` },
            });
            return { ok: res.status() === 200 };
          },
        },
        {
          name: "specialties API",
          durable: true,
          invoke: async () => {
            const res = await request.put("/api/cms/specialties", {
              data: {
                specialties: [{ title: "AF", icon: "x", description: "y" }],
                focusTags: [],
              },
            });
            return { ok: res.status() === 200 };
          },
        },
        {
          name: "practice API",
          durable: true,
          invoke: async () => {
            const res = await putPractice(request, {
              expertise: ["AF"],
              insurances: [INSURANCES[2]],
            });
            return { ok: res.status() === 200 };
          },
        },
        {
          name: "insurance/payments action",
          durable: true,
          invoke: async () => {
            await saveDetailsForm(page);
            const failed = page.getByText("Could not save insurance and payment changes.");
            const succeeded = page.getByText("Changes saved successfully.");
            await expect(failed.or(succeeded).first()).toBeVisible();
            return { ok: await succeeded.first().isVisible() };
          },
        },
      ];

      for (const c of cases) {
        const e0 = await h53Epoch();
        const digest0 = await h53LiveDigest();
        const audit0 = await auditTotal();
        const result = await c.invoke();
        const label = `${c.name} (durable=${c.durable})`;
        // A failing audit never produces an audit row.
        expect(await auditTotal(), `${label}: audit rows`).toBe(audit0);
        // Epoch is never bumped by a failed audit (bump rolls back with it, or never ran).
        expect(await h53Epoch(), `${label}: epoch`).toBe(e0);
        // H5.4: audit and content share one transaction in BOTH epoch modes.
        expect(result.ok, `${label}: must report failure`).toBe(false);
        expect(await h53LiveDigest(), `${label}: live content rolled back`).toBe(digest0);
      }
    } finally {
      await removeAuditFailure();
    }
  });

  test("concurrent real mutations (API + both server actions) serialize without deadlock", async ({
    request,
    browser,
  }) => {
    const ctxA = await browser.newContext({ storageState: STUDIO_CANVAS_STORAGE_STATE });
    const ctxB = await browser.newContext({ storageState: STUDIO_CANVAS_STORAGE_STATE });
    const profilePage = await ctxA.newPage();
    const detailsPage = await ctxB.newPage();
    await profilePage.goto("/admin/profile");
    await profilePage.locator("#tagline").fill(`concurrent profile action ${Date.now()}`);
    await detailsPage.goto("/admin/details");
    const insuranceSnapshot = splitNames(await insuranceNames());
    const paymentSnapshot = await paymentNames();
    expect(insuranceSnapshot.length).toBeGreaterThan(0);
    expect(paymentSnapshot.length).toBeGreaterThan(0);

    const e0 = await h53Epoch();
    const counts0 = {
      profile: await h53AuditCount("UPDATE_PROFILE_CMS"),
      specialties: await h53AuditCount("UPDATE_SPECIALTIES"),
      practice: await h53AuditCount("UPDATE_PRACTICE"),
      action: (await h53AuditCount("UPDATE_PROFILE")) + (await h53AuditCount("CHANGE_INSURANCE")),
    };

    // Concurrent reader: collections must only ever be seen in complete states.
    let stop = false;
    const badReads: string[] = [];
    const reader = (async () => {
      while (!stop) {
        const [s, i] = await Promise.all([
          h53Scalar(`SELECT count(*) FROM "Specialty"`),
          h53Scalar(`SELECT count(*) FROM "Insurance"`),
        ]);
        // specialties: 4 (previous test) → 3 | 5 ; insurances: any state ≥ 1 and ≤ 9 but never 0
        if (!["4", "3", "5"].includes(s)) badReads.push(`specialty=${s}`);
        if (i === "0") badReads.push(`insurance=${i}`);
      }
    })();

    const N = 6;
    const calls: Array<Promise<{ status: () => number }>> = [];
    for (let i = 0; i < N; i += 1) {
      calls.push(request.put("/api/cms/profile", { data: { tagline: `storm-profile-${i}` } }));
      calls.push(
        request.put("/api/cms/specialties", {
          data: {
            specialties: Array.from({ length: i % 2 ? 3 : 5 }, (_, k) => ({
              title: `storm-${i}-${k}`,
              icon: "leaf",
              description: "d",
            })),
            focusTags: [{ label: `tag-${i}` }],
          },
        }),
      );
      calls.push(
        putPractice(request, {
          expertise: [`storm-${i}`],
          insurances: insuranceSnapshot,
          expectedInsurances: insuranceSnapshot,
          confirmRemovedInsurances: [],
        }),
      );
    }
    const clickProfile = profilePage.getByRole("button", { name: "Save profile" }).click();
    const clickDetails = detailsPage
      .getByRole("button", { name: "Save insurance & payments" })
      .click();

    const responses = await Promise.all([...calls, clickProfile, clickDetails]);
    stop = true;
    await reader;

    for (const r of responses.slice(0, N * 3)) {
      expect((r as { status: () => number }).status(), "no 5xx / deadlock from the API").toBe(200);
    }
    await expect(profilePage.getByText("Changes saved successfully.").first()).toBeVisible();
    await expect(detailsPage.getByText("Changes saved successfully.").first()).toBeVisible();
    await ctxA.close();
    await ctxB.close();

    expect(badReads, "collections observed only in complete states").toEqual([]);
    expect(await h53Epoch()).toBe(e0 + DELTA * (N * 3 + 2));
    expect((await h53AuditCount("UPDATE_PROFILE_CMS")) - counts0.profile).toBe(N);
    expect((await h53AuditCount("UPDATE_SPECIALTIES")) - counts0.specialties).toBe(N);
    expect((await h53AuditCount("UPDATE_PRACTICE")) - counts0.practice).toBe(N);
    expect(
      (await h53AuditCount("UPDATE_PROFILE")) +
        (await h53AuditCount("CHANGE_INSURANCE")) -
        counts0.action,
    ).toBe(2);
    expect(await h53Scalar(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'`)).toBe("0");
    expect(await insuranceNames()).toBe(insuranceSnapshot.join(","));
    expect(await paymentNames()).toEqual(paymentSnapshot);
  });

  test("practice API fails closed on a missing baseline, an unconfirmed removal, and a stale list", async ({
    request,
  }) => {
    const current = splitNames(await insuranceNames());
    expect(current.length).toBeGreaterThan(0);
    const epoch0 = await h53Epoch();

    const missing = await request.put("/api/cms/practice", {
      data: { expertise: ["missing-baseline"], insurances: current },
    });
    expect(missing.status()).toBe(409);
    expect(await insuranceNames()).toBe(current.join(","));

    const unconfirmed = await request.put("/api/cms/practice", {
      data: {
        expertise: ["unconfirmed"],
        insurances: current.slice(0, -1),
        expectedInsurances: current,
        confirmRemovedInsurances: [],
      },
    });
    expect(unconfirmed.status()).toBe(409);
    expect(await insuranceNames()).toBe(current.join(","));

    const removed = current.slice(0, -1);
    const confirmRemoved = current.slice(-1);
    const updated = await putPractice(request, {
      expertise: ["explicit-removal"],
      insurances: removed,
      expectedInsurances: current,
      confirmRemovedInsurances: confirmRemoved,
    });
    expect(updated.status()).toBe(200);
    expect(await insuranceNames()).toBe(removed.join(","));

    const stale = await request.put("/api/cms/practice", {
      data: {
        expertise: ["stale"],
        insurances: current,
        expectedInsurances: current,
        confirmRemovedInsurances: [],
      },
    });
    expect(stale.status()).toBe(409);
    expect(await insuranceNames()).toBe(removed.join(","));

    const restored = await putPractice(request, {
      expertise: ["restored-after-stale-check"],
      insurances: current,
      expectedInsurances: removed,
      confirmRemovedInsurances: [],
    });
    expect(restored.status()).toBe(200);
    expect(await insuranceNames()).toBe(current.join(","));
    expect(await h53Epoch()).toBe(epoch0 + DELTA * 2);
  });

  test("practice API fails closed on a stale or unconfirmed payment list", async ({ request }) => {
    const insurances = splitNames(await insuranceNames());
    const current = await paymentNames();
    expect(current.length).toBeGreaterThan(0);
    const epoch0 = await h53Epoch();

    const missing = await request.put("/api/cms/practice", {
      data: {
        expertise: ["missing-payment-baseline"],
        insurances,
        expectedInsurances: insurances,
        confirmRemovedInsurances: [],
        paymentMethods: current,
      },
    });
    expect(missing.status()).toBe(409);
    expect(await paymentNames()).toEqual(current);

    const unconfirmed = await request.put("/api/cms/practice", {
      data: {
        expertise: ["unconfirmed-payment"],
        insurances,
        expectedInsurances: insurances,
        confirmRemovedInsurances: [],
        paymentMethods: current.slice(0, -1),
        expectedPayments: current,
        confirmRemovedPayments: [],
      },
    });
    expect(unconfirmed.status()).toBe(409);
    expect(await paymentNames()).toEqual(current);

    const removed = current.slice(0, -1);
    const updated = await putPractice(request, {
      expertise: ["explicit-payment-removal"],
      insurances,
      paymentMethods: removed,
      expectedPayments: current,
      confirmRemovedPayments: current.slice(-1),
    });
    expect(updated.status()).toBe(200);
    expect(await paymentNames()).toEqual(removed);

    const stale = await request.put("/api/cms/practice", {
      data: {
        expertise: ["stale-payment"],
        insurances,
        expectedInsurances: insurances,
        confirmRemovedInsurances: [],
        paymentMethods: current,
        expectedPayments: current,
        confirmRemovedPayments: [],
      },
    });
    expect(stale.status()).toBe(409);
    expect(await paymentNames()).toEqual(removed);

    const restored = await putPractice(request, {
      expertise: ["restored-payment"],
      insurances,
      paymentMethods: current,
      expectedPayments: removed,
      confirmRemovedPayments: [],
    });
    expect(restored.status()).toBe(200);
    expect(await paymentNames()).toEqual(current);
    expect(await h53Epoch()).toBe(epoch0 + DELTA * 2);
  });
});
