/**
 * NFT-STUDIO-009-H5.4 — child process for the small-connection-pool check.
 *
 * Spawned ONLY by h54.postgres.integration.test.ts with explicit local
 * DATABASE_URL (carrying `connection_limit=2`) and DIRECT_URL. Refuses to run
 * unless the process gate proves the disposable local database.
 *
 * Question answered: when concurrent CMS mutations queue behind the advisory
 * lock, each waiter holds one pooled connection. With a pool SMALLER than the
 * number of concurrent mutations, does the lock holder still make progress
 * (no pool-exhaustion deadlock), and do all mutations complete?
 *
 * Prints one JSON line to stdout. Never prints connection strings.
 */
import { assertStudioSuiteDatabaseEnvironment } from "@/lib/homepage-studio/test-db-guard";

async function main() {
  assertStudioSuiteDatabaseEnvironment(process.env);
  const total = Number(process.env.H54_POOL_MUTATIONS ?? "10");
  process.env.HOMEPAGE_CANONICAL_EPOCH_WRITES = process.env.H54_POOL_EPOCH_ON === "0" ? "" : "1";
  if (!process.env.HOMEPAGE_CANONICAL_EPOCH_WRITES) delete process.env.HOMEPAGE_CANONICAL_EPOCH_WRITES;

  const { prisma } = await import("@/lib/prisma");
  const { runHomepageCmsMutation } = await import("@/lib/homepage-studio/canonical-epoch");
  const actor = { id: "h54-pool", email: "h54-pool@example.test" };

  const started = Date.now();
  const outcomes = await Promise.allSettled(
    Array.from({ length: total }, (_, i) =>
      runHomepageCmsMutation({
        actor,
        run: async (tx) => {
          await tx.insurance.deleteMany();
          await tx.insurance.createMany({ data: [{ name: `H54 Pool ${i}`, sortOrder: 0 }] });
          return { i };
        },
        resolveAudit: ({ i }) => ({
          action: "H54_POOL_MUTATION",
          entity: "Insurance",
          entityId: "collection",
          newState: { i },
        }),
      }),
    ),
  );

  const fulfilled = outcomes.filter((o) => o.status === "fulfilled").length;
  const rejected = outcomes
    .filter((o): o is PromiseRejectedResult => o.status === "rejected")
    .map((o) => (o.reason instanceof Error ? o.reason.message.split("\n").pop() : String(o.reason)));
  console.log(
    JSON.stringify({ total, fulfilled, rejected, elapsedMs: Date.now() - started }),
  );
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
