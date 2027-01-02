/**
 * NFT-STUDIO-010-E-C-C — disposable PostgreSQL verification of account and
 * authentication audit transactions. Runs only against the owned H6-I suite
 * database.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { hash, compare } from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import {
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";

const rawUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";
const enabled = classifyStudioDatabaseUrl(rawUrl) === "suite";

if (enabled) {
  process.env.DATABASE_URL = rawUrl;
  process.env.DIRECT_URL = rawUrl;
  assertStudioSuiteDatabaseEnvironment(process.env);
}

const developer = {
  id: "010ecc-developer",
  email: "010ecc-developer@example.test",
};
const otherDeveloper = {
  id: "010ecc-developer-b",
  email: "010ecc-developer-b@example.test",
};
const PREFIX = "010ecc-";

const ACCOUNT_ACTIONS = [
  "USER_CREATED",
  "PASSWORD_CHANGED",
  "PASSWORD_RESET",
  "MUST_CHANGE_PASSWORD_SET",
  "MAGIC_LINK_ISSUED",
] as const;

let probe: PrismaClient;
let accounts: typeof import("@/lib/account-audit");
let appPrismaDisconnect: (() => Promise<void>) | undefined;

async function cleanup() {
  const users = await probe.user.findMany({
    where: { email: { startsWith: PREFIX } },
    select: { id: true, email: true },
  });
  const emails = users.map((user) => user.email);
  await probe.magicToken.deleteMany({
    where: { email: { startsWith: PREFIX } },
  });
  await probe.auditLog.deleteMany({
    where: {
      OR: [
        { userId: { in: [developer.id, otherDeveloper.id] } },
        { userEmail: { startsWith: PREFIX } },
        { entityId: { in: users.map((user) => user.id) } },
      ],
    },
  });
  if (emails.length > 0) {
    await probe.user.deleteMany({ where: { email: { in: emails } } });
  }
}

async function dropFailureTriggers() {
  await probe.$executeRawUnsafe(
    `DROP TRIGGER IF EXISTS e_c_c_audit_fail ON "AuditLog"`,
  );
  await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS e_c_c_audit_fail()`);
  await probe.$executeRawUnsafe(
    `DROP TRIGGER IF EXISTS e_c_c_user_insert_fail ON "User"`,
  );
  await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS e_c_c_user_insert_fail()`);
  await probe.$executeRawUnsafe(
    `DROP TRIGGER IF EXISTS e_c_c_user_update_fail ON "User"`,
  );
  await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS e_c_c_user_update_fail()`);
  await probe.$executeRawUnsafe(
    `DROP TRIGGER IF EXISTS e_c_c_token_insert_fail ON "MagicToken"`,
  );
  await probe.$executeRawUnsafe(`DROP FUNCTION IF EXISTS e_c_c_token_insert_fail()`);
}

async function installAuditFailure() {
  await dropFailureTriggers();
  await probe.$executeRawUnsafe(`
    CREATE FUNCTION e_c_c_audit_fail() RETURNS trigger AS $$
    BEGIN
      IF NEW.action IN (
        'USER_CREATED',
        'PASSWORD_CHANGED',
        'PASSWORD_RESET',
        'MUST_CHANGE_PASSWORD_SET',
        'MAGIC_LINK_ISSUED'
      ) THEN
        RAISE EXCEPTION 'forced audit failure';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await probe.$executeRawUnsafe(`
    CREATE TRIGGER e_c_c_audit_fail
    BEFORE INSERT ON "AuditLog"
    FOR EACH ROW
    EXECUTE FUNCTION e_c_c_audit_fail();
  `);
}

function assertSafeMetadata(raw: string | null) {
  assert.ok(raw);
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const keys = Object.keys(parsed).map((key) => key.toLowerCase());
  for (const forbidden of [
    "password",
    "passwordhash",
    "token",
    "url",
    "cookie",
    "jwt",
  ]) {
    assert.equal(keys.includes(forbidden), false, forbidden);
  }
  const serialized = JSON.stringify(parsed).toLowerCase();
  assert.equal(serialized.includes("passwordhash"), false);
  assert.equal(serialized.includes("magic-login"), false);
  return parsed;
}

async function accountAudits() {
  return probe.auditLog.findMany({
    where: {
      userId: { in: [developer.id, otherDeveloper.id] },
      action: { in: [...ACCOUNT_ACTIONS] },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

async function seedUser(email: string, password: string, mustChangePassword = true) {
  return probe.user.create({
    data: {
      email,
      name: email,
      role: "EDITOR",
      passwordHash: await hash(password, 4),
      mustChangePassword,
    },
  });
}

describe(
  "010-E-C-C account and authentication audit (disposable local database only)",
  { skip: !enabled },
  () => {
    before(async () => {
      probe = new PrismaClient({ datasourceUrl: rawUrl });
      const prismaMod = await import("@/lib/prisma");
      appPrismaDisconnect = () => prismaMod.prisma.$disconnect();
      accounts = await import("@/lib/account-audit");
      await dropFailureTriggers();
      await cleanup();
    });

    after(async () => {
      await dropFailureTriggers().catch(() => undefined);
      await cleanup().catch(() => undefined);
      await probe.$disconnect();
      if (appPrismaDisconnect) await appPrismaDisconnect();
    });

    it("A/N/O. successful user creation creates USER_CREATED", async () => {
      await cleanup();
      const email = `${PREFIX}created@example.test`;
      const user = await accounts.createAuditedUser({
        email,
        name: "Created",
        role: "EDITOR",
        passwordHash: await hash("created-pass", 4),
        actor: developer,
      });
      assert.equal(user.email, email);
      assert.equal(user.mustChangePassword, true);
      const logs = await accountAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "USER_CREATED");
      assert.equal(logs[0]?.entity, "User");
      assert.equal(logs[0]?.entityId, user.id);
      assert.equal(logs[0]?.previousState, null);
      assert.equal(logs[0]?.userId, developer.id);
      assert.equal(logs[0]?.userEmail, developer.email);
      const metadata = assertSafeMetadata(logs[0]?.newState ?? null);
      assert.equal(metadata.email, email);
      assert.equal(metadata.role, "EDITOR");
      assert.equal(metadata.mustChangePassword, true);
    });

    it("B. duplicate creation creates no success audit", async () => {
      await cleanup();
      const email = `${PREFIX}dup@example.test`;
      await accounts.createAuditedUser({
        email,
        name: "Dup",
        role: "EDITOR",
        passwordHash: await hash("dup-pass-1", 4),
        actor: developer,
      });
      const duplicateHash = await hash("dup-pass-2", 4);
      await assert.rejects(
        () =>
          accounts.createAuditedUser({
            email,
            name: "Dup 2",
            role: "DEVELOPER",
            passwordHash: duplicateHash,
            actor: developer,
          }),
        (error: unknown) => error instanceof accounts.DuplicateUserEmailError,
      );
      const users = await probe.user.findMany({ where: { email } });
      assert.equal(users.length, 1);
      const logs = await accountAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "USER_CREATED");
    });

    it("C. audit failure rolls back user creation", async () => {
      await cleanup();
      await installAuditFailure();
      const email = `${PREFIX}audit-fail-create@example.test`;
      const failHash = await hash("fail-pass", 4);
      await assert.rejects(() =>
        accounts.createAuditedUser({
          email,
          name: "Fail",
          role: "EDITOR",
          passwordHash: failHash,
          actor: developer,
        }),
      );
      await dropFailureTriggers();
      assert.equal(await probe.user.count({ where: { email } }), 0);
      assert.equal((await accountAudits()).length, 0);
    });

    it("C2. user mutation failure creates no success event", async () => {
      await cleanup();
      await dropFailureTriggers();
      await probe.$executeRawUnsafe(`
        CREATE FUNCTION e_c_c_user_insert_fail() RETURNS trigger AS $$
        BEGIN
          IF NEW.email LIKE '010ecc-%' THEN
            RAISE EXCEPTION 'forced user insert failure';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
      `);
      await probe.$executeRawUnsafe(`
        CREATE TRIGGER e_c_c_user_insert_fail
        BEFORE INSERT ON "User"
        FOR EACH ROW
        EXECUTE FUNCTION e_c_c_user_insert_fail();
      `);
      const insertFailHash = await hash("insert-fail", 4);
      await assert.rejects(() =>
        accounts.createAuditedUser({
          email: `${PREFIX}insert-fail@example.test`,
          name: "Insert fail",
          role: "EDITOR",
          passwordHash: insertFailHash,
          actor: developer,
        }),
      );
      await dropFailureTriggers();
      assert.equal((await accountAudits()).length, 0);
    });

    it("D/N/O. self password change creates PASSWORD_CHANGED", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}self@example.test`, "old-password");
      const actor = { id: user.id, email: user.email };
      await accounts.changeOwnPasswordAudited({
        userId: user.id,
        passwordHash: await hash("new-password", 4),
        actor,
      });
      const updated = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.equal(updated.mustChangePassword, false);
      assert.equal(await compare("new-password", updated.passwordHash), true);
      const logs = await probe.auditLog.findMany({
        where: { userId: user.id, action: "PASSWORD_CHANGED" },
      });
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.entityId, user.id);
      assert.equal(logs[0]?.userEmail, user.email);
      const metadata = assertSafeMetadata(logs[0]?.newState ?? null);
      assert.equal(metadata.actorKind, "self");
      assert.equal(metadata.targetUserId, user.id);
      assert.equal(metadata.mustChangePassword, false);
    });

    it("E. failed self password change creates no success event", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}fail-self@example.test`, "old-password");
      const before = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      await assert.rejects(() =>
        accounts.changeOwnPasswordAudited({
          userId: user.id,
          passwordHash: before.passwordHash,
          actor: { id: "someone-else", email: "other@example.test" },
        }),
      );
      const after = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.equal(after.passwordHash, before.passwordHash);
      assert.equal(
        await probe.auditLog.count({
          where: { action: "PASSWORD_CHANGED", entityId: user.id },
        }),
        0,
      );
    });

    it("F. audit failure rolls back password change", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}fail-audit-self@example.test`, "old-password");
      const before = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      await installAuditFailure();
      const nextHash = await hash("new-password", 4);
      await assert.rejects(() =>
        accounts.changeOwnPasswordAudited({
          userId: user.id,
          passwordHash: nextHash,
          actor: { id: user.id, email: user.email },
        }),
      );
      await dropFailureTriggers();
      const after = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.equal(after.passwordHash, before.passwordHash);
      assert.equal(after.mustChangePassword, true);
    });

    it("G/N/O. developer reset creates PASSWORD_RESET only when hash replacement commits", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}reset@example.test`, "old-password", false);
      await accounts.resetUserPasswordAudited({
        userId: user.id,
        passwordHash: await hash("temp-password", 4),
        forceChange: true,
        actor: developer,
      });
      const updated = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.equal(updated.mustChangePassword, true);
      assert.equal(await compare("temp-password", updated.passwordHash), true);
      const logs = await accountAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "PASSWORD_RESET");
      const metadata = assertSafeMetadata(logs[0]?.newState ?? null);
      assert.equal(metadata.actorKind, "admin");
      assert.equal(metadata.targetUserId, user.id);
      assert.equal(metadata.mustChangePassword, true);
    });

    it("H. audit failure rolls back developer reset", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}reset-fail@example.test`, "old-password", false);
      const before = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      await installAuditFailure();
      const resetHash = await hash("temp-password", 4);
      await assert.rejects(() =>
        accounts.resetUserPasswordAudited({
          userId: user.id,
          passwordHash: resetHash,
          forceChange: true,
          actor: developer,
        }),
      );
      await dropFailureTriggers();
      const after = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.equal(after.passwordHash, before.passwordHash);
      assert.equal(after.mustChangePassword, false);
      assert.equal((await accountAudits()).length, 0);
    });

    it("I. force-change flag transition is audited", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}flag@example.test`, "flag-password", false);
      await accounts.setMustChangePasswordAudited({
        userId: user.id,
        nextValue: true,
        actor: developer,
      });
      const updated = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.equal(updated.mustChangePassword, true);
      const logs = await accountAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "MUST_CHANGE_PASSWORD_SET");
      const metadata = assertSafeMetadata(logs[0]?.newState ?? null);
      assert.equal(metadata.previousMustChangePassword, false);
      assert.equal(metadata.mustChangePassword, true);
    });

    it("J. identical flag no-op is not audited", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}flag-noop@example.test`, "flag-password", true);
      await accounts.setMustChangePasswordAudited({
        userId: user.id,
        nextValue: true,
        actor: developer,
      });
      await accounts.resetUserPasswordAudited({
        userId: user.id,
        forceChange: true,
        actor: developer,
      });
      const updated = await probe.user.findUniqueOrThrow({ where: { id: user.id } });
      assert.equal(updated.mustChangePassword, true);
      assert.equal((await accountAudits()).length, 0);
    });

    it("K/N/O. magic-link issuance creates one correct event", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}magic@example.test`, "magic-password");
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      const token = "a".repeat(64);
      const created = await accounts.issueMagicLinkAudited({
        email: user.email,
        token,
        expiresAt,
        targetUserId: user.id,
        actor: developer,
      });
      const logs = await accountAudits();
      assert.equal(logs.length, 1);
      assert.equal(logs[0]?.action, "MAGIC_LINK_ISSUED");
      assert.equal(logs[0]?.entity, "MagicToken");
      assert.equal(logs[0]?.entityId, created.id);
      const metadata = assertSafeMetadata(logs[0]?.newState ?? null);
      assert.equal(metadata.targetUserId, user.id);
      assert.equal(metadata.targetEmail, user.email);
      const serialized = JSON.stringify(logs[0]);
      assert.equal(serialized.includes(token), false);
    });

    it("L. audit failure rolls back token persistence", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}magic-fail@example.test`, "magic-password");
      await installAuditFailure();
      await assert.rejects(() =>
        accounts.issueMagicLinkAudited({
          email: user.email,
          token: "b".repeat(64),
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
          targetUserId: user.id,
          actor: developer,
        }),
      );
      await dropFailureTriggers();
      assert.equal(await probe.magicToken.count({ where: { email: user.email } }), 0);
      assert.equal((await accountAudits()).length, 0);
    });

    it("M. token expiry window and one-time row semantics remain intact", async () => {
      await cleanup();
      const user = await seedUser(`${PREFIX}magic-ttl@example.test`, "magic-password");
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      const token = "c".repeat(64);
      const created = await accounts.issueMagicLinkAudited({
        email: user.email,
        token,
        expiresAt,
        targetUserId: user.id,
        actor: developer,
      });
      const stored = await probe.magicToken.findUniqueOrThrow({
        where: { id: created.id },
      });
      const ttlMs = stored.expiresAt.getTime() - stored.createdAt.getTime();
      assert.ok(ttlMs > 14 * 60 * 1000 && ttlMs <= 15 * 60 * 1000 + 5000);
      await probe.magicToken.delete({ where: { id: stored.id } });
      assert.equal(await probe.magicToken.findUnique({ where: { token } }), null);
    });

    it("Q. concurrent creates and repeated issuances keep truthful history", async () => {
      await cleanup();
      const email = `${PREFIX}race@example.test`;
      const passwordHash = await hash("race-password", 4);
      const results = await Promise.allSettled([
        accounts.createAuditedUser({
          email,
          name: "Race A",
          role: "EDITOR",
          passwordHash,
          actor: developer,
        }),
        accounts.createAuditedUser({
          email,
          name: "Race B",
          role: "EDITOR",
          passwordHash,
          actor: otherDeveloper,
        }),
      ]);
      const fulfilled = results.filter((result) => result.status === "fulfilled");
      const rejected = results.filter((result) => result.status === "rejected");
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.equal(await probe.user.count({ where: { email } }), 1);
      assert.equal(
        (await accountAudits()).filter((log) => log.action === "USER_CREATED").length,
        1,
      );

      const user = await probe.user.findUniqueOrThrow({ where: { email } });
      await Promise.all([
        accounts.issueMagicLinkAudited({
          email: user.email,
          token: "d".repeat(64),
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
          targetUserId: user.id,
          actor: developer,
        }),
        accounts.issueMagicLinkAudited({
          email: user.email,
          token: "e".repeat(64),
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
          targetUserId: user.id,
          actor: otherDeveloper,
        }),
      ]);
      assert.equal(await probe.magicToken.count({ where: { email } }), 2);
      assert.equal(
        (await accountAudits()).filter((log) => log.action === "MAGIC_LINK_ISSUED")
          .length,
        2,
      );

      await Promise.all([
        accounts.changeOwnPasswordAudited({
          userId: user.id,
          passwordHash: await hash("race-one", 4),
          actor: { id: user.id, email: user.email },
        }),
        accounts.changeOwnPasswordAudited({
          userId: user.id,
          passwordHash: await hash("race-two", 4),
          actor: { id: user.id, email: user.email },
        }),
      ]);
      assert.equal(
        await probe.auditLog.count({
          where: { action: "PASSWORD_CHANGED", entityId: user.id },
        }),
        2,
      );

      await accounts.setMustChangePasswordAudited({
        userId: user.id,
        nextValue: true,
        actor: developer,
      });
      await accounts.setMustChangePasswordAudited({
        userId: user.id,
        nextValue: true,
        actor: developer,
      });
      assert.equal(
        (await accountAudits()).filter(
          (log) => log.action === "MUST_CHANGE_PASSWORD_SET",
        ).length,
        1,
      );
    });
  },
);
