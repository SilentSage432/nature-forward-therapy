/**
 * NFT-STUDIO-009-H6-G — Studio buttons publication UI acceptance.
 * Markup is rendered without a browser. Keyboard and focus behavior that
 * static markup cannot execute is checked in the component source.
 */

import assert from "node:assert/strict";
import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  ButtonsCommitDialogBody,
  CanvasButtonsCommit,
} from "@/components/admin/studio/CanvasButtonsCommit";
import {
  BUTTONS_COMMIT_DISTINCTION,
  BUTTONS_COMMIT_EMPTY_LABEL,
  BUTTONS_COMMIT_PUBLIC_STATUS,
  BUTTONS_COMMIT_SUCCESS_MESSAGE,
  BUTTONS_COMMIT_UNKNOWN_MESSAGE,
  type ButtonsCommitPhase,
  type ReadyButtonsCommitReview,
} from "@/lib/homepage-studio/buttons-commit";

const root = path.resolve(import.meta.dirname, "../..");

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const review: ReadyButtonsCommitReview = {
  ok: true,
  code: "READY",
  expectedDraftRevision: 7,
  expectedCanonicalEpoch: 8,
  expectedGeneration: 2,
  visibleButtonCount: 1,
  buttons: [
    {
      surface: "hero",
      label: "Portal",
      destination: "https://example.com/portal",
      visible: true,
      emphasis: "primary",
      enabled: true,
    },
  ],
  findings: ["Contact will show no button."],
  publicIntegration: "after-refresh",
};

function body(phase: ButtonsCommitPhase, canReview = true): string {
  return renderToStaticMarkup(
    createElement(ButtonsCommitDialogBody, {
      phase,
      canReview,
      cancelRef: createRef<HTMLButtonElement>(),
      closeRef: createRef<HTMLButtonElement>(),
      onReview() {},
      onConfirm() {},
      onDismiss() {},
      onAcknowledge() {},
    }),
  );
}

