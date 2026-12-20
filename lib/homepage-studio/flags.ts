/**
 * Homepage Studio / canonical-epoch activation flags.
 *
 * Defaults are OFF. No silent production activation.
 *
 * Migration-before-activation sequence (operator-authorized):
 * 1. Apply H0 SQL on disposable DB, verify epoch singleton.
 * 2. Deploy code that includes H2 writers (this tranche).
 * 3. Set HOMEPAGE_CANONICAL_EPOCH_WRITES=1 only after epoch table is present.
 * 4. Only later: HOMEPAGE_STUDIO_PUBLISH=1 after draft service + publish TX land
 *    and assertUnifiedHomepageStudioPublishReady() returns ok.
 *
 * Fail-closed: when HOMEPAGE_CANONICAL_EPOCH_WRITES=1, CMS writers require a
 * successful in-TX epoch bump. Missing table → mutation fails (no silent skip).
 * Unified publish helpers refuse unless writes flag + epoch table are ready.
 */

export const HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV =
  "HOMEPAGE_CANONICAL_EPOCH_WRITES" as const;

export const HOMEPAGE_STUDIO_PUBLISH_ENV = "HOMEPAGE_STUDIO_PUBLISH" as const;

/**
 * Buttons-only publication (NFT-STUDIO-009-H6-F).
 * Independent of HOMEPAGE_STUDIO_PUBLISH and HOMEPAGE_CANONICAL_EPOCH_WRITES.
 * Setting this does not make unified publication ready and does not make
 * other CMS mutations bump the canonical epoch. Defaults OFF.
 */
export const HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV =
  "HOMEPAGE_STUDIO_BUTTONS_PUBLISH" as const;

/**
 * Future private Homepage Studio preview mount flag.
 * H4 ships infrastructure only — remain OFF until a controlled H5+ tranche.
 */
export const HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV =
  "HOMEPAGE_STUDIO_PRIVATE_PREVIEW" as const;

function envEnabled(name: string): boolean {
  return process.env[name]?.trim() === "1";
}

/** When true, supported homepage CMS mutations must bump HomepageCanonicalEpoch. */
export function isHomepageCanonicalEpochWritesEnabled(): boolean {
  return envEnabled(HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV);
}

/**
 * Future unified publish flag. H2 only provides readiness gating —
 * publish implementation remains unauthorized.
 */
export function isHomepageStudioPublishEnabled(): boolean {
  return envEnabled(HOMEPAGE_STUDIO_PUBLISH_ENV);
}

/** When true, the buttons publication boundary may call the private writer. */
export function isHomepageStudioButtonsPublishEnabled(): boolean {
  return envEnabled(HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV);
}

/**
 * When true, a future authenticated Studio route may mount private preview UI.
 * Defaults OFF. H4 components exist but must not be route-mounted while false.
 */
export function isHomepageStudioPrivatePreviewEnabled(): boolean {
  return envEnabled(HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV);
}

export type HomepageStudioPublishReadiness =
  | { ok: true }
  | {
      ok: false;
      code:
        | "PUBLISH_FLAG_DISABLED"
        | "EPOCH_WRITES_DISABLED"
        | "EPOCH_TABLE_NOT_READY"
        | "EPOCH_PROBE_ERROR";
      message: string;
    };

export type EpochTableProbe = {
  probeEpochTable: () => Promise<
    | { ok: true; epoch: number }
    | { ok: false; reason: string }
  >;
};

/**
 * Fail-closed gate for future unified Studio publication.
 * Does not enable publish — only reports whether prerequisites are satisfied.
 */
export async function assertUnifiedHomepageStudioPublishReady(
  probe: EpochTableProbe,
): Promise<HomepageStudioPublishReadiness> {
  if (!isHomepageStudioPublishEnabled()) {
    return {
      ok: false,
      code: "PUBLISH_FLAG_DISABLED",
      message:
        "HOMEPAGE_STUDIO_PUBLISH is not enabled. Unified publication remains inactive.",
    };
  }

  if (!isHomepageCanonicalEpochWritesEnabled()) {
    return {
      ok: false,
      code: "EPOCH_WRITES_DISABLED",
      message:
        "HOMEPAGE_STUDIO_PUBLISH requires HOMEPAGE_CANONICAL_EPOCH_WRITES=1 so CMS writers participate in the epoch protocol.",
    };
  }

  try {
    const probed = await probe.probeEpochTable();
    if (!probed.ok) {
      return {
        ok: false,
        code: "EPOCH_TABLE_NOT_READY",
        message: probed.reason,
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      code: "EPOCH_PROBE_ERROR",
      message:
        error instanceof Error
          ? error.message
          : "Failed to probe HomepageCanonicalEpoch.",
    };
  }
}
