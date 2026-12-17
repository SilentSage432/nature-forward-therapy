"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { practitionerProfileUpdateSchema } from "@/lib/profile-fields";
import { runHomepageCmsMutation } from "@/lib/homepage-studio/canonical-epoch";
import { revalidatePublicSurfaces } from "@/lib/public-cache";
import { isEditor } from "@/lib/rbac";

/** Preserves prior `profileSchema` behavior via shared practitioner validators. */
const profileSchema = practitionerProfileUpdateSchema;

export type ActionResult = {
  ok: boolean;
  message: string;
};

export async function updateProfile(formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!isEditor(session?.user?.role)) {
    return { ok: false, message: "Unauthorized." };
  }

  const parsed = profileSchema.safeParse({
    name: formData.get("name"),
    credentials: formData.get("credentials"),
    tagline: formData.get("tagline"),
    bio: formData.get("bio"),
    location: formData.get("location"),
    phone: formData.get("phone"),
    fax: formData.get("fax"),
    publicEmail: formData.get("publicEmail"),
    headwayUrl: formData.get("headwayUrl"),
    psychologyTodayUrl: formData.get("psychologyTodayUrl"),
  });

  if (!parsed.success) {
    return { ok: false, message: "Please check the form fields and try again." };
  }

  const actor = {
    id: session!.user!.id,
    email: session!.user!.email!,
  };

  try {
    await runHomepageCmsMutation({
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

        const updated = await tx.practitionerProfile.update({
          where: { id: profile.id },
          data: parsed.data,
        });

        return { previous: profile, updated };
      },
      resolveAudit: ({ previous, updated }) => {
        const bookingChanged =
          previous.headwayUrl !== updated.headwayUrl ||
          previous.psychologyTodayUrl !== updated.psychologyTodayUrl;
        const contactChanged =
          previous.location !== updated.location ||
          previous.phone !== updated.phone ||
          previous.fax !== updated.fax ||
          previous.publicEmail !== updated.publicEmail;

        return {
          action: bookingChanged
            ? "UPDATE_BOOKING_LINK"
            : contactChanged
              ? "UPDATE_CONTACT"
              : "UPDATE_PROFILE",
          entity: "PractitionerProfile",
          entityId: updated.id,
          previousState: previous,
          newState: updated,
        };
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === "PROFILE_NOT_FOUND") {
      return { ok: false, message: "Profile not found." };
    }
    console.error("[updateProfile]", error);
    return { ok: false, message: "Could not save profile changes." };
  }

  revalidatePublicSurfaces({
    includeHome: true,
    includeArticles: true,
    includeBookshelf: true,
  });
  revalidatePath("/admin");
  revalidatePath("/admin/profile");

  return { ok: true, message: "Changes saved successfully." };
}
