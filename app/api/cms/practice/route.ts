import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { runHomepageCmsMutation } from "@/lib/homepage-studio/canonical-epoch";
import {
  InsurancePreservationError,
  asExactStringArray,
  assertInsuranceReplacement,
  assertPaymentReplacement,
} from "@/lib/insurance-preservation";
import { prisma } from "@/lib/prisma";
import { revalidatePublicSurfaces } from "@/lib/public-cache";
import { isEditor } from "@/lib/rbac";
import type { ProcessStep } from "@/lib/types";

function asStringArray(value: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(String);
}

function asProcessSteps(value: Prisma.JsonValue | null | undefined): ProcessStep[] {
  if (!Array.isArray(value)) return [];
  return value.map((step) => {
    const s = step as { title?: unknown; description?: unknown };
    return {
      title: String(s.title ?? ""),
      description: String(s.description ?? ""),
    };
  });
}

export async function GET() {
  const session = await auth();
  if (!isEditor(session?.user?.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [practice, insurances] = await Promise.all([
    prisma.practiceDetail.findFirst({ orderBy: { createdAt: "asc" } }),
    prisma.insurance.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);

  if (!practice) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({
    id: practice.id,
    expertise: asStringArray(practice.expertise),
    paymentMethods: asStringArray(practice.paymentMethods),
    insurances: insurances.map((i) => i.name),
    therapyTypes: asStringArray(practice.therapyTypes),
    processSteps: asProcessSteps(practice.processSteps),
  });
}

export async function PUT(request: Request) {
  const session = await auth();
  if (!isEditor(session?.user?.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as {
    expertise?: string[];
    paymentMethods?: unknown;
    expectedPayments?: unknown;
    confirmRemovedPayments?: unknown;
    insurances?: unknown;
    expectedInsurances?: unknown;
    confirmRemovedInsurances?: unknown;
    therapyTypes?: string[];
    processSteps?: ProcessStep[];
  };

  const expertise = body.expertise ?? [];
  const therapyTypes = body.therapyTypes ?? [];
  const processSteps = body.processSteps ?? [];
  const requestedPayments =
    body.paymentMethods === undefined ? null : asExactStringArray(body.paymentMethods);
  const expectedPayments = asExactStringArray(body.expectedPayments);
  const confirmRemovedPayments =
    body.confirmRemovedPayments === undefined
      ? []
      : asExactStringArray(body.confirmRemovedPayments);
  const requestedInsurances = asExactStringArray(body.insurances);
  const expectedInsurances = asExactStringArray(body.expectedInsurances);
  const confirmRemovedInsurances =
    body.confirmRemovedInsurances === undefined
      ? []
      : asExactStringArray(body.confirmRemovedInsurances);

  const actor = {
    id: session!.user!.id,
    email: session!.user!.email!,
  };

  try {
    const { data } = await runHomepageCmsMutation({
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
        const previous = {
          practice,
          insurances: previousInsurances,
        };

        if (requestedInsurances == null || confirmRemovedInsurances == null) {
          throw new InsurancePreservationError(
            "MISSING_BASELINE",
            "Refusing to replace insurance plans because the submitted list was not a list of names. Nothing was saved.",
          );
        }
        const insurances = assertInsuranceReplacement({
          stored: previousInsurances.map((row) => row.name),
          expected: expectedInsurances,
          requested: requestedInsurances,
          explicitRemovals: confirmRemovedInsurances,
        });
        if (requestedPayments == null || confirmRemovedPayments == null) {
          throw new InsurancePreservationError(
            "MISSING_BASELINE",
            "Refusing to replace payment methods because the submitted list was not a list of names. Nothing was saved.",
          );
        }
        const paymentMethods = assertPaymentReplacement({
          stored: asStringArray(practice.paymentMethods),
          expected: expectedPayments,
          requested: requestedPayments,
          explicitRemovals: confirmRemovedPayments,
        });

        const updated = await tx.practiceDetail.update({
          where: { id: practice.id },
          data: {
            expertise,
            paymentMethods,
            therapyTypes,
            processSteps,
          },
        });

        await tx.insurance.deleteMany();
        if (insurances.length > 0) {
          await tx.insurance.createMany({
            data: insurances.map((name, index) => ({
              name,
              sortOrder: index,
            })),
          });
        }

        const nextInsurances = await tx.insurance.findMany({
          orderBy: { sortOrder: "asc" },
        });

        const response = {
          id: updated.id,
          expertise: asStringArray(updated.expertise),
          paymentMethods: asStringArray(updated.paymentMethods),
          insurances: nextInsurances.map((i) => i.name),
          therapyTypes: asStringArray(updated.therapyTypes),
          processSteps: asProcessSteps(updated.processSteps),
        };

        return { previous, response };
      },
      resolveAudit: ({ previous, response }) => ({
        action: "UPDATE_PRACTICE",
        entity: "PracticeDetail",
        entityId: response.id,
        previousState: previous,
        newState: response,
      }),
    });

    revalidatePublicSurfaces({
      includeHome: true,
      includeArticles: false,
      includeBookshelf: false,
    });
    revalidatePath("/admin/practice");
    revalidatePath("/admin/details");

    return NextResponse.json(data.response);
  } catch (error) {
    if (error instanceof InsurancePreservationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === "PRACTICE_NOT_FOUND") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    console.error("[cms/practice PUT]", error);
    return NextResponse.json(
      { error: "Could not save practice details." },
      { status: 500 },
    );
  }
}
