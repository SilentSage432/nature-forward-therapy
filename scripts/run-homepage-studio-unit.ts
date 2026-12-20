/**
 * Homepage Studio unit tests (NFT-STUDIO-009-H6-L).
 *
 * Inherited database URLs, including values Prisma would load from `.env`,
 * are cleared before the test process starts. Database integration tests
 * stay behind `npm run test:homepage-studio:db`.
 */

import { spawn } from "node:child_process";
import {
  HOMEPAGE_STUDIO_UNIT_FILES,
  homepageStudioUnitEnv,
} from "@/lib/homepage-studio/unit-command";

const child = spawn(
  process.execPath,
  ["--import", "tsx", "--test", ...HOMEPAGE_STUDIO_UNIT_FILES],
  {
    env: homepageStudioUnitEnv(process.env) as NodeJS.ProcessEnv,
    stdio: "inherit",
  },
);

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
