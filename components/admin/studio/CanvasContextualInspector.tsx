"use client";

import { useId, type KeyboardEvent } from "react";
import { CanvasInspectorField } from "@/components/admin/studio/CanvasInspectorField";
import { CanvasPlacementEditor } from "@/components/admin/studio/CanvasPlacementEditor";
import { DesignControlPanel } from "@/components/admin/studio/DesignControlPanel";
import { CUSTOM_BUTTONS_V2_FIELDS } from "@/lib/homepage-studio/custom-buttons";
import {
  INSPECTOR_TAB_IDS,
  INSPECTOR_TAB_LABELS,
  SECTION_FIXED_FACTS,
  SECTION_NAVIGATOR_ENTRIES,
  inspectorFieldsFor,
  type InspectorTabId,
} from "@/lib/homepage-studio/inspector-fields";
import type { HomepageStudioDocumentVersioned } from "@/lib/homepage-studio/document-version";
import type { PlacementEdit } from "@/lib/homepage-studio/placement-edits";
import type { HomepageStudioSectionId } from "@/lib/homepage-studio/sections";

type CanvasContextualInspectorProps = {
  sectionId: HomepageStudioSectionId | null;
  tab: InspectorTabId;
  document: HomepageStudioDocumentVersioned | null;
  issues: readonly string[];
  /** When true, fields are read-only (storage blocked / saving). */
  disabled: boolean;
  onTabChange: (tab: InspectorTabId) => void;
  onChange: (path: string, value: unknown) => void;
  onPlacementEdit: (edit: PlacementEdit) => void;
  onOpenButtons: () => void;
};

/**
 * Contextual inspector. Shows ONLY fields HomepageStudioDocument V1 can
 * persist, grouped Content / Appearance / Settings, for the selected section.
 */
