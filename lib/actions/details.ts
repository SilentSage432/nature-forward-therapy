"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { runHomepageCmsMutation } from "@/lib/homepage-studio/canonical-epoch";
import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";
import {
  InsurancePreservationError,
  assertInsuranceReplacement,
  assertPaymentReplacement,
  detailsInsuranceRequest,
  detailsPaymentRequest,
  parseInsuranceNameList,
} from "@/lib/insurance-preservation";
import { revalidatePublicSurfaces } from "@/lib/public-cache";
import { isEditor } from "@/lib/rbac";
import type { ActionResult } from "@/lib/actions/profile";

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(String);
}

export async function updateInsurancesAndPayments(
  formData: FormData,
): Promise<ActionResult> {
  const session = await auth();
  if (!isEditor(session?.user?.role)) {
    return { ok: false, message: "Unauthorized." };
  }

  const selectedInsurances = formData.getAll("insurances").map(String);
  const selectedPayments = formData.getAll("paymentMethods").map(String);
  const keptOutside = formData.getAll("keepUnsupportedInsurances").map(String);
  const keptOutsidePayments = formData.getAll("keepUnsupportedPayments").map(String);
  const expectedInsurances = parseInsuranceNameList(formData.get("insuranceBaseline"));
  const reviewedOutside = parseInsuranceNameList(formData.get("reviewedUnsupportedInsurances"));
  const expectedPayments = parseInsuranceNameList(formData.get("paymentBaseline"));
  const reviewedOutsidePayments = parseInsuranceNameList(formData.get("reviewedUnsupportedPayments"));

  const actor = {
    id: session!.user!.id,
    email: session!.user!.email!,
  };

  try {
    await runHomepageCmsMutation({
      actor,
      run: async (tx) => {
        const practice = await tx.practiceDetail.findFirst({
          orderBy: { createdAt: "asc" },
        });
        if (!practice) {
          throw new Error("PRACTICE_NOT_FOUND");
        }

        await tx.$executeRaw`
          SELECT 1 FROM "PracticeDetail" WHERE "id" = ${practice.id} FOR UPDATE
        `;

        const previousInsurances = await tx.insurance.findMany({
          orderBy: { sortOrder: "asc" },
        });
        const storedInsurances = previousInsurances.map((row) => row.name);
        const decision = detailsInsuranceRequest({
          stored: storedInsurances,
          curatedSelected: selectedInsurances,
          keptOutsideCurated: keptOutside,
          reviewedOutsideCurated: reviewedOutside,
          curatedOptions: INSURANCE_OPTIONS,
        });
        const nextInsurances = assertInsuranceReplacement({
          stored: storedInsurances,
          expected: expectedInsurances,
          requested: decision.requested,
          explicitRemovals: decision.explicitRemovals,
        });
        const storedPayments = asStringArray(practice.paymentMethods);
        const paymentDecision = detailsPaymentRequest({
          stored: storedPayments,
          curatedSelected: selectedPayments,
          keptOutsideCurated: keptOutsidePayments,
          reviewedOutsideCurated: reviewedOutsidePayments,
          curatedOptions: PAYMENT_OPTIONS,
        });
        const nextPayments = assertPaymentReplacement({
          stored: storedPayments,
          expected: expectedPayments,
          requested: paymentDecision.requested,
          explicitRemovals: paymentDecision.explicitRemovals,
        });

        await tx.practiceDetail.update({
          where: { id: practice.id },
          data: {
            paymentMethods: nextPayments,
          },
        });
        await tx.insurance.deleteMany();
        if (nextInsurances.length > 0) {
          await tx.insurance.createMany({
            data: nextInsurances.map((name, index) => ({
              name,
              sortOrder: index,
            })),
          });
        }

        const updatedPractice = await tx.practiceDetail.findUnique({
          where: { id: practice.id },
        });

        return {
          practiceId: practice.id,
          previous: { practice, insurances: previousInsurances },
          next: {
            practice: updatedPractice,
            insurances: nextInsurances,
            paymentMethods: nextPayments,
          },
        };
      },
      resolveAudit: ({ practiceId, previous, next }) => ({
        action: "CHANGE_INSURANCE",
        entity: "PracticeDetail",
        entityId: practiceId,
        previousState: previous,
        newState: next,
      }),
    });
  } catch (error) {
    if (error instanceof InsurancePreservationError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof Error && error.message === "PRACTICE_NOT_FOUND") {
      return { ok: false, message: "Practice details not found." };
    }
    console.error("[updateInsurancesAndPayments]", error);
    return { ok: false, message: "Could not save insurance and payment changes." };
  }

  revalidatePublicSurfaces({
    includeHome: true,
    includeArticles: false,
    includeBookshelf: false,
  });
  revalidatePath("/admin");
  revalidatePath("/admin/details");
  revalidatePath("/admin/practice");

  return { ok: true, message: "Changes saved successfully." };
}
