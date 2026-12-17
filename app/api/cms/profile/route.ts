import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { normalizeRequiredLocation } from "@/lib/profile-contact";
import { runHomepageCmsMutation } from "@/lib/homepage-studio/canonical-epoch";
import { prisma } from "@/lib/prisma";
import { revalidatePublicSurfaces } from "@/lib/public-cache";
import {
  DEVELOPER_PROFILE_FIELDS,
  EDITOR_PROFILE_FIELDS,
  isDeveloper,
  isEditor,
} from "@/lib/rbac";

export async function GET() {
  const session = await auth();
  if (!isEditor(session?.user?.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const profile = await prisma.practitionerProfile.findFirst({
    orderBy: { createdAt: "asc" },
  });
  if (!profile) {
    return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  }

  return NextResponse.json(profile);
}

export async function PUT(request: Request) {
  const session = await auth();
  if (!isEditor(session?.user?.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as Record<string, unknown>;
  // phone / fax / publicEmail are intentionally absent from EDITOR_PROFILE_FIELDS
  // so this legacy allowlist cannot bypass Zod validation in updateProfile.
  const allowed = new Set<string>([...EDITOR_PROFILE_FIELDS]);
  if (isDeveloper(session?.user?.role)) {
    for (const field of DEVELOPER_PROFILE_FIELDS) allowed.add(field);
  }

  const data: Record<string, string> = {};
  for (const key of allowed) {
    if (key === "location") continue;
    if (typeof body[key] === "string") {
      data[key] = body[key];
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "location")) {
    try {
      data.location = normalizeRequiredLocation(body.location);
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error ? error.message : "Invalid location.",
        },
        { status: 400 },
      );
    }
  }

  const actor = {
    id: session!.user!.id,
    email: session!.user!.email!,
  };

  try {
    const { data: updated } = await runHomepageCmsMutation({
      actor,
      run: async (tx) => {
        const profile = await tx.practitionerProfile.findFirst({
          orderBy: { createdAt: "asc" },
        });
        if (!profile) {
          throw new Error("PROFILE_NOT_FOUND");
        }

        await tx.$executeRaw`
          SELECT 1 FROM "PractitionerProfile" WHERE "id" = ${profile.id} FOR UPDATE
        `;

        const next = await tx.practitionerProfile.update({
          where: { id: profile.id },
          data,
        });

        return { previous: profile, next };
      },
      resolveAudit: ({ previous, next }) => ({
        action: "UPDATE_PROFILE_CMS",
        entity: "PractitionerProfile",
        entityId: next.id,
        previousState: previous,
        newState: next,
      }),
    });

    revalidatePublicSurfaces();
    revalidatePath("/admin/profile");

    return NextResponse.json(updated.next);
  } catch (error) {
    if (error instanceof Error && error.message === "PROFILE_NOT_FOUND") {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }
    console.error("[cms/profile PUT]", error);
    return NextResponse.json(
      { error: "Could not save profile." },
      { status: 500 },
    );
  }
}
