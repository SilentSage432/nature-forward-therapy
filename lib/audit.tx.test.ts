import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  writeAuditLogTx,
  type AuditTransactionClient,
  type WriteAuditInput,
} from "@/lib/audit";

const sampleInput: WriteAuditInput = {
  actor: { id: "user-1", email: "editor@example.com" },
  action: "PUBLISH_HOMEPAGE_STUDIO",
  entity: "HomepageStudioState",
  entityId: "default",
  previousState: { publishedRevision: 0 },
  newState: { publishedRevision: 1, versionId: "ver-1" },
};

describe("writeAuditLogTx", () => {
  it("writes exclusively through the provided transaction client", async () => {
    const calls: unknown[] = [];
    const tx: AuditTransactionClient = {
      auditLog: {
        create: async (args) => {
          calls.push(args);
          return { id: "audit-1" };
        },
      },
    };

    await writeAuditLogTx(tx, sampleInput);
    assert.equal(calls.length, 1);
    const args = calls[0] as {
      data: {
        userId: string;
        action: string;
        entity: string;
        previousState: string | null;
        newState: string | null;
      };
    };
    assert.equal(args.data.userId, "user-1");
    assert.equal(args.data.action, "PUBLISH_HOMEPAGE_STUDIO");
    assert.equal(args.data.entity, "HomepageStudioState");
    assert.match(args.data.previousState ?? "", /publishedRevision/);
    assert.match(args.data.newState ?? "", /versionId/);
  });

  it("propagates database failures without swallowing", async () => {
    const tx: AuditTransactionClient = {
      auditLog: {
        create: async () => {
          throw new Error("audit insert failed");
        },
      },
    };

    await assert.rejects(
      () => writeAuditLogTx(tx, sampleInput),
      /audit insert failed/,
    );
  });
});