export function CanvasContextualInspector({
  sectionId,
  tab,
  document,
  issues,
  disabled,
  onTabChange,
  onChange,
  onPlacementEdit,
  onOpenButtons,
}: CanvasContextualInspectorProps) {
  const baseId = useId();
  const entry = SECTION_NAVIGATOR_ENTRIES.find((item) => item.id === sectionId);

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const index = INSPECTOR_TAB_IDS.indexOf(tab);
    const isStep = event.key === "ArrowRight" || event.key === "ArrowLeft";
    if (isStep || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 1 : -1;
      const next = isStep
        ? INSPECTOR_TAB_IDS[
            (index + delta + INSPECTOR_TAB_IDS.length) %
              INSPECTOR_TAB_IDS.length
          ]
        : INSPECTOR_TAB_IDS[
            event.key === "Home" ? 0 : INSPECTOR_TAB_IDS.length - 1
          ];
      onTabChange(next);
      window.requestAnimationFrame(() => {
        window.document.getElementById(`${baseId}-tab-${next}`)?.focus();
      });
    }
  }

  if (!sectionId || !entry || !document) {
    return (
      <section
        aria-label="Section inspector"
        data-testid="inspector"
        className="relative h-full min-h-0 overflow-y-auto bg-forest-soft/40 p-4"
      >
        <h2 className="font-heading text-lg font-semibold text-white">Inspector</h2>
        <p data-testid="inspector-empty" className="mt-2 text-sm text-sage-light">
          Select a section in the preview or the section list to edit it.
        </p>
      </section>
    );
  }

  const fields = inspectorFieldsFor(sectionId, tab, document.schemaVersion);
  const showButtons =
    document.schemaVersion === 2 &&
    tab === "content" &&
    (sectionId === "hero" || sectionId === "contact");
  const leadIds = new Set(sectionId === "hero" ? ["hero.name", "hero.credentials"] : []);
  const leadFields = showButtons ? fields.filter((field) => leadIds.has(field.id)) : fields;
  const trailingFields = showButtons ? fields.filter((field) => !leadIds.has(field.id)) : [];

  return (
    <section
      aria-label="Section inspector"
      data-testid="inspector"
      data-inspector-section={sectionId}
      className="flex h-full min-h-0 flex-col bg-forest-soft/40"
    >
      <div className="shrink-0 border-b border-sage-dark/30 px-4 py-2.5">
        <p className="text-xs font-semibold tracking-wide text-gold uppercase">
          Editing
        </p>
        <h2
          data-testid="inspector-title"
          className="font-heading text-lg font-semibold text-white"
        >
          {entry.label}
        </h2>
      </div>

      <div
        role="tablist"
        aria-label="Inspector sections"
        className="flex shrink-0 gap-1 border-b border-sage-dark/30 px-3 pt-1"
      >
        {INSPECTOR_TAB_IDS.map((id) => {
          const active = tab === id;
          return (
            <button
              key={id}
              id={`${baseId}-tab-${id}`}
              type="button"
              role="tab"
              data-testid={`inspector-tab-${id}`}
              aria-selected={active}
              aria-controls={`${baseId}-panel`}
              tabIndex={active ? 0 : -1}
              onClick={() => onTabChange(id)}
              onKeyDown={onTabKeyDown}
              className={`min-h-[40px] rounded-t-lg border-b-2 px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                active
                  ? "border-gold text-gold"
                  : "border-transparent text-sage-light hover:text-gold"
              }`}
            >
              {INSPECTOR_TAB_LABELS[id]}
            </button>
          );
        })}
      </div>

      <div
        // Keyed so each section/tab opens scrolled to its top.
        key={`${sectionId}-${tab}`}
        id={`${baseId}-panel`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${tab}`}
        data-testid={`inspector-panel-${tab}`}
        tabIndex={0}
        className="relative min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 pb-6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gold"
      >
        {leadFields.map((field) => (
          <CanvasInspectorField
            key={field.id}
            field={field}
            document={document}
            issues={issues}
            disabled={disabled}
            onChange={onChange}
          />
        ))}

        {showButtons ? (
          <CanvasPlacementEditor
            document={document}
            surface={sectionId === "contact" ? "contact" : "hero"}
            issues={issues}
            disabled={disabled}
            onEdit={onPlacementEdit}
            onOpenButtons={onOpenButtons}
          />
        ) : null}

        {trailingFields.map((field) => (
          <CanvasInspectorField
            key={field.id}
            field={field}
            document={document}
            issues={issues}
            disabled={disabled}
            onChange={onChange}
          />
        ))}

        {tab === "appearance" ? (
          <div data-testid="inspector-site-wide-design" className="space-y-2">
            <h3 className="text-sm font-semibold text-white">
              Site-wide palette and typography
            </h3>
            <p className="text-xs text-sage-light">
              These apply to the whole homepage, not just {entry.label}.
            </p>
            <DesignControlPanel
              design={document.design}
              disabled={disabled}
              onThemeChange={(id) => onChange("design.theme.presetId", id)}
              onFontFamilyChange={(id) => onChange("design.typography.fontFamilyId", id)}
              onHeadingScaleChange={(id) =>
                onChange("design.typography.headingScaleId", id)
              }
              onBodyScaleChange={(id) => onChange("design.typography.bodyScaleId", id)}
            />
          </div>
        ) : null}

        {document.schemaVersion === 2 &&
        tab === "settings" &&
        (sectionId === "hero" || sectionId === "contact") ? (
          <p
            data-testid="v2-button-editing-later"
            className="rounded-xl border border-sage-dark/30 bg-forest/60 p-3 text-xs text-sage-light"
          >
            {CUSTOM_BUTTONS_V2_FIELDS}
          </p>
        ) : null}

        {tab === "settings" ? (
          <div
            data-testid="inspector-fixed-facts"
            className="rounded-xl border border-sage-dark/30 bg-forest/60 p-3 text-xs text-sage-light"
          >
            <p className="font-semibold text-white">Not edited here</p>
            <p className="mt-1">Section anchor: #{sectionId}</p>
            <p className="mt-1">{SECTION_FIXED_FACTS[sectionId]}</p>
          </div>
        ) : null}

        {fields.length === 0 && tab !== "appearance" && tab !== "settings" ? (
          <p className="text-sm text-sage-light">
            No editable fields for this section in this tab.
          </p>
        ) : null}
      </div>
    </section>
  );
}
