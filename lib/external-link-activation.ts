/**
 * Future public rendering contract for an operator-managed external link.
 *
 * Not used by Hero, Contact, or ArticleHeadwayCta in H5.6-B. Those components
 * still render the profile columns with their existing labels.
 *
 * When a later tranche renders one of these links in a new tab:
 * - the visible words are the operator label, unchanged
 * - the anchor is a real link (keyboard accessible), not a scripted control
 * - target is _blank
 * - rel is noopener noreferrer
 * - screen readers hear "opens in a new tab" in addition to the label,
 *   not instead of it
 */

export const EXTERNAL_LINK_TARGET = "_blank" as const;
export const EXTERNAL_LINK_REL = "noopener noreferrer" as const;
export const EXTERNAL_LINK_NEW_TAB_TEXT = "opens in a new tab" as const;

export type ExternalLinkActivation = {
  visibleLabel: string;
  target: typeof EXTERNAL_LINK_TARGET;
  rel: typeof EXTERNAL_LINK_REL;
  screenReaderText: typeof EXTERNAL_LINK_NEW_TAB_TEXT;
  /** Native anchor. Keyboard activation follows the href. No script handler. */
  element: "a";
};

export function externalLinkActivation(visibleLabel: string): ExternalLinkActivation {
  return {
    visibleLabel,
    target: EXTERNAL_LINK_TARGET,
    rel: EXTERNAL_LINK_REL,
    screenReaderText: EXTERNAL_LINK_NEW_TAB_TEXT,
    element: "a",
  };
}
