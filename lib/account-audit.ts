import { Prisma } from "@prisma/client";
import { writeAuditLogTx, type AuditActor } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export class DuplicateUserEmailError extends Error {
  constructor() {
    super("Email already exists");
    this.name = "DuplicateUserEmailError";
  }
}

export class UserNotFoundError extends Error {
  constructor() {
    super("User not found");
    this.name = "UserNotFoundError";
  }
}

export type CreatedUserRecord = {
  id: string;
  email: string;
  name: string | null;
  role: "DEVELOPER" | "EDITOR";
  mustChangePassword: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type LockedUser = {
  id: string;
  email: string;
  mustChangePassword: boolean;
};

export function trustedSessionActor(
  session: {
    user?: {
      id?: string | null;
      email?: string | null;
    } | null;
  } | null,
): AuditActor | null {
  const id = session?.user?.id?.trim();
  const email = session?.user?.email?.trim();
  if (!id || !email) return null;
  return { id, email };
}

function isUniqueEmailConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

async function lockUser(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<LockedUser> {
  const rows = await tx.$queryRaw<LockedUser[]>`
    SELECT id, email, "mustChangePassword"
    FROM "User"
    WHERE id = ${userId}
    FOR UPDATE
  `;

  if (!rows[0]) {
    throw new UserNotFoundError();
  }

  return rows[0];
}

export async function createAuditedUser(input: {
  email: string;
  name: string | null;
  role: "DEVELOPER" | "EDITOR";
  passwordHash: string;
  actor: AuditActor;
}): Promise<CreatedUserRecord> {
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email,
          name: input.name,
          role: input.role,
          passwordHash: input.passwordHash,
          mustChangePassword: true,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          mustChangePassword: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await writeAuditLogTx(tx, {
        actor: input.actor,
        action: "USER_CREATED",
        entity: "User",
        entityId: user.id,
        newState: {
          email: user.email,
          role: user.role,
          mustChangePassword: true,
          actorRole: "DEVELOPER",
        },
      });

      return user;
    });
  } catch (error) {
    if (isUniqueEmailConflict(error)) {
      throw new DuplicateUserEmailError();
    }
    throw error;
  }
}

export async function changeOwnPasswordAudited(input: {
  userId: string;
  passwordHash: string;
  actor: AuditActor;
}): Promise<void> {
  if (input.actor.id !== input.userId) {
    throw new Error("Self password change actor mismatch.");
  }

  await prisma.$transaction(async (tx) => {
    const user = await lockUser(tx, input.userId);

    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: input.passwordHash,
        mustChangePassword: false,
      },
    });

    await writeAuditLogTx(tx, {
      actor: input.actor,
      action: "PASSWORD_CHANGED",
      entity: "User",
      entityId: user.id,
      newState: {
        targetUserId: user.id,
        targetEmail: user.email,
        actorKind: "self",
        mustChangePassword: false,
      },
    });
  });
}

export async function resetUserPasswordAudited(input: {
  userId: string;
  passwordHash?: string;
  forceChange: boolean;
  actor: AuditActor;
}): Promise<void> {
  if (!input.passwordHash && !input.forceChange) {
    throw new Error("Provide a temporary password and/or force password change.");
  }

  await prisma.$transaction(async (tx) => {
    const user = await lockUser(tx, input.userId);

    if (input.passwordHash) {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: input.passwordHash,
          mustChangePassword: true,
        },
      });

      await writeAuditLogTx(tx, {
        actor: input.actor,
        action: "PASSWORD_RESET",
        entity: "User",
        entityId: user.id,
        newState: {
          targetUserId: user.id,
          targetEmail: user.email,
          actorKind: "admin",
          mustChangePassword: true,
          actorRole: "DEVELOPER",
        },
      });
      return;
    }

    if (user.mustChangePassword === true) {
      return;
    }

    await tx.user.update({
      where: { id: user.id },
      data: { mustChangePassword: true },
    });

    await writeAuditLogTx(tx, {
      actor: input.actor,
      action: "MUST_CHANGE_PASSWORD_SET",
      entity: "User",
      entityId: user.id,
      newState: {
        targetUserId: user.id,
        targetEmail: user.email,
        previousMustChangePassword: false,
        mustChangePassword: true,
        actorRole: "DEVELOPER",
      },
    });
  });
}

export async function setMustChangePasswordAudited(input: {
  userId: string;
  nextValue: boolean;
  actor: AuditActor;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const user = await lockUser(tx, input.userId);

    if (user.mustChangePassword === input.nextValue) {
      return;
    }

    await tx.user.update({
      where: { id: user.id },
      data: { mustChangePassword: input.nextValue },
    });

    await writeAuditLogTx(tx, {
      actor: input.actor,
      action: "MUST_CHANGE_PASSWORD_SET",
      entity: "User",
      entityId: user.id,
      newState: {
        targetUserId: user.id,
        targetEmail: user.email,
        previousMustChangePassword: user.mustChangePassword,
        mustChangePassword: input.nextValue,
        actorRole: "DEVELOPER",
      },
    });
  });
}

export async function issueMagicLinkAudited(input: {
  email: string;
  token: string;
  expiresAt: Date;
  targetUserId: string;
  actor: AuditActor;
}): Promise<{ id: string; email: string; expiresAt: Date }> {
  return prisma.$transaction(async (tx) => {
    const created = await tx.magicToken.create({
      data: {
        token: input.token,
        email: input.email,
        expiresAt: input.expiresAt,
      },
      select: {
        id: true,
        email: true,
        expiresAt: true,
      },
    });

    await writeAuditLogTx(tx, {
      actor: input.actor,
      action: "MAGIC_LINK_ISSUED",
      entity: "MagicToken",
      entityId: created.id,
      newState: {
        targetUserId: input.targetUserId,
        targetEmail: created.email,
        expiresAt: created.expiresAt.toISOString(),
        actorRole: "DEVELOPER",
      },
    });

    return created;
  });
}
