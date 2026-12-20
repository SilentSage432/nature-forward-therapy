export {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  homepageStudioContentSchema,
  homepageStudioDocumentSchema,
  parseHomepageStudioDocument,
  parseHomepageStudioDocumentJson,
  type HomepageStudioContent,
  type HomepageStudioDocument,
  type HomepageStudioParseResult,
} from "@/lib/homepage-studio/schema";

export {
  HOMEPAGE_CONTENT_FINGERPRINT_VERSION,
  fingerprintCanonicalHomepageProjection,
  fingerprintHomepageStudioContent,
  normalizeHomepageStudioContentForFingerprint,
  projectFromSiteContent,
  projectHomepageStudioContent,
  serializeHomepageContentFingerprintPayload,
  type CanonicalHomepageProjectionInput,
} from "@/lib/homepage-studio/fingerprint";

export {
  HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV,
  HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV,
  HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV,
  HOMEPAGE_STUDIO_PUBLISH_ENV,
  assertUnifiedHomepageStudioPublishReady,
  isHomepageCanonicalEpochWritesEnabled,
  isHomepageStudioButtonsPublishEnabled,
  isHomepageStudioPrivatePreviewEnabled,
  isHomepageStudioPublishEnabled,
  type HomepageStudioPublishReadiness,
} from "@/lib/homepage-studio/flags";

export {
  HOMEPAGE_STUDIO_PREVIEW_FORBIDDEN_MUTATION_IMPORTS,
  HOMEPAGE_STUDIO_PREVIEW_FORBIDDEN_PUBLIC_IMPORTS,
  HOMEPAGE_STUDIO_PREVIEW_PUBLIC_ISOLATION_GLOBS,
  assertHomepageStudioPrivatePreviewMountReady,
  type HomepageStudioPrivatePreviewMountReadiness,
} from "@/lib/homepage-studio/preview-activation";

export {
  HOMEPAGE_STUDIO_SECTION_IDS,
  HOMEPAGE_STUDIO_CHROME_IDS,
  isHomepageStudioSectionId,
  resolveHomepageStudioSectionId,
  type HomepageStudioChromeId,
  type HomepageStudioSectionId,
} from "@/lib/homepage-studio/sections";

export {
  HOMEPAGE_STUDIO_PREVIEW_ZOOM_OPTIONS,
  computeHomepageStudioPreviewLayout,
  isHomepageStudioPreviewZoomId,
  type HomepageStudioPreviewLayout,
  type HomepageStudioPreviewZoomId,
  HOMEPAGE_STUDIO_PREVIEW_VIEWPORTS,
  HOMEPAGE_STUDIO_PREVIEW_VIEWPORT_MODES,
  getHomepageStudioPreviewViewport,
  isHomepageStudioPreviewViewportMode,
  type HomepageStudioPreviewViewportMode,
  type HomepageStudioPreviewViewportSpec,
} from "@/lib/homepage-studio/preview-viewport";

export {
  resolveHomepageStudioPreviewDocument,
  type PreviewDocumentSource,
  type ResolvePreviewDocumentInput,
  type ResolvePreviewDocumentResult,
} from "@/lib/homepage-studio/preview-precedence";

export { siteContentFromHomepageStudioDocument } from "@/lib/homepage-studio/document-to-site-content";

export {
  HOMEPAGE_STUDIO_PREVIEW_MAX_SERIALIZED_CHARS,
  HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
  HOMEPAGE_STUDIO_PREVIEW_SOURCE,
  createHomepageStudioPreviewEnableSelectionMessage,
  createHomepageStudioPreviewReadyMessage,
  createHomepageStudioPreviewRenderErrorMessage,
  createHomepageStudioPreviewRequestReadyMessage,
  createHomepageStudioPreviewSectionSelectedMessage,
  createHomepageStudioPreviewSetDocumentMessage,
  createHomepageStudioPreviewSetSelectionMessage,
  createHomepageStudioPreviewSetViewportMessage,
  createHomepageStudioPreviewValidationErrorMessage,
  parseHomepageStudioPreviewMessage,
  shouldApplyHomepageStudioPreviewSequence,
  type HomepageStudioPreviewMessage,
  type HomepageStudioPreviewParseResult,
} from "@/lib/homepage-studio/preview-protocol";

export {
  HOMEPAGE_CANONICAL_EPOCH_KEY,
  HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY,
  HomepageCanonicalEpochError,
  acquireHomepageCanonicalEpochLock,
  bumpHomepageCanonicalEpoch,
  probeHomepageCanonicalEpochTable,
  runHomepageCmsMutation,
  type HomepageCmsTx,
  type RunHomepageCmsMutationResult,
} from "@/lib/homepage-studio/canonical-epoch";

export {
  HOMEPAGE_STUDIO_STATE_KEY,
  type DiscardLocalUnsavedContract,
  type HomepageStudioStatus,
  type HomepageStudioWorkspace,
  type HomepageStudioWorkspaceInvalid,
  type StudioActor,
  type StudioDesignSource,
  type StudioOperationResult,
} from "@/lib/homepage-studio/types";

export {
  createDiscardLocalUnsavedContract,
  discardLocalUnsavedEdits,
  isLocalDraftDirty,
} from "@/lib/homepage-studio/client-contract";

export {
  ensureHomepageStudioWorkspace,
  getHomepageStudioStatus,
  loadHomepageStudioWorkspace,
  resetHomepageStudioDraftFromLive,
  saveHomepageStudioDraft,
} from "@/lib/homepage-studio/service";

export {
  loadLiveHomepageStudioContent,
  resolveDesignForStudioBaseline,
} from "@/lib/homepage-studio/live-content";

export {
  CANVAS_INSPECTOR_WIDTH_CSS,
  HOMEPAGE_STUDIO_CANVAS_PATH,
  HOMEPAGE_STUDIO_OVERVIEW_PATH,
  HOMEPAGE_STUDIO_PREVIEW_FRAME_PATH,
  canvasColumnBudget,
  canvasInspectorWidthPx,
  isHomepageStudioCanvasPath,
  supportDeskPlacementForPath,
  type CanvasColumnBudget,
  type SupportDeskPlacement,
} from "@/lib/homepage-studio/canvas-layout";
