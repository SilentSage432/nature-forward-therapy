"use server";

import { hash } from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { isDeveloper } from "@/lib/rbac";
import type { ActionResult } from "@/lib/actions/profile";
import {
  changeOwnPasswordAudited,
  resetUserPasswordAudited,
  setMustChangePasswordAudited,
  trustedSessionActor,
} from "@/lib/account-audit";

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.");

export async function changeOwnPassword(formData: FormData): Promise<ActionResult> {
  const session = await auth();
  const actor = trustedSessionActor(session);
  if (!actor) {
    return { ok: false, message: "Unauthorized." };
  }

  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid password." };
  }

  if (password !== confirm) {
    return { ok: false, message: "Passwords do not match." };
  }

  await changeOwnPasswordAudited({
    userId: actor.id,
    passwordHash: await hash(password, 12),
    actor,
  });

  revalidatePath("/admin");
  return { ok: true, message: "Changes saved successfully." };
}

export async function toggleMustChangePassword(
  formData: FormData,
): Promise<ActionResult> {
  const session = await auth();
  if (!isDeveloper(session?.user?.role)) {
    return { ok: false, message: "Forbidden." };
  }

  const actor = trustedSessionActor(session);
  if (!actor) {
    return { ok: false, message: "Forbidden." };
  }

  const userId = String(formData.get("userId") ?? "");
  const nextValue = formData.get("value") === "true";
  if (!userId) {
    return { ok: false, message: "User is required." };
  }

  await setMustChangePasswordAudited({
    userId,
    nextValue,
    actor,
  });

  revalidatePath("/admin/users");
  return {
    ok: true,
    message: nextValue
      ? "User must change password on next login."
      : "Password change requirement cleared.",
  };
}

export async function resetUserPassword(formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!isDeveloper(session?.user?.role)) {
    return { ok: false, message: "Forbidden." };
  }

  const actor = trustedSessionActor(session);
  if (!actor) {
    return { ok: false, message: "Forbidden." };
  }

  const userId = String(formData.get("userId") ?? "");
  const password = String(formData.get("password") ?? "");
  const forceChange = formData.get("mustChangePassword") === "on";

  if (!userId) {
    return { ok: false, message: "User is required." };
  }

  let passwordHash: string | undefined;
  if (password) {
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Invalid password.",
      };
    }
    passwordHash = await hash(password, 12);
  }

  if (!password && !forceChange) {
    return {
      ok: false,
      message: "Provide a temporary password and/or force password change.",
    };
  }

  await resetUserPasswordAudited({
    userId,
    passwordHash,
    forceChange: forceChange || Boolean(password),
    actor,
  });

  revalidatePath("/admin/users");
  return { ok: true, message: "User password settings updated." };
}
