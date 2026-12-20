import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";

/**
 * Operator copy for Enable custom buttons (NFT-STUDIO-009-H5.6-K).
 * No schema-version words. The upgrade service still owns the transaction.
 */

export const ENABLE_CUSTOM_BUTTONS_LABEL = "Enable custom buttons";
export const ENABLE_CUSTOM_BUTTONS_TITLE = "Enable custom buttons?";
export const ENABLE_CUSTOM_BUTTONS_BODY = [
  "Your current booking links will be copied into your private website draft. You can then edit Hero and Contact buttons, the buttons on article pages, and the web addresses they use.",
  "This does not change your live website.",
  "This changes your private draft only. The page text and design stay as they are, and the booking links shown here are carried forward. Publishing is not available yet. This cannot be undone from the canvas.",
].join("\n\n");

export const CUSTOM_BUTTONS_NEED_DRAFT =
  "Create a private draft before enabling custom buttons.";
export const CUSTOM_BUTTONS_SAVE_FIRST =
  "Save this draft before enabling custom buttons.";
export const CUSTOM_BUTTONS_ENABLED = "Custom buttons enabled.";
export const CUSTOM_BUTTONS_LATER =
  "Hero and Contact buttons are edited on those sections. Web addresses and article-page buttons are edited in Buttons. The homepage preview shows Hero and Contact only. The live website is unchanged.";
export const CUSTOM_BUTTONS_UNAVAILABLE =
  "Custom buttons cannot be enabled until private draft storage is available.";
export const CUSTOM_BUTTONS_NEEDS_ATTENTION =
  "This private draft needs attention before custom buttons can be enabled. It was not changed.";
export const CUSTOM_BUTTONS_HEADWAY_ABSENT =
  "No Headway button will be carried into the draft.";
export const CUSTOM_BUTTONS_HEADWAY_INVALID =
  "Headway is not a usable web address, so no Headway button will be carried into the draft.";
export const CUSTOM_BUTTONS_V2_FIELDS =
  "Buttons are on the Content tab. Web addresses are edited in Buttons, not here.";

export type EnableCustomButtonsInput = {
  expectedDraftRevision: number;
  expectedDraftFingerprint: string;
  expectedHeadwayUrl: string;
  expectedPsychologyTodayUrl: string;
};

export type CustomButtonsReviewResult =
  | {
      ok: true;
      status: "ready";
      draftRevision: number;
      draftFingerprint: string;
      headwayUrl: string;
      psychologyTodayUrl: string;
      headway: "projected" | "absent" | "invalid";
    }
  | {
      ok: true;
      status: "enabled";
      document: HomepageStudioDocumentV2;
      draftRevision: number;
      draftFingerprint: string;
    }
  | {
      ok: false;
      code: string;
      message: string;
      headwayUrl?: string;
      psychologyTodayUrl?: string;
    };

export type EnableCustomButtonsResult =
  | {
      ok: true;
      status: "upgraded" | "enabled";
      document: HomepageStudioDocumentV2;
      draftRevision: number;
      draftFingerprint: string;
    }
  | { ok: false; code: string; message: string };

export function customButtonsFailureMessage(code: string): string {
  switch (code) {
    case "NOT_FOUND":
      return CUSTOM_BUTTONS_NEED_DRAFT;
    case "CONFLICT":
      return "This draft was saved somewhere else. Nothing was changed. Review the links again before trying.";
    case "STALE_FINGERPRINT":
      return "This draft changed after you reviewed it. Nothing was changed. Review the links again.";
    case "STALE_CANONICAL_SOURCE":
      return "The booking links changed after you reviewed them. Nothing was changed. Review the updated links, then try again.";
    case "INVALID_DRAFT":
      return "This private draft needs attention before custom buttons can be enabled. It was not changed.";
    case "PSYCHOLOGY_TODAY_REQUIRED":
      return "Psychology Today is required. Add a Psychology Today web address on the practice profile, then review the links again. Nothing was changed.";
    case "PSYCHOLOGY_TODAY_INVALID":
      return "Psychology Today must be a full web address starting with http:// or https://. Nothing was changed.";
    case "UNAUTHORIZED":
    case "WORKSPACE_DISABLED":
      return "Sign in as an editor or developer to enable custom buttons.";
    case "TABLES_MISSING":
    case "EPOCH_UNAVAILABLE":
    case "CMS_UNAVAILABLE":
      return CUSTOM_BUTTONS_UNAVAILABLE + " Nothing was changed.";
    case "PROJECTION_REJECTED":
      return "These booking links could not be carried into the draft. Nothing was changed.";
    case "UNSUPPORTED_SCHEMA_VERSION":
      return "This private draft cannot be opened, so custom buttons were not enabled.";
    default:
      return "Custom buttons could not be enabled. Nothing was changed.";
  }
}

export function headwayReviewNote(
  headway: "projected" | "absent" | "invalid",
): string | null {
  if (headway === "absent") return CUSTOM_BUTTONS_HEADWAY_ABSENT;
  if (headway === "invalid") return CUSTOM_BUTTONS_HEADWAY_INVALID;
  return null;
}

export function customButtonsStatusLabel(kind: string): string {
  switch (kind) {
    case "need-draft":
      return "Waiting for a private draft";
    case "save-first":
      return "Save the draft first";
    case "ready":
      return "Ready to enable";
    case "enabled":
      return "Enabled";
    case "unavailable":
      return "Unavailable";
    case "blocked":
      return "Needs attention";
    default:
      return "Not available";
  }
}
