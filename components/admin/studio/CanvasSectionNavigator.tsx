"use client";

import { useId } from "react";
import {
  Leaf,
  LayoutTemplate,
  Link2,
  Mail,
  PanelLeftClose,
  PanelLeftOpen,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import {
  SECTION_NAVIGATOR_ENTRIES,
} from "@/lib/homepage-studio/inspector-fields";
import type { HomepageStudioSectionId } from "@/lib/homepage-studio/sections";

type CanvasSectionNavigatorProps = {
  /** Single authoritative selection — owned by the workspace reducer. */
  selection: HomepageStudioSectionId | null;
  onSelect: (sectionId: HomepageStudioSectionId) => void;
  /** Compact rail (icon + short label) vs expanded (adds descriptions). */
  expanded: boolean;
  onToggleExpanded: () => void;
  /** Buttons is a tool, not a homepage section. */
  buttonsOpen: boolean;
  onOpenButtons: () => void;
};

const SECTION_ICONS: Record<HomepageStudioSectionId, LucideIcon> = {
  hero: LayoutTemplate,
  about: UserRound,
  specialties: Leaf,
  contact: Mail,
};

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";

/**
 * Section navigator (H5.1: compact rail).
 *
 * Lists only the four sections the document supports; it does not reorder,
 * hide, or restyle sections (not persistable in V1). Every control is a real
 * button, so selection never depends on pointer interaction. Labels stay
 * visible in the compact rail; expanding adds the descriptions.
 */
export function CanvasSectionNavigator({
  selection,
  onSelect,
  expanded,
  onToggleExpanded,
  buttonsOpen,
  onOpenButtons,
}: CanvasSectionNavigatorProps) {
  const listId = useId();
  return (
    <nav
      aria-label="Homepage sections"
      data-testid="section-navigator"
      data-expanded={expanded ? "true" : "false"}
      className="flex min-w-0 flex-row items-stretch gap-1 overflow-x-auto lg:flex-col lg:overflow-x-visible"
    >
      <ul
        id={listId}
        className="flex min-w-0 flex-1 flex-row gap-1 lg:flex-none lg:flex-col"
      >
        {SECTION_NAVIGATOR_ENTRIES.map((entry) => {
          const active = selection === entry.id;
          const Icon = SECTION_ICONS[entry.id];
          return (
            <li key={entry.id} className="min-w-0 flex-1 lg:flex-none">
              <button
                type="button"
                data-testid={`section-nav-${entry.id}`}
                aria-current={active ? "true" : undefined}
                // Expanded: the visible label + description already name the button.
                // (A different aria-label would fail "label in name".)
                aria-label={expanded ? undefined : `${entry.label}: ${entry.description}`}
                title={`${entry.label} — ${entry.description}`}
                onClick={() => onSelect(entry.id)}
                className={`flex min-h-[48px] w-full items-center rounded-lg border text-left transition-colors ${FOCUS_RING} ${
                  expanded
                    ? "flex-row gap-3 px-3 py-2"
                    : "flex-col justify-center gap-0.5 px-1 py-1.5 text-center"
                } ${
                  active
                    ? "border-gold/50 bg-gold/10 text-gold"
                    : "border-transparent text-sage-light hover:border-gold/30 hover:text-gold"
                }`}
              >
                <Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
                <span className="min-w-0">
                  <span
                    className={`block font-semibold ${
                      expanded ? "text-sm" : "text-[10px] leading-3"
                    }`}
                  >
                    {entry.label}
                  </span>
                  {expanded ? (
                    <span className="block text-xs text-sage-light">
                      {entry.description}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        data-testid="section-nav-toggle"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-label={expanded ? "Collapse section list" : "Expand section list"}
        title={expanded ? "Collapse section list" : "Show section descriptions"}
        onClick={onToggleExpanded}
        className={`flex min-h-[40px] items-center justify-center rounded-lg border border-sage-dark/40 px-2 text-sage-light transition-colors hover:border-gold/30 hover:text-gold lg:mt-1 ${FOCUS_RING}`}
      >
        {expanded ? (
          <PanelLeftClose aria-hidden="true" className="h-4 w-4" />
        ) : (
          <PanelLeftOpen aria-hidden="true" className="h-4 w-4" />
        )}
      </button>
      <div
        aria-hidden="true"
        className="mx-1 w-px shrink-0 self-stretch bg-sage-dark/50 lg:mx-0 lg:my-1 lg:h-px lg:w-full"
      />
      <button
        type="button"
        data-testid="canvas-tool-buttons"
        aria-pressed={buttonsOpen}
        title="Buttons"
        onClick={onOpenButtons}
        className={`flex min-h-[48px] shrink-0 items-center rounded-lg border text-left transition-colors ${FOCUS_RING} ${
          expanded
            ? "w-full flex-row gap-3 px-3 py-2"
            : "flex-col justify-center gap-0.5 px-1 py-1.5 text-center"
        } ${
          buttonsOpen
            ? "border-gold/50 bg-gold/10 text-gold"
            : "border-transparent text-sage-light hover:border-gold/30 hover:text-gold"
        }`}
      >
        <Link2 aria-hidden="true" className="h-5 w-5 shrink-0" />
        <span
          className={`block font-semibold ${expanded ? "text-sm" : "text-[10px] leading-3"}`}
        >
          Buttons
        </span>
      </button>
    </nav>
  );
}
