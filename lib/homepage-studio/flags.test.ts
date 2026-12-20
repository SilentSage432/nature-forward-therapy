import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  assertUnifiedHomepageStudioPublishReady,
  HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV,
  HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV,
  HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV,
  HOMEPAGE_STUDIO_PUBLISH_ENV,
  isHomepageCanonicalEpochWritesEnabled,
  isHomepageStudioButtonsPublishEnabled,
  isHomepageStudioPrivatePreviewEnabled,
  isHomepageStudioPublishEnabled,
} from "@/lib/homepage-studio/flags";
import { assertHomepageStudioPrivatePreviewMountReady } from "@/lib/homepage-studio/preview-activation";

const ORIGINAL_WRITES = process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV];
const ORIGINAL_PUBLISH = process.env[HOMEPAGE_STUDIO_PUBLISH_ENV];
const ORIGINAL_BUTTONS = process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
const ORIGINAL_PREVIEW = process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV];

afterEach(() => {
  if (ORIGINAL_WRITES === undefined) {
    delete process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV];
  } else {
    process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = ORIGINAL_WRITES;
  }
  if (ORIGINAL_PUBLISH === undefined) {
    delete process.env[HOMEPAGE_STUDIO_PUBLISH_ENV];
  } else {
    process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = ORIGINAL_PUBLISH;
  }
  if (ORIGINAL_BUTTONS === undefined) {
    delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
  } else {
    process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = ORIGINAL_BUTTONS;
  }
  if (ORIGINAL_PREVIEW === undefined) {
    delete process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV];
  } else {
    process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV] = ORIGINAL_PREVIEW;
  }
});

describe("Homepage Studio activation flags", () => {
  it("defaults epoch writes, publish, and private preview to disabled", () => {
    delete process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV];
    delete process.env[HOMEPAGE_STUDIO_PUBLISH_ENV];
    delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
    delete process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV];
    assert.equal(isHomepageCanonicalEpochWritesEnabled(), false);
    assert.equal(isHomepageStudioPublishEnabled(), false);
    assert.equal(isHomepageStudioButtonsPublishEnabled(), false);
    assert.equal(isHomepageStudioPrivatePreviewEnabled(), false);
    const mount = assertHomepageStudioPrivatePreviewMountReady();
    assert.equal(mount.ok, false);
    if (!mount.ok) assert.equal(mount.code, "PRIVATE_PREVIEW_FLAG_DISABLED");
  });

  it("enables only when env equals 1", () => {
    process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
    process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = "true";
    process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV] = "true";
    assert.equal(isHomepageCanonicalEpochWritesEnabled(), true);
    assert.equal(isHomepageStudioPublishEnabled(), false);
    assert.equal(isHomepageStudioPrivatePreviewEnabled(), false);
    process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = "1";
    process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV] = "1";
    process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = "true";
    assert.equal(isHomepageStudioPublishEnabled(), true);
    assert.equal(isHomepageStudioButtonsPublishEnabled(), false);
    process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = "1";
    assert.equal(isHomepageStudioButtonsPublishEnabled(), true);
    assert.equal(isHomepageStudioPrivatePreviewEnabled(), true);
    assert.equal(assertHomepageStudioPrivatePreviewMountReady().ok, true);
  });

  it("rejects unified publish when publish flag is off", async () => {
    delete process.env[HOMEPAGE_STUDIO_PUBLISH_ENV];
    process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
    const result = await assertUnifiedHomepageStudioPublishReady({
      probeEpochTable: async () => ({ ok: true, epoch: 0 }),
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "PUBLISH_FLAG_DISABLED");

    process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = "1";
    const buttonsOn = await assertUnifiedHomepageStudioPublishReady({
      probeEpochTable: async () => ({ ok: true, epoch: 0 }),
    });
    assert.equal(buttonsOn.ok, false);
    if (!buttonsOn.ok) assert.equal(buttonsOn.code, "PUBLISH_FLAG_DISABLED");
  });

  it("rejects unified publish when epoch writes are off", async () => {
    process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = "1";
    delete process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV];
    const result = await assertUnifiedHomepageStudioPublishReady({
      probeEpochTable: async () => ({ ok: true, epoch: 0 }),
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "EPOCH_WRITES_DISABLED");
  });

  it("rejects unified publish when epoch table probe fails", async () => {
    process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = "1";
    process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
    const result = await assertUnifiedHomepageStudioPublishReady({
      probeEpochTable: async () => ({
        ok: false,
        reason: "HomepageCanonicalEpoch table does not exist (H0 SQL not applied).",
      }),
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "EPOCH_TABLE_NOT_READY");
  });

  it("accepts unified publish readiness when flags and probe succeed", async () => {
    process.env[HOMEPAGE_STUDIO_PUBLISH_ENV] = "1";
    process.env[HOMEPAGE_CANONICAL_EPOCH_WRITES_ENV] = "1";
    const result = await assertUnifiedHomepageStudioPublishReady({
      probeEpochTable: async () => ({ ok: true, epoch: 3 }),
    });
    assert.equal(result.ok, true);
  });
});