function buttonTag(html: string, testId: string): string {
  const match = html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`));
  assert.ok(match, testId);
  return match[0] ?? "";
}

function opener(canReview: boolean, reason: string | null): string {
  return renderToStaticMarkup(
    createElement(CanvasButtonsCommit, {
      review: async () => review,
      publish: async () => {
        throw new Error("publication must not run while rendering");
      },
      availability: { canReview, reason },
    }),
  );
}

describe("H6-G Studio buttons publication UI", () => {
  const workspace = read("components/admin/studio/CanvasDesignWorkspace.tsx");
  const page = read("app/admin/studio/canvas/page.tsx");
  const control = read("components/admin/studio/CanvasButtonsCommit.tsx");

  it("A. the control is omitted unless the server enables it", () => {
    assert.match(page, /isHomepageStudioButtonsPublishEnabled\(\)/);
    assert.match(page, /: null/);
    assert.match(workspace, /buttonsCommit \?/);
    assert.doesNotMatch(opener(true, null), /buttons-commit-dialog/);
  });

  it("B. Save Draft stays a separate control", () => {
    assert.match(workspace, /data-testid="save-draft"/);
    assert.match(workspace, /This does not publish anything/);
    assert.match(workspace, /it never publishes/);
    assert.doesNotMatch(control, /data-testid="save-draft"/);
    assert.match(control, /does not save the draft/i);
  });

  it("C. unsaved edits disable review and explain why", () => {
    const html = opener(false, "Save the draft before reviewing button publication.");
    assert.match(html, /disabled=/);
    assert.match(html, /Save the draft before reviewing button publication/);
    assert.match(workspace, /buttonsCommitAvailability/);
  });

  it("F and G. the review shows the saved buttons and requires a separate confirmation", () => {
    const html = body({
      kind: "review",
      review,
      acknowledgedEmpty: false,
      publishing: false,
    });
    assert.match(html, /hero/);
    assert.match(html, /Portal/);
    assert.match(html, /https:\/\/example.com\/portal/);
    assert.match(html, /Visible/);
    assert.match(html, /primary/);
    assert.match(html, /Enabled/);
    assert.match(html, /Contact will show no button/);
    assert.match(html, /Saved draft revision 7/);
    assert.match(html, /Publication generation 2/);
    assert.match(html, /Canonical epoch 8/);
    assert.match(html, /Commit button configuration/);
    assert.match(BUTTONS_COMMIT_DISTINCTION, /does not save the draft/);
    assert.match(BUTTONS_COMMIT_DISTINCTION, /replaces the previously committed button snapshot/);
    assert.match(BUTTONS_COMMIT_DISTINCTION, /has not checked what visitors see/);
    assert.match(control, /\{BUTTONS_COMMIT_DISTINCTION\}/);
    assert.doesNotMatch(html, /buttons-commit-empty-ack/);
  });

  it("H. an empty publication cannot be confirmed until it is acknowledged", () => {
    const empty = body({
      kind: "review",
      review: { ...review, visibleButtonCount: 0, buttons: [] },
      acknowledgedEmpty: false,
      publishing: false,
    });
    assert.match(empty, /empty button configuration/);
    assert.match(empty, new RegExp(BUTTONS_COMMIT_EMPTY_LABEL.slice(0, 24)));
    assert.match(buttonTag(empty, "buttons-commit-confirm"), /disabled=""/);
    const acknowledged = body({
      kind: "review",
      review: { ...review, visibleButtonCount: 0, buttons: [] },
      acknowledgedEmpty: true,
      publishing: false,
    });
    assert.doesNotMatch(buttonTag(acknowledged, "buttons-commit-confirm"), /disabled=""/);
  });

  it("K and L. conflict and an unknown outcome offer review instead of another commit", () => {
    const conflict = body({ kind: "conflict", message: "The publication state changed before confirmation." });
    assert.match(conflict, /data-testid="buttons-commit-conflict"/);
    assert.match(conflict, /role="alert"/);
    assert.match(conflict, /Review the current saved draft/);
    assert.doesNotMatch(conflict, /buttons-commit-confirm/);

    const unknown = body({ kind: "unknown", message: BUTTONS_COMMIT_UNKNOWN_MESSAGE });
    assert.match(unknown, /data-testid="buttons-commit-unknown"/);
    assert.match(unknown, /do not retry/i);
    assert.doesNotMatch(unknown, /buttons-commit-confirm/);
    const blocked = body({ kind: "unknown", message: BUTTONS_COMMIT_UNKNOWN_MESSAGE }, false);
    assert.match(buttonTag(blocked, "buttons-commit-refresh"), /disabled=""/);
  });

  it("M and N. success names the committed generation and does not claim the public website changed", () => {
    const html = body({
      kind: "success",
      draftRevision: 7,
      generation: 3,
      canonicalEpoch: 9,
      visibleButtonCount: 1,
      publicRefresh: "requested",
    });
    assert.match(html, new RegExp(BUTTONS_COMMIT_SUCCESS_MESSAGE.replace(/[.]/g, "\\.")));
    assert.match(html, /Publication generation 3/);
    assert.match(html, /Canonical epoch 9/);
    assert.match(html, /Public pages were asked to refresh/);
    assert.doesNotMatch(html, /visitors will see/i);
    const corpus = `${control}\n${workspace}\n${page}\n${html}`;
    assert.doesNotMatch(corpus, /live website has been updated/i);
    assert.doesNotMatch(corpus, /your live website/i);
    assert.doesNotMatch(html, /visitors will see/i);
  });

  it("O and P. navigation stays put and public pages do not host the commit dialog", () => {
    for (const rel of [
      "components/admin/AdminSidebar.tsx",
      "components/admin/AdminShell.tsx",
      "components/admin/AdminHeader.tsx",
      "components/Hero.tsx",
      "components/Contact.tsx",
      "components/articles/ArticleHeadwayCta.tsx",
      "app/page.tsx",
      "app/articles/[slug]/page.tsx",
    ]) {
      const source = read(rel);
      assert.equal(source.includes("buttons-commit"), false, rel);
      assert.equal(source.includes("buttons-publication"), false, rel);
    }
    assert.match(read("app/page.tsx"), /getPublishedButtons/);
    assert.match(read("components/site/HomePresentation.tsx"), /publishedButtonsOnSurface/);
    assert.equal(control.includes("revalidate"), false);
    assert.equal(page.includes("revalidate"), false);
  });

  it("Q through T. the dialog is keyboard-operable, restores focus, and exposes loading and errors", () => {
    assert.match(control, /event\.key !== "Escape"/);
    assert.match(control, /event\.key !== "Tab"/);
    assert.match(control, /openerRef\.current\?\.focus\(\)/);
    assert.match(control, /cancelRef\.current\?\.focus\(\)/);
    assert.match(control, /closeRef\.current\?\.focus\(\)/);
    assert.match(control, /aria-modal="true"/);
    assert.match(control, /aria-busy=/);
    assert.match(control, /role="alert"/);
    assert.match(control, /focus-visible:outline-gold/);
    assert.match(control, /type="button"/);
    const publishing = body({
      kind: "review",
      review,
      acknowledgedEmpty: false,
      publishing: true,
    });
    assert.match(publishing, /Committing…/);
    assert.match(buttonTag(publishing, "buttons-commit-confirm"), /disabled=""/);
    assert.match(buttonTag(publishing, "buttons-commit-cancel"), /disabled=""/);
    const error = body({ kind: "error", message: "The saved draft cannot be published. Nothing was written." });
    assert.match(error, /data-testid="buttons-commit-error"/);
    assert.match(error, /role="alert"/);
  });
});
