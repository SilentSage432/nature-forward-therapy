import {
  parseHomepageStudioDocumentByVersion,
  type HomepageStudioDocumentVersioned,
} from "@/lib/homepage-studio/document-version";
import {
  isHomepageStudioSectionId,
  type HomepageStudioSectionId,
} from "@/lib/homepage-studio/sections";
import {
  isHomepageStudioPreviewViewportMode,
  type HomepageStudioPreviewViewportMode,
} from "@/lib/homepage-studio/preview-viewport";
import {
  createStudioPreviewDocumentId,
  isStudioPreviewDocumentId,
} from "@/lib/site-design/preview-handshake";

/**
 * Homepage Studio private preview postMessage protocol.
 *
 * Separate channel from Design-only `nft-studio-preview` so existing
 * DesignPreviewPane / StudioPreviewFrameClient behavior stays intact.
 */

export const HOMEPAGE_STUDIO_PREVIEW_SOURCE =
  "nft-homepage-studio-preview" as const;

export const HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION = 1 as const;

/** Document payloads are larger than SiteDesign-only messages. */
export const HOMEPAGE_STUDIO_PREVIEW_MAX_SERIALIZED_CHARS = 250_000;

export type HomepageStudioPreviewReadyMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_READY";
  documentId: string;
};

export type HomepageStudioPreviewRequestReadyMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_REQUEST_READY";
};

export type HomepageStudioPreviewSetDocumentMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT";
  /** Monotonic parent sequence — iframe ignores older sequences. */
  sequence: number;
  document: HomepageStudioDocumentVersioned;
};

export const HOMEPAGE_STUDIO_PREVIEW_VIEWS = ["homepage", "article"] as const;

export type HomepageStudioPreviewView = (typeof HOMEPAGE_STUDIO_PREVIEW_VIEWS)[number];

export function isHomepageStudioPreviewView(
  value: unknown,
): value is HomepageStudioPreviewView {
  return value === "homepage" || value === "article";
}

export type HomepageStudioPreviewSetViewMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_SET_VIEW";
  sequence: number;
  view: HomepageStudioPreviewView;
};

export type HomepageStudioPreviewSetViewportMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_SET_VIEWPORT";
  sequence: number;
  mode: HomepageStudioPreviewViewportMode;
};

export type HomepageStudioPreviewEnableSelectionMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_ENABLE_SELECTION";
  sequence: number;
  enabled: boolean;
};

/**
 * Parent -> frame: the parent workspace is the single authority for section
 * selection. The frame only highlights/scrolls to what the parent sends.
 */
export type HomepageStudioPreviewSetSelectionMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_SET_SELECTION";
  sequence: number;
  sectionId: HomepageStudioSectionId | null;
  /**
   * Scroll the section into view. True for navigator-originated selection;
   * false when the selection came from a click inside the frame itself.
   */
  reveal: boolean;
};

export type HomepageStudioPreviewSectionSelectedMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_SECTION_SELECTED";
  sequence: number;
  sectionId: HomepageStudioSectionId | null;
};

export type HomepageStudioPreviewValidationErrorMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_VALIDATION_ERROR";
  sequence: number;
  issues: string[];
  message: string;
};

export type HomepageStudioPreviewRenderErrorMessage = {
  source: typeof HOMEPAGE_STUDIO_PREVIEW_SOURCE;
  protocolVersion: typeof HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION;
  type: "HOMEPAGE_STUDIO_PREVIEW_RENDER_ERROR";
  sequence: number;
  message: string;
};

export type HomepageStudioPreviewMessage =
  | HomepageStudioPreviewReadyMessage
  | HomepageStudioPreviewRequestReadyMessage
  | HomepageStudioPreviewSetDocumentMessage
  | HomepageStudioPreviewSetViewMessage
  | HomepageStudioPreviewSetViewportMessage
  | HomepageStudioPreviewEnableSelectionMessage
  | HomepageStudioPreviewSetSelectionMessage
  | HomepageStudioPreviewSectionSelectedMessage
  | HomepageStudioPreviewValidationErrorMessage
  | HomepageStudioPreviewRenderErrorMessage;

export type HomepageStudioPreviewParseFailure = {
  ok: false;
  reason:
    | "not-object"
    | "source"
    | "protocol-version"
    | "type"
    | "origin"
    | "source-window"
    | "oversized"
    | "invalid-document"
    | "invalid-document-id"
    | "invalid-sequence"
    | "invalid-section"
    | "invalid-viewport"
    | "invalid-view";
};

export type HomepageStudioPreviewParseSuccess = {
  ok: true;
  message: HomepageStudioPreviewMessage;
};

