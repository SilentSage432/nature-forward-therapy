import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { runHomepageCmsMutation } from "@/lib/homepage-studio/canonical-epoch";
import { prisma } from "@/lib/prisma";
import { revalidatePublicSurfaces } from "@/lib/public-cache";
import { isEditor } from "@/lib/rbac";

type SpecialtyInput = {
  id?: string;
  title: string;
  icon: string;
  description: string;
  sortOrder?: number;
};

type FocusTagInput = {
  id?: string;
  label: string;
  sortOrder?: number;
};

export async function GET() {
  const session = await auth();
  if (!isEditor(session?.user?.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [specialties, focusTags] = await Promise.all([
    prisma.specialty.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.focusTag.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);

  return NextResponse.json({ specialties, focusTags });
}

export async function PUT(request: Request) {
  const session = await auth();
  if (!isEditor(session?.user?.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as {
    specialties?: SpecialtyInput[];
    focusTags?: FocusTagInput[];
  };

  const specialties = Array.isArray(body.specialties) ? body.specialties : [];
  const focusTags = Array.isArray(body.focusTags) ? body.focusTags : [];

  const actor = {
    id: session!.user!.id,
    email: session!.user!.email!,
  };

  try {
    const { data } = await runHomepageCmsMutation({
      actor,
      // Durable audit closes the specialties audit gap (ARCH02).
      run: async (tx) => {
        const previous = {
          specialties: await tx.specialty.findMany({
            orderBy: { sortOrder: "asc" },
          }),
          focusTags: await tx.focusTag.findMany({
            orderBy: { sortOrder: "asc" },
          }),
        };

        await tx.specialty.deleteMany();
        await tx.focusTag.deleteMany();

        if (specialties.length > 0) {
          await tx.specialty.createMany({
            data: specialties.map((item, index) => ({
              title: String(item.title ?? ""),
              icon: String(item.icon ?? ""),
              description: String(item.description ?? ""),
              sortOrder: item.sortOrder ?? index,
            })),
          });
        }

        if (focusTags.length > 0) {
          await tx.focusTag.createMany({
            data: focusTags.map((item, index) => ({
              label: String(item.label ?? ""),
              sortOrder: item.sortOrder ?? index,
            })),
          });
        }

        const nextSpecialties = await tx.specialty.findMany({
          orderBy: { sortOrder: "asc" },
        });
        const nextFocusTags = await tx.focusTag.findMany({
          orderBy: { sortOrder: "asc" },
        });

        return {
          previous,
          next: { specialties: nextSpecialties, focusTags: nextFocusTags },
        };
      },
      resolveAudit: ({ previous, next }) => ({
        action: "UPDATE_SPECIALTIES",
        entity: "Specialty",
        entityId: "collection",
        previousState: previous,
        newState: next,
      }),
    });

    revalidatePublicSurfaces({
      includeHome: true,
      includeArticles: false,
      includeBookshelf: false,
    });
    revalidatePath("/admin/specialties");

    return NextResponse.json(data.next);
  } catch (error) {
    console.error("[cms/specialties PUT]", error);
    return NextResponse.json(
      { error: "Could not save specialties." },
      { status: 500 },
    );
  }
}
