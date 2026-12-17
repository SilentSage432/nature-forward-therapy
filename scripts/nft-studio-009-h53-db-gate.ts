/**
 * NFT-STUDIO-009-H5.3 — per-process database safety gate.
 *
 * Run immediately before ANY database-mutating command:
 *
 *   DATABASE_URL=… DIRECT_URL=… \
 *     node --import tsx scripts/nft-studio-009-h53-db-gate.ts [--live] \
 *     && <the actual command, run with the same explicit env>
 *
 * It resolves the EFFECTIVE DATABASE_URL / DIRECT_URL of this process (never
 * .env files), proves loopback host + explicit port + database
 * `nft_h53_integration_test`, and with `--live` also asks the server what it
 * really is (current_database / inet_server_addr / inet_server_port).
 *
 * Exit code 0 only when the target is proven local and disposable.
 * Credentials are never printed.
 */

import { execFileSync } from "node:child_process";
import { assertH53ProcessDatabaseEnvironment } from "@/lib/homepage-studio/test-db-guard";

function main() {
  const identity = assertH53ProcessDatabaseEnvironment(process.env);
  console.log(
    `[h53-gate] env OK: host=${identity.host} port=${identity.port} database=${identity.database}`,
  );

  if (process.argv.includes("--live")) {
    const out = execFileSync(
      "psql",
      [
        process.env.DATABASE_URL!,
        "-X",
        "-At",
        "-F",
        "|",
        "-c",
        "SELECT current_database(), COALESCE(inet_server_addr()::text,'unix-socket'), inet_server_port()",
      ],
      { encoding: "utf8" },
    ).trim();
    const [db, addr, port] = out.split("|");
    const addrHost = addr.replace(/\/\d+$/, "");
    const local = addrHost === "127.0.0.1" || addrHost === "::1";
    if (db !== identity.database || !local || port !== identity.port) {
      console.error(
        `[h53-gate] LIVE MISMATCH: server reports db=${db} addr=${addr} port=${port}`,
      );
      process.exit(2);
    }
    console.log(
      `[h53-gate] live OK: server reports db=${db} addr=${addrHost} port=${port}`,
    );
  }
}

try {
  main();
} catch (error) {
  console.error(
    `[h53-gate] REFUSED: ${error instanceof Error ? error.message : "unknown error"}`,
  );
  process.exit(1);
}