export type HomepageStudioPreviewParseResult =
  | HomepageStudioPreviewParseSuccess
  | HomepageStudioPreviewParseFailure;

export type HomepageStudioPreviewTransportChecks = {
  expectedOrigin: string;
  actualOrigin: string;
  eventSource: MessageEventSource | null;
  expectedSource: MessageEventSource | null;
};

function isOversized(value: unknown): boolean {
  try {
    return (
      JSON.stringify(value).length > HOMEPAGE_STUDIO_PREVIEW_MAX_SERIALIZED_CHARS
    );
  } catch {
    return true;
  }
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function parseHomepageStudioPreviewMessage(
  value: unknown,
  transport?: HomepageStudioPreviewTransportChecks,
): HomepageStudioPreviewParseResult {
  if (transport) {
    if (transport.actualOrigin !== transport.expectedOrigin) {
      return { ok: false, reason: "origin" };
    }
    if (
      !transport.expectedSource ||
      !transport.eventSource ||
      transport.eventSource !== transport.expectedSource
    ) {
      return { ok: false, reason: "source-window" };
    }
  }

  if (!value || typeof value !== "object") {
    return { ok: false, reason: "not-object" };
  }
  if (isOversized(value)) {
    return { ok: false, reason: "oversized" };
  }

  const message = value as Record<string, unknown>;
  if (message.source !== HOMEPAGE_STUDIO_PREVIEW_SOURCE) {
    return { ok: false, reason: "source" };
  }
  if (message.protocolVersion !== HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION) {
    return { ok: false, reason: "protocol-version" };
  }

  switch (message.type) {
    case "HOMEPAGE_STUDIO_PREVIEW_READY": {
      if (!isStudioPreviewDocumentId(message.documentId)) {
        return { ok: false, reason: "invalid-document-id" };
      }
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_READY",
          documentId: message.documentId,
        },
      };
    }
    case "HOMEPAGE_STUDIO_PREVIEW_REQUEST_READY":
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_REQUEST_READY",
        },
      };
    case "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT": {
      if (!isNonNegativeInt(message.sequence)) {
        return { ok: false, reason: "invalid-sequence" };
      }
      const parsed = parseHomepageStudioDocumentByVersion(message.document);
      if (!parsed.ok) {
        return { ok: false, reason: "invalid-document" };
      }
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
          sequence: message.sequence,
          document: parsed.document,
        },
      };
    }
    case "HOMEPAGE_STUDIO_PREVIEW_SET_VIEW": {
      if (!isNonNegativeInt(message.sequence)) {
        return { ok: false, reason: "invalid-sequence" };
      }
      if (!isHomepageStudioPreviewView(message.view)) {
        return { ok: false, reason: "invalid-view" };
      }
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_SET_VIEW",
          sequence: message.sequence,
          view: message.view,
        },
      };
    }
    case "HOMEPAGE_STUDIO_PREVIEW_SET_VIEWPORT": {
      if (!isNonNegativeInt(message.sequence)) {
        return { ok: false, reason: "invalid-sequence" };
      }
      if (!isHomepageStudioPreviewViewportMode(message.mode)) {
        return { ok: false, reason: "invalid-viewport" };
      }
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_SET_VIEWPORT",
          sequence: message.sequence,
          mode: message.mode,
        },
      };
    }
    case "HOMEPAGE_STUDIO_PREVIEW_ENABLE_SELECTION": {
      if (!isNonNegativeInt(message.sequence)) {
        return { ok: false, reason: "invalid-sequence" };
      }
      if (typeof message.enabled !== "boolean") {
        return { ok: false, reason: "type" };
      }
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_ENABLE_SELECTION",
          sequence: message.sequence,
          enabled: message.enabled,
        },
      };
    }
    case "HOMEPAGE_STUDIO_PREVIEW_SET_SELECTION": {
      if (!isNonNegativeInt(message.sequence)) {
        return { ok: false, reason: "invalid-sequence" };
      }
      if (
        message.sectionId !== null &&
        !isHomepageStudioSectionId(message.sectionId)
      ) {
        return { ok: false, reason: "invalid-section" };
      }
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_SET_SELECTION",
          sequence: message.sequence,
          sectionId: message.sectionId,
          reveal: message.reveal === true,
        },
      };
    }
    case "HOMEPAGE_STUDIO_PREVIEW_SECTION_SELECTED": {
      if (!isNonNegativeInt(message.sequence)) {
        return { ok: false, reason: "invalid-sequence" };
      }
      if (
        message.sectionId !== null &&
        !isHomepageStudioSectionId(message.sectionId)
      ) {
        return { ok: false, reason: "invalid-section" };
      }
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_SECTION_SELECTED",
          sequence: message.sequence,
          sectionId: message.sectionId,
        },
      };
    }
    case "HOMEPAGE_STUDIO_PREVIEW_VALIDATION_ERROR": {
      if (!isNonNegativeInt(message.sequence)) {
        return { ok: false, reason: "invalid-sequence" };
      }
      if (typeof message.message !== "string") {
        return { ok: false, reason: "type" };
      }
      const issues = Array.isArray(message.issues)
        ? message.issues.map(String)
        : [];
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_VALIDATION_ERROR",
          sequence: message.sequence,
          issues,
          message: message.message,
        },
      };
    }
    case "HOMEPAGE_STUDIO_PREVIEW_RENDER_ERROR": {
      if (!isNonNegativeInt(message.sequence)) {
        return { ok: false, reason: "invalid-sequence" };
      }
      if (typeof message.message !== "string") {
        return { ok: false, reason: "type" };
      }
      return {
        ok: true,
        message: {
          source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
          protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
          type: "HOMEPAGE_STUDIO_PREVIEW_RENDER_ERROR",
          sequence: message.sequence,
          message: message.message,
        },
      };
    }
    default:
      return { ok: false, reason: "type" };
  }
}

