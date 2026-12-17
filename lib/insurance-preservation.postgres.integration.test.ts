/**
 * NFT-STUDIO-009-H5.5 — insurance preservation on disposable local PostgreSQL.
 *
 * Proves the preservation decision inside `runHomepageCmsMutation`:
 * supported, unsupported, and mixed lists; an unrelated practice-field write;
 * explicit removal; stale and unconfirmed conflicts; concurrent replacements;
 * audit-failure rollback; epoch writes on and off; Studio init stays fail-closed.
 *
 * Runs only when HOMEPAGE_STUDIO_TEST_DATABASE_URL names nft_h53_integration_test.
 * The process gate rejects a missing override and any non-loopback target.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";
import {
  InsurancePreservationError,
  assertInsuranceReplacement,
  assertPaymentReplacement,
  detailsInsuranceRequest,
  detailsPaymentRequest,
} from "@/lib/insurance-preservation";
import {
  H53_DISPOSABLE_DATABASE_NAME,
  assertH53ProcessDatabaseEnvironment,
} from "@/lib/homepage-studio/test-db-guard";
import { fingerprintDatabaseUrl } from "@/lib/site-design/test-db-guard";

const rawUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";

function namesH53Database(url: string): boolean {
  if (!url) return false;
  try {
    return fingerprintDatabaseUrl(url).database === H53_DISPOSABLE_DATABASE_NAME;
  } catch {
    return false;
  }
}

const enabled = namesH53Database(rawUrl);

if (enabled) {
  process.env.DATABASE_URL = rawUrl;
  process.env.DIRECT_URL = rawUrl;
  assertH53ProcessDatabaseEnvironment(process.env);
}

type EpochMod = typeof import("@/lib/homepage-studio/canonical-epoch");
type ServiceMod = typeof import("@/lib/homepage-studio/service");

const FLAG = "HOMEPAGE_CANONICAL_EPOCH_WRITES";
const actor = { id: "h55-editor", email: "h55@example.test" };
const outside = "H55 Outside Plan";
const outsideMethod = "H55 Outside Method";

let probe: PrismaClient;
let epochMod: EpochMod;
let service: ServiceMod;
let appPrismaDisconnect: (() => Promise<void>) | null = null;
let savedNames: string[] = [];
let savedPayments: string[] = [];
let savedFlag: string | undefined;

function setEpochWrites(on: boolean) {
  if (on) process.env[FLAG] = "1";
  else delete process.env[FLAG];
}

async function insuranceNames(): Promise<string[]> {
  return (await probe.insurance.findMany({ orderBy: { sortOrder: "asc" } })).map((row) => row.name);
}

async function paymentNames(): Promise<string[]> {
  const practice = await probe.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  return Array.isArray(practice.paymentMethods) ? practice.paymentMethods.map(String) : [];
}

async function setPayments(names: string[]) {
  const practice = await probe.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  await probe.practiceDetail.update({
    where: { id: practice.id },
    data: { paymentMethods: names },
  });
}

async function setInsurances(names: string[]) {
  await probe.insurance.deleteMany();
  if (names.length > 0) {
    await probe.insurance.createMany({
      data: names.map((name, sortOrder) => ({ name, sortOrder })),
    });
  }
}

async function epochValue(): Promise<number> {
  const rows = await probe.$queryRawUnsafe<Array<{ epoch: number }>>(
    `SELECT "epoch" FROM "HomepageCanonicalEpoch" WHERE "key"='default'`,
  );
  return rows[0].epoch;
}

async function writePreserved(input: {
  expected: readonly string[] | null;
  requested: readonly string[];
  explicitRemovals: readonly string[];
  marker: string;
}) {
  return epochMod.runHomepageCmsMutation({
    actor,
    run: async (tx) => {
      const practice = await tx.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
      await tx.$executeRaw`SELECT 1 FROM "PracticeDetail" WHERE "id" = ${practice.id} FOR UPDATE`;
      const previous = await tx.insurance.findMany({ orderBy: { sortOrder: "asc" } });
      const stored = previous.map((row) => row.name);
      const next = assertInsuranceReplacement({
        stored,
        expected: input.expected,
        requested: input.requested,
        explicitRemovals: input.explicitRemovals,
      });
      await tx.practiceDetail.update({
        where: { id: practice.id },
        data: { expertise: [input.marker] },
      });
      await tx.insurance.deleteMany();
      if (next.length > 0) {
        await tx.insurance.createMany({
          data: next.map((name, sortOrder) => ({ name, sortOrder })),
        });
      }
      return { id: practice.id, previous, next };
    },
    resolveAudit: (result) => ({
      action: "UPDATE_PRACTICE",
      entity: "PracticeDetail",
      entityId: result.id,
      previousState: { insurances: result.previous.map((row) => row.name) },
      newState: { insurances: result.next },
    }),
  });
}

async function writePayments(input: {
  expected: readonly string[] | null;
  requested: readonly string[];
  explicitRemovals: readonly string[];
  marker: string;
}) {
  return epochMod.runHomepageCmsMutation({
    actor,
    run: async (tx) => {
      const practice = await tx.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
      await tx.$executeRaw`SELECT 1 FROM "PracticeDetail" WHERE "id" = ${practice.id} FOR UPDATE`;
      const stored = Array.isArray(practice.paymentMethods) ? practice.paymentMethods.map(String) : [];
      const next = assertPaymentReplacement({
        stored,
        expected: input.expected,
        requested: input.requested,
        explicitRemovals: input.explicitRemovals,
      });
      await tx.practiceDetail.update({
        where: { id: practice.id },
        data: { paymentMethods: next, expertise: [input.marker] },
      });
      return { id: practice.id, previous: stored, next };
    },
    resolveAudit: (result) => ({
      action: "UPDATE_PRACTICE",
      entity: "PracticeDetail",
      entityId: result.id,
      previousState: { paymentMethods: result.previous },
      newState: { paymentMethods: result.next },
    }),
  });
}

describe(
  "H5.5 insurance preservation (disposable local PostgreSQL)",
  { skip: !enabled },
  () => {
    before(async () => {
      savedFlag = process.env[FLAG];
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      const prismaMod = await import("@/lib/prisma");
      appPrismaDisconnect = () => prismaMod.prisma.$disconnect();
      epochMod = await import("@/lib/homepage-studio/canonical-epoch");
      service = await import("@/lib/homepage-studio/service");
      const practice = await probe.practiceDetail.findFirst({ orderBy: { createdAt: "asc" } });
      assert.ok(practice, "disposable database has no PracticeDetail row");
      savedNames = await insuranceNames();
      savedPayments = await paymentNames();
      const epochRows = await probe.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT count(*)::int AS n FROM "HomepageCanonicalEpoch"`,
      );
      assert.equal(epochRows[0].n, 1);
    });

    after(async () => {
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h55_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h55_audit_fail()`);
      await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h55_payment_audit_fail ON "AuditLog"`);
      await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h55_payment_audit_fail()`);
      await setInsurances(savedNames);
      await setPayments(savedPayments);
      await probe.homepageStudioState.deleteMany();
      if (savedFlag === undefined) delete process.env[FLAG];
      else process.env[FLAG] = savedFlag;
      await probe.$disconnect();
      if (appPrismaDisconnect) await appPrismaDisconnect();
    });

    it("keeps supported, unsupported, and mixed lists, including an unrelated field write", async () => {
      const curated = INSURANCE_OPTIONS[0];
      const mixed = [curated, outside, INSURANCE_OPTIONS[1]];
      await setInsurances(mixed);
      setEpochWrites(false);
      const epoch0 = await epochValue();

      const decision = detailsInsuranceRequest({
        stored: mixed,
        curatedSelected: [curated, INSURANCE_OPTIONS[1]],
        keptOutsideCurated: [outside],
        reviewedOutsideCurated: [outside],
        curatedOptions: INSURANCE_OPTIONS,
      });
      await writePreserved({
        expected: mixed,
        requested: decision.requested,
        explicitRemovals: decision.explicitRemovals,
        marker: "unrelated-field",
      });

      assert.deepEqual(await insuranceNames(), mixed);
      assert.equal(await epochValue(), epoch0);
      const expertise = await probe.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
      assert.deepEqual(expertise.expertise, ["unrelated-field"]);
    });

    it("removes a plan only when the removal is explicit", async () => {
      const stored = [INSURANCE_OPTIONS[0], outside];
      await setInsurances(stored);
      await assert.rejects(
        () =>
          writePreserved({
            expected: stored,
            requested: [INSURANCE_OPTIONS[0]],
            explicitRemovals: [],
            marker: "unconfirmed",
          }),
        (error: unknown) => error instanceof InsurancePreservationError && error.code === "UNCONFIRMED_REMOVAL",
      );
      assert.deepEqual(await insuranceNames(), stored);

      await writePreserved({
        expected: stored,
        requested: [INSURANCE_OPTIONS[0]],
        explicitRemovals: [outside],
        marker: "explicit",
      });
      assert.deepEqual(await insuranceNames(), [INSURANCE_OPTIONS[0]]);
    });

    it("rejects a stale baseline and keeps the newer list", async () => {
      const stored = [INSURANCE_OPTIONS[0], outside];
      await setInsurances(stored);
      await assert.rejects(
        () =>
          writePreserved({
            expected: [INSURANCE_OPTIONS[0]],
            requested: [INSURANCE_OPTIONS[0]],
            explicitRemovals: [],
            marker: "stale",
          }),
        (error: unknown) => error instanceof InsurancePreservationError && error.code === "STALE",
      );
      assert.deepEqual(await insuranceNames(), stored);
      const expertise = await probe.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
      assert.notDeepEqual(expertise.expertise, ["stale"]);
    });

    for (const epochOn of [false, true]) {
      it(`rolls back the insurance write when the audit insert fails (epoch writes ${epochOn ? "ON" : "OFF"})`, async () => {
        setEpochWrites(epochOn);
        const stored = [INSURANCE_OPTIONS[0], outside];
        await setInsurances(stored);
        const epoch0 = await epochValue();
        await probe.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION h55_audit_fail() RETURNS trigger AS $f$
          BEGIN
            IF NEW."action" = 'UPDATE_PRACTICE' THEN
              RAISE EXCEPTION 'h55 forced audit insert failure';
            END IF;
            RETURN NEW;
          END $f$ LANGUAGE plpgsql`);
        await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h55_audit_fail ON "AuditLog"`);
        await probe.$executeRawUnsafe(`CREATE TRIGGER h55_audit_fail BEFORE INSERT ON "AuditLog"
          FOR EACH ROW EXECUTE FUNCTION h55_audit_fail()`);
        try {
          await assert.rejects(() =>
            writePreserved({
              expected: stored,
              requested: [INSURANCE_OPTIONS[0]],
              explicitRemovals: [outside],
              marker: "audit-fail",
            }),
          );
          assert.deepEqual(await insuranceNames(), stored);
          assert.equal(await epochValue(), epoch0);
        } finally {
          await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h55_audit_fail ON "AuditLog"`);
          await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h55_audit_fail()`);
        }
      });

      it(`bumps the epoch only when epoch writes are ${epochOn ? "ON" : "OFF"} for a successful preservation`, async () => {
        setEpochWrites(epochOn);
        const stored = [INSURANCE_OPTIONS[2], INSURANCE_OPTIONS[3]];
        await setInsurances(stored);
        const epoch0 = await epochValue();
        const result = await writePreserved({
          expected: stored,
          requested: stored,
          explicitRemovals: [],
          marker: epochOn ? "epoch-on" : "epoch-off",
        });
        assert.deepEqual(await insuranceNames(), stored);
        assert.equal(await epochValue(), epoch0 + (epochOn ? 1 : 0));
        assert.equal(result.canonicalEpoch, epochOn ? epoch0 + 1 : null);
      });
    }

    it("serializes two conflicting replacements so the stored list is exactly one caller's list", async () => {
      const stored = [INSURANCE_OPTIONS[0], outside];
      await setInsurances(stored);
      const keep = [INSURANCE_OPTIONS[0]];
      const extend = [INSURANCE_OPTIONS[0], outside, INSURANCE_OPTIONS[4]];
      const results = await Promise.allSettled([
        writePreserved({
          expected: stored,
          requested: keep,
          explicitRemovals: [outside],
          marker: "concurrent-a",
        }),
        writePreserved({
          expected: stored,
          requested: extend,
          explicitRemovals: [],
          marker: "concurrent-b",
        }),
      ]);
      const fulfilled = results.filter((result) => result.status === "fulfilled");
      const rejected = results.filter((result) => result.status === "rejected");
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      const reason = (rejected[0] as PromiseRejectedResult).reason;
      assert.ok(reason instanceof InsurancePreservationError);
      assert.equal(reason.code, "STALE");
      const names = await insuranceNames();
      assert.ok(
        JSON.stringify(names) === JSON.stringify(keep) || JSON.stringify(names) === JSON.stringify(extend),
      );
      assert.equal(names.filter((name) => name === outside).length <= 1, true);
    });

    it("Studio initialization still fails closed while the unsupported plan is preserved", async () => {
      const stored = [INSURANCE_OPTIONS[0], outside];
      await setInsurances(stored);
      await probe.homepageStudioState.deleteMany();
      const before = await insuranceNames();
      const result = await service.ensureHomepageStudioWorkspace(actor);
      assert.equal(result.ok, false);
      if (result.ok || result.code !== "UNSUPPORTED_CANONICAL_CONTENT") {
        assert.fail("expected UNSUPPORTED_CANONICAL_CONTENT");
      }
      assert.deepEqual(result.unsupported[0]?.values, [outside]);
      assert.match(result.message, /Nothing was changed or removed/);
      assert.deepEqual(await insuranceNames(), before);
      assert.equal(await probe.homepageStudioState.count(), 0);

      await writePreserved({
        expected: stored,
        requested: [INSURANCE_OPTIONS[0]],
        explicitRemovals: [outside],
        marker: "reconciled",
      });
      const ready = await service.ensureHomepageStudioWorkspace(actor);
      assert.equal(ready.ok, true);
      assert.equal(await probe.homepageStudioState.count(), 1);
      await probe.homepageStudioState.deleteMany();
    });

    it("keeps unsupported payments across an unrelated insurance-shaped save", async () => {
      const stored = [PAYMENT_OPTIONS[0], outsideMethod, PAYMENT_OPTIONS[1]];
      await setPayments(stored);
      const decision = detailsPaymentRequest({
        stored,
        curatedSelected: [PAYMENT_OPTIONS[0], PAYMENT_OPTIONS[1]],
        keptOutsideCurated: [outsideMethod],
        reviewedOutsideCurated: [outsideMethod],
        curatedOptions: PAYMENT_OPTIONS,
      });
      await writePayments({
        expected: stored,
        requested: decision.requested,
        explicitRemovals: decision.explicitRemovals,
        marker: "payment-unrelated",
      });
      assert.deepEqual(await paymentNames(), stored);
    });

    it("removes a payment method only when the removal is explicit", async () => {
      const stored = [PAYMENT_OPTIONS[0], outsideMethod];
      await setPayments(stored);
      await assert.rejects(
        () =>
          writePayments({
            expected: stored,
            requested: [PAYMENT_OPTIONS[0]],
            explicitRemovals: [],
            marker: "payment-unconfirmed",
          }),
        (error: unknown) => error instanceof InsurancePreservationError && error.code === "UNCONFIRMED_REMOVAL",
      );
      assert.deepEqual(await paymentNames(), stored);
      await writePayments({
        expected: stored,
        requested: [PAYMENT_OPTIONS[0]],
        explicitRemovals: [outsideMethod],
        marker: "payment-explicit",
      });
      assert.deepEqual(await paymentNames(), [PAYMENT_OPTIONS[0]]);
    });

    it("rejects a stale payment baseline without writing", async () => {
      const stored = [PAYMENT_OPTIONS[0], outsideMethod];
      await setPayments(stored);
      await assert.rejects(
        () =>
          writePayments({
            expected: [PAYMENT_OPTIONS[0]],
            requested: [PAYMENT_OPTIONS[0]],
            explicitRemovals: [],
            marker: "payment-stale",
          }),
        (error: unknown) => error instanceof InsurancePreservationError && error.code === "STALE",
      );
      assert.deepEqual(await paymentNames(), stored);
    });

    for (const epochOn of [false, true]) {
      it(`rolls back a payment write when the audit insert fails (epoch writes ${epochOn ? "ON" : "OFF"})`, async () => {
        setEpochWrites(epochOn);
        const stored = [PAYMENT_OPTIONS[0], outsideMethod];
        await setPayments(stored);
        const epoch0 = await epochValue();
        await probe.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION h55_payment_audit_fail() RETURNS trigger AS $f$
          BEGIN
            IF NEW."action" = 'UPDATE_PRACTICE' THEN
              RAISE EXCEPTION 'h55 payment audit insert failure';
            END IF;
            RETURN NEW;
          END $f$ LANGUAGE plpgsql`);
        await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h55_payment_audit_fail ON "AuditLog"`);
        await probe.$executeRawUnsafe(`CREATE TRIGGER h55_payment_audit_fail BEFORE INSERT ON "AuditLog"
          FOR EACH ROW EXECUTE FUNCTION h55_payment_audit_fail()`);
        try {
          await assert.rejects(() =>
            writePayments({
              expected: stored,
              requested: [PAYMENT_OPTIONS[0]],
              explicitRemovals: [outsideMethod],
              marker: "payment-audit-fail",
            }),
          );
          assert.deepEqual(await paymentNames(), stored);
          assert.equal(await epochValue(), epoch0);
        } finally {
          await probe.$executeRawUnsafe(`DROP TRIGGER IF EXISTS h55_payment_audit_fail ON "AuditLog"`);
          await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS h55_payment_audit_fail()`);
        }
      });

      it(`bumps the epoch for a payment preservation only when writes are ${epochOn ? "ON" : "OFF"}`, async () => {
        setEpochWrites(epochOn);
        const stored = [PAYMENT_OPTIONS[2], PAYMENT_OPTIONS[3]];
        await setPayments(stored);
        const epoch0 = await epochValue();
        const result = await writePayments({
          expected: stored,
          requested: stored,
          explicitRemovals: [],
          marker: epochOn ? "payment-epoch-on" : "payment-epoch-off",
        });
        assert.deepEqual(await paymentNames(), stored);
        assert.equal(await epochValue(), epoch0 + (epochOn ? 1 : 0));
        assert.equal(result.canonicalEpoch, epochOn ? epoch0 + 1 : null);
      });
    }

    it("serializes conflicting payment replacements to exactly one caller's list", async () => {
      const stored = [PAYMENT_OPTIONS[0], outsideMethod];
      await setPayments(stored);
      const keep = [PAYMENT_OPTIONS[0]];
      const extend = [PAYMENT_OPTIONS[0], outsideMethod, PAYMENT_OPTIONS[1]];
      const results = await Promise.allSettled([
        writePayments({
          expected: stored,
          requested: keep,
          explicitRemovals: [outsideMethod],
          marker: "payment-a",
        }),
        writePayments({
          expected: stored,
          requested: extend,
          explicitRemovals: [],
          marker: "payment-b",
        }),
      ]);
      assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
      const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
      assert.ok(rejected.reason instanceof InsurancePreservationError);
      assert.equal(rejected.reason.code, "STALE");
      const names = await paymentNames();
      assert.ok(
        JSON.stringify(names) === JSON.stringify(keep) || JSON.stringify(names) === JSON.stringify(extend),
      );
    });

    it("Studio initialization stays fail-closed while an unsupported payment method is preserved", async () => {
      await setInsurances([INSURANCE_OPTIONS[0]]);
      const stored = [PAYMENT_OPTIONS[0], outsideMethod];
      await setPayments(stored);
      await probe.homepageStudioState.deleteMany();
      const blocked = await service.ensureHomepageStudioWorkspace(actor);
      assert.equal(blocked.ok, false);
      if (blocked.ok || blocked.code !== "UNSUPPORTED_CANONICAL_CONTENT") {
        assert.fail("expected UNSUPPORTED_CANONICAL_CONTENT");
      }
      assert.ok(blocked.unsupported.some((item) => item.field === "practice.paymentMethods" && item.values.includes(outsideMethod)));
      assert.match(blocked.message, /Nothing was changed or removed/);
      assert.deepEqual(await paymentNames(), stored);
      assert.equal(await probe.homepageStudioState.count(), 0);

      const decision = detailsPaymentRequest({
        stored,
        curatedSelected: [PAYMENT_OPTIONS[0]],
        keptOutsideCurated: [],
        reviewedOutsideCurated: [outsideMethod],
        curatedOptions: PAYMENT_OPTIONS,
      });
      await writePayments({
        expected: stored,
        requested: decision.requested,
        explicitRemovals: decision.explicitRemovals,
        marker: "payment-reconciled",
      });
      const ready = await service.ensureHomepageStudioWorkspace(actor);
      assert.equal(ready.ok, true);
      await probe.homepageStudioState.deleteMany();
    });
  },
);
