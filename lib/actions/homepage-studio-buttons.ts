"use server";

/**
 * Studio buttons publication actions (NFT-STUDIO-009-H6-G).
 *
 * These functions are reachable as server actions. Hiding the canvas
 * control is not the security boundary. Each action checks
 * HOMEPAGE_STUDIO_BUTTONS_PUBLISH itself, and publication then calls
 * publishHomepageStudioButtons, which checks the same flag, the session,
 * and the role again.
 *
 * The client may send only the three expected counters. Actor, role,
 * and a draft document are rejected before the boundary runs. This file
 * does not write link rows. After a confirmed commit it asks the public
 * button cache to refresh. A refresh failure stays a successful commit.
 */

import { publishHomepageStudioButtons } from "@/lib/homepage-studio/buttons-publication";
import { attachPublishedButtonRefresh } from "@/lib/published-button-refresh";
import {
  buttonsCommitRequest,
  disabledButtonsCommitReview,
  disabledButtonsPublication,
  rejectButtonsPublicationRequest,
} from "@/lib/homepage-studio/buttons-commit";
import { runHomepageStudioButtonsReview } from "@/lib/homepage-studio/buttons-commit-server";
import { isHomepageStudioButtonsPublishEnabled } from "@/lib/homepage-studio/flags";

export async function reviewHomepageStudioButtonsAction() {
  if (!isHomepageStudioButtonsPublishEnabled()) return disabledButtonsCommitReview();
  return runHomepageStudioButtonsReview();
}

export async function publishHomepageStudioButtonsAction(request: unknown) {
  if (!isHomepageStudioButtonsPublishEnabled()) return disabledButtonsPublication();
  const rejected = rejectButtonsPublicationRequest(request);
  if (rejected) return rejected;
  const counters = buttonsCommitRequest(request);
  if (!counters) {
    return {
      ok: false as const,
      code: "INVALID_REQUEST" as const,
      message: "The publication request must be an object. Nothing was written.",
    };
  }
  return attachPublishedButtonRefresh(await publishHomepageStudioButtons(counters));
}