/** Reject stale sequenced messages (equal sequence is treated as stale). */
export function shouldApplyHomepageStudioPreviewSequence(
  lastAppliedSequence: number,
  incomingSequence: number,
): boolean {
  return incomingSequence > lastAppliedSequence;
}

export function createHomepageStudioPreviewReadyMessage(
  documentId: string = createStudioPreviewDocumentId(),
): HomepageStudioPreviewReadyMessage {
  if (!isStudioPreviewDocumentId(documentId)) {
    throw new Error("Homepage Studio preview READY requires a valid documentId.");
  }
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_READY",
    documentId,
  };
}

export function createHomepageStudioPreviewRequestReadyMessage(): HomepageStudioPreviewRequestReadyMessage {
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_REQUEST_READY",
  };
}

export function createHomepageStudioPreviewSetDocumentMessage(input: {
  sequence: number;
  document: HomepageStudioDocumentVersioned;
}): HomepageStudioPreviewSetDocumentMessage {
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
    sequence: input.sequence,
    document: input.document,
  };
}

export function createHomepageStudioPreviewSetViewMessage(input: {
  sequence: number;
  view: HomepageStudioPreviewView;
}): HomepageStudioPreviewSetViewMessage {
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_SET_VIEW",
    sequence: input.sequence,
    view: input.view,
  };
}

export function createHomepageStudioPreviewSetViewportMessage(input: {
  sequence: number;
  mode: HomepageStudioPreviewViewportMode;
}): HomepageStudioPreviewSetViewportMessage {
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_SET_VIEWPORT",
    sequence: input.sequence,
    mode: input.mode,
  };
}

export function createHomepageStudioPreviewEnableSelectionMessage(input: {
  sequence: number;
  enabled: boolean;
}): HomepageStudioPreviewEnableSelectionMessage {
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_ENABLE_SELECTION",
    sequence: input.sequence,
    enabled: input.enabled,
  };
}

export function createHomepageStudioPreviewSetSelectionMessage(input: {
  sequence: number;
  sectionId: HomepageStudioSectionId | null;
  reveal?: boolean;
}): HomepageStudioPreviewSetSelectionMessage {
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_SET_SELECTION",
    sequence: input.sequence,
    sectionId: input.sectionId,
    reveal: input.reveal === true,
  };
}

export function createHomepageStudioPreviewSectionSelectedMessage(input: {
  sequence: number;
  sectionId: HomepageStudioSectionId | null;
}): HomepageStudioPreviewSectionSelectedMessage {
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_SECTION_SELECTED",
    sequence: input.sequence,
    sectionId: input.sectionId,
  };
}

export function createHomepageStudioPreviewValidationErrorMessage(input: {
  sequence: number;
  message: string;
  issues?: string[];
}): HomepageStudioPreviewValidationErrorMessage {
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_VALIDATION_ERROR",
    sequence: input.sequence,
    message: input.message,
    issues: input.issues ?? [],
  };
}

export function createHomepageStudioPreviewRenderErrorMessage(input: {
  sequence: number;
  message: string;
}): HomepageStudioPreviewRenderErrorMessage {
  return {
    source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
    protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
    type: "HOMEPAGE_STUDIO_PREVIEW_RENDER_ERROR",
    sequence: input.sequence,
    message: input.message,
  };
}
