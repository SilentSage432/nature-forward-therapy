/**
 * NFT-STUDIO-009-H6-P — checkpoint CMS saves stay inside their own records.
 *
 * Runs only when HOMEPAGE_STUDIO_TEST_DATABASE_URL names the owned suite.
 * A remote or baseline URL is refused. Epoch writes stay off.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  assertInsuranceReplacement,
  assertPaymentReplacement,
} from "@/lib/insurance-preservation";
import { runHomepageCmsMutation } from "@/lib/homepage-studio/canonical-epoch";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";

const rawUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";

if (rawUrl) {
  if (classifyStudioDatabaseUrl(rawUrl) !== "suite") {
    throw new Error("Refusing checkpoint CMS test outside the owned suite.");
  }
  process.env.DATABASE_URL = rawUrl;
  process.env.DIRECT_URL = rawUrl;
  delete process.env.HOMEPAGE_CANONICAL_EPOCH_WRITES;
  delete process.env.HOMEPAGE_STUDIO_BUTTONS_PUBLISH;
  delete process.env.HOMEPAGE_STUDIO_PUBLISH;
  delete process.env.HOMEPAGE_STUDIO_PRIVATE_PREVIEW;
  assertStudioSuiteDatabaseEnvironment(process.env);
}

const enabled = rawUrl.length > 0;
const actor = { id: "h6p-cms", email: "h6p-cms@example.test" };

type Snapshot = {
  profile: Record<string, unknown> | null;
  practice: Record<string, unknown> | null;
  insurances: string[];
  specialties: string[];
  focus: string[];
  designUpdated: string | null;
  studio: string[];
  links: number;
  placements: number;
  epoch: number | null;
  audits: number;
};

function withoutVolatile(row: Record<string, unknown> | null, omit: string[]): Record<string, unknown> | null {
  if (!row) return null;
  const copy = { ...row };
  for (const key of omit) delete copy[key];
  return copy;
}

describe(
  "H6-P checkpoint CMS isolation (owned suite)",
  { skip: !enabled, concurrency: 1 },
  () => {
    let probe: PrismaClient;
    let saved: Snapshot;

    async function snapshot(): Promise<Snapshot> {
      const profile = await probe.practitionerProfile.findFirst({ orderBy: { createdAt: "asc" } });
      const practice = await probe.practiceDetail.findFirst({ orderBy: { createdAt: "asc" } });
      const insurances = await probe.insurance.findMany({ orderBy: { sortOrder: "asc" } });
      const specialties = await probe.specialty.findMany({ orderBy: { sortOrder: "asc" } });
      const focus = await probe.focusTag.findMany({ orderBy: { sortOrder: "asc" } });
      const design = await probe.siteDesignState.findFirst({ orderBy: { createdAt: "asc" } });
      const studio = await probe.homepageStudioState.findMany({ orderBy: { key: "asc" } });
      const epoch = await probe.homepageCanonicalEpoch.findUnique({ where: { key: "default" } });
      const audits = await probe.auditLog.count();
      return {
        profile: profile ? { ...profile } : null,
        practice: practice ? { ...practice } : null,
        insurances: insurances.map((row) => `${row.sortOrder}:${row.name}`),
        specialties: specialties.map((row) => `${row.sortOrder}:${row.title}:${row.icon}:${row.description}`),
        focus: focus.map((row) => `${row.sortOrder}:${row.label}`),
        designUpdated: design?.updatedAt.toISOString() ?? null,
        studio: studio.map(
          (row) =>
            `${row.key}|${row.draftRevision}|${row.publishedRevision}|${row.buttonPublicationGeneration}|${JSON.stringify(row.draftJson)}`,
        ),
        links: await probe.externalLink.count(),
        placements: await probe.externalLinkPlacement.count(),
        epoch: epoch?.epoch ?? null,
        audits,
      };
    }

    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      saved = await snapshot();
      assert.ok(saved.profile, "the suite profile row is the fixture");
      assert.ok(saved.practice, "the suite practice row is the fixture");
    });

    after(async () => {
      if (!probe) return;
      const profile = saved.profile;
      const practice = saved.practice;
      if (profile) {
        await probe.practitionerProfile.update({
          where: { id: String(profile.id) },
          data: { tagline: String(profile.tagline ?? "") },
        });
      }
      if (practice) {
        await probe.practiceDetail.update({
          where: { id: String(practice.id) },
          data: {
            expertise: practice.expertise as never,
            therapyTypes: practice.therapyTypes as never,
            processSteps: practice.processSteps as never,
            paymentMethods: practice.paymentMethods as never,
          },
        });
      }
      await probe.auditLog.deleteMany({ where: { userId: actor.id } });
      await probe.$disconnect();
    });

    it("a profile field write leaves insurance, practice, specialties, design, and Studio state unchanged", async () => {
      delete process.env.HOMEPAGE_CANONICAL_EPOCH_WRITES;
      const before = await snapshot();
      const profileId = String(before.profile?.id);
      const nextTagline = `${String(before.profile?.tagline ?? "")} h6p`;

      const result = await runHomepageCmsMutation({
        actor,
        run: async (tx) => {
          const updated = await tx.practitionerProfile.update({
            where: { id: profileId },
            data: { tagline: nextTagline },
          });
          return updated;
        },
        resolveAudit: (updated) => ({
          action: "UPDATE_PROFILE",
          entity: "PractitionerProfile",
          entityId: updated.id,
          previousState: { tagline: before.profile?.tagline ?? null },
          newState: { tagline: updated.tagline },
        }),
      });

      const after = await snapshot();
      assert.equal(result.canonicalEpoch, null);
      assert.equal(after.profile?.tagline, nextTagline);
      assert.deepEqual(
        withoutVolatile(after.profile, ["tagline", "updatedAt"]),
        withoutVolatile(before.profile, ["tagline", "updatedAt"]),
      );
      assert.deepEqual(after.practice, before.practice);
      assert.deepEqual(after.insurances, before.insurances);
      assert.deepEqual(after.specialties, before.specialties);
      assert.deepEqual(after.focus, before.focus);
      assert.equal(after.designUpdated, before.designUpdated);
      assert.deepEqual(after.studio, before.studio);
      assert.equal(after.links, before.links);
      assert.equal(after.placements, before.placements);
      assert.equal(after.epoch, before.epoch);
      assert.equal(after.audits, before.audits + 1);
      const audit = await probe.auditLog.findFirst({
        where: { userId: actor.id, action: "UPDATE_PROFILE" },
        orderBy: { createdAt: "desc" },
      });
      assert.ok(audit);
    });

    it("an insurance and payment save leaves the profile, specialties, design, and Studio state unchanged", async () => {
      delete process.env.HOMEPAGE_CANONICAL_EPOCH_WRITES;
      const before = await snapshot();
      const storedInsurances = before.insurances.map((row) => row.slice(row.indexOf(":") + 1));
      const storedPayments = Array.isArray(before.practice?.paymentMethods)
        ? (before.practice?.paymentMethods as unknown[]).map(String)
        : [];
      const nextInsurances = assertInsuranceReplacement({
        stored: storedInsurances,
        expected: storedInsurances,
        requested: storedInsurances,
        explicitRemovals: [],
      });
      const nextPayments = assertPaymentReplacement({
        stored: storedPayments,
        expected: storedPayments,
        requested: storedPayments,
        explicitRemovals: [],
      });

      const result = await runHomepageCmsMutation({
        actor,
        run: async (tx) => {
          const practice = await tx.practiceDetail.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
          await tx.practiceDetail.update({
            where: { id: practice.id },
            data: { paymentMethods: nextPayments },
          });
          await tx.insurance.deleteMany();
          if (nextInsurances.length > 0) {
            await tx.insurance.createMany({
              data: nextInsurances.map((name, index) => ({ name, sortOrder: index })),
            });
          }
          return practice.id;
        },
        resolveAudit: (practiceId) => ({
          action: "CHANGE_INSURANCE",
          entity: "PracticeDetail",
          entityId: practiceId,
          previousState: { insurances: storedInsurances, paymentMethods: storedPayments },
          newState: { insurances: nextInsurances, paymentMethods: nextPayments },
        }),
      });

      const after = await snapshot();
      assert.equal(result.canonicalEpoch, null);
      assert.deepEqual(after.insurances, before.insurances);
      assert.deepEqual(after.practice?.paymentMethods, before.practice?.paymentMethods);
      assert.deepEqual(
        withoutVolatile(after.profile, ["updatedAt"]),
        withoutVolatile(before.profile, ["updatedAt"]),
      );
      assert.deepEqual(after.specialties, before.specialties);
      assert.deepEqual(after.focus, before.focus);
      assert.equal(after.designUpdated, before.designUpdated);
      assert.deepEqual(after.studio, before.studio);
      assert.equal(after.links, before.links);
      assert.equal(after.placements, before.placements);
      assert.equal(after.epoch, before.epoch);
      assert.equal(after.audits, before.audits + 1);
    });

    it("a profile field write does not advance a Studio generation or rewrite a draft", async () => {
      delete process.env.HOMEPAGE_CANONICAL_EPOCH_WRITES;
      const draft = { schemaVersion: 1, marker: "h6p-draft" };
      const created = await probe.homepageStudioState.create({
        data: {
          key: "h6p-isolation",
          draftJson: draft,
          draftRevision: 4,
          publishedRevision: 2,
          buttonPublicationGeneration: 3,
          baselineContentFingerprint: "h6p",
        },
      });
      try {
        const before = await snapshot();
        const profileId = String(before.profile?.id);
        await runHomepageCmsMutation({
          actor,
          run: async (tx) =>
            tx.practitionerProfile.update({
              where: { id: profileId },
              data: { tagline: `${String(before.profile?.tagline ?? "")} h6p-studio` },
            }),
          resolveAudit: (updated) => ({
            action: "UPDATE_PROFILE",
            entity: "PractitionerProfile",
            entityId: updated.id,
            previousState: { tagline: before.profile?.tagline ?? null },
            newState: { tagline: updated.tagline },
          }),
        });
        const row = await probe.homepageStudioState.findUniqueOrThrow({ where: { id: created.id } });
        assert.equal(row.buttonPublicationGeneration, 3);
        assert.equal(row.draftRevision, 4);
        assert.equal(row.publishedRevision, 2);
        assert.deepEqual(row.draftJson, draft);
        assert.equal(await probe.externalLink.count(), before.links);
        assert.equal(await probe.externalLinkPlacement.count(), before.placements);
        const epoch = await probe.homepageCanonicalEpoch.findUnique({ where: { key: "default" } });
        assert.equal(epoch?.epoch, before.epoch);
      } finally {
        await probe.homepageStudioState.delete({ where: { id: created.id } });
      }
    });
  },
);
