"use client";

import { useId } from "react";
import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";
import { getAtDocumentPath } from "@/lib/homepage-studio/document-paths";
import {
  issuesForPath,
  type InspectorField,
} from "@/lib/homepage-studio/inspector-fields";
import {
  appendObjectListItem,
  appendStringListItem,
  removeListItem,
  toggleAllowlistValue,
  updateObjectListItem,
  updateStringListItem,
} from "@/lib/homepage-studio/inspector-list-ops";
import type { HomepageStudioDocumentVersioned } from "@/lib/homepage-studio/document-version";
import { SPECIALTY_ICON_OPTIONS } from "@/lib/specialty-icons";

const INPUT_CLASS =
  "w-full rounded-lg border border-sage-dark/40 bg-forest px-3 py-2 text-sm text-body-text outline-none focus:border-gold focus-visible:ring-2 focus-visible:ring-gold/70 disabled:opacity-60";

const SMALL_BUTTON_CLASS =
  "inline-flex min-h-[44px] items-center rounded-lg border border-sage-dark/40 px-3 py-2 text-sm font-semibold text-sage-light transition hover:border-gold/40 hover:text-gold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:opacity-50";

type CanvasInspectorFieldProps = {
  field: InspectorField;
  document: HomepageStudioDocumentVersioned;
  issues: readonly string[];
  disabled: boolean;
  /** Writes `value` at the field's canonical document path. */
  onChange: (path: string, value: unknown) => void;
};

function asText(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function CharCount({ value, max }: { value: string; max?: number }) {
  if (!max) return null;
  const over = value.length > max;
  return (
    <span
      className={`text-xs ${over ? "text-red-300" : "text-sage-light"}`}
      aria-hidden="true"
    >
      {value.length} / {max}
    </span>
  );
}

function FieldIssues({ id, issues }: { id: string; issues: readonly string[] }) {
  if (issues.length === 0) return null;
  return (
    <ul id={id} className="mt-1 space-y-0.5 text-xs text-red-300" role="alert">
      {issues.slice(0, 3).map((issue) => (
        <li key={issue}>{issue.replace(/^[^:]+:\s*/, "")}</li>
      ))}
    </ul>
  );
}

/**
 * One inspector field bound to a canonical document path. The `data-path`
 * attribute exposes the mapping to tests and human reviewers.
 */
export function CanvasInspectorField({
  field,
  document,
  issues,
  disabled,
  onChange,
}: CanvasInspectorFieldProps) {
  const baseId = useId();
  const issueId = `${baseId}-issues`;
  const fieldIssues = issuesForPath(issues, field.path);
  const value = getAtDocumentPath(document, field.path);
  const invalid = fieldIssues.length > 0;

  const wrapperProps = {
    "data-testid": `inspector-field-${field.id}`,
    "data-path": field.path,
  } as const;

  if (field.kind === "text" || field.kind === "url" || field.kind === "image-path") {
    const text = asText(value);
    return (
      <div {...wrapperProps} className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={baseId} className="text-sm font-semibold text-white">
            {field.label}
          </label>
          <CharCount value={text} max={field.maxLength} />
        </div>
        <input
          id={baseId}
          type="text"
          inputMode={field.kind === "url" ? "url" : undefined}
          value={text}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? issueId : undefined}
          onChange={(event) => onChange(field.path, event.target.value)}
          className={INPUT_CLASS}
        />
        {field.help ? <p className="text-xs text-sage-light">{field.help}</p> : null}
        <FieldIssues id={issueId} issues={fieldIssues} />
      </div>
    );
  }

  if (field.kind === "textarea") {
    const text = asText(value);
    return (
      <div {...wrapperProps} className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={baseId} className="text-sm font-semibold text-white">
            {field.label}
          </label>
          <CharCount value={text} max={field.maxLength} />
        </div>
        <textarea
          id={baseId}
          rows={5}
          value={text}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? issueId : undefined}
          onChange={(event) => onChange(field.path, event.target.value)}
          className={`${INPUT_CLASS} resize-y`}
        />
        <FieldIssues id={issueId} issues={fieldIssues} />
      </div>
    );
  }

  if (field.kind === "string-list") {
    const list = Array.isArray(value) ? (value as string[]) : [];
    return (
      <fieldset {...wrapperProps} className="space-y-2">
        <legend className="text-sm font-semibold text-white">{field.label}</legend>
        <ul className="space-y-2">
          {list.map((item, index) => (
            <li key={index} className="flex gap-2">
              <input
                type="text"
                aria-label={`${field.label} ${index + 1}`}
                value={item}
                disabled={disabled}
                onChange={(event) =>
                  onChange(field.path, updateStringListItem(list, index, event.target.value))
                }
                className={INPUT_CLASS}
              />
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${field.label} ${index + 1}`}
                onClick={() => onChange(field.path, removeListItem(list, index))}
                className={SMALL_BUTTON_CLASS}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          disabled={disabled || (field.maxItems != null && list.length >= field.maxItems)}
          onClick={() => onChange(field.path, appendStringListItem(list, field))}
          className={SMALL_BUTTON_CLASS}
        >
          Add item
        </button>
        <FieldIssues id={issueId} issues={fieldIssues} />
      </fieldset>
    );
  }

  if (field.kind === "object-list") {
    const list = Array.isArray(value)
      ? (value as Array<Record<string, string | number>>)
      : [];
    return (
      <fieldset {...wrapperProps} className="space-y-3">
        <legend className="text-sm font-semibold text-white">{field.label}</legend>
        <ul className="space-y-3">
          {list.map((item, index) => (
            <li
              key={index}
              className="space-y-2 rounded-xl border border-sage-dark/30 bg-forest-soft/30 p-3"
            >
              {(field.itemFields ?? []).map((itemField) => {
                const itemId = `${baseId}-${index}-${itemField.key}`;
                const text = asText(item[itemField.key]);
                if (itemField.kind === "icon") {
                  const known = SPECIALTY_ICON_OPTIONS.some(
                    (option) => option.emoji === text,
                  );
                  return (
                    <div key={itemField.key} className="space-y-1">
                      <label htmlFor={itemId} className="text-xs font-semibold text-sage-light">
                        {itemField.label}
                      </label>
                      <select
                        id={itemId}
                        value={text}
                        disabled={disabled}
                        onChange={(event) =>
                          onChange(
                            field.path,
                            updateObjectListItem(list, index, itemField.key, event.target.value),
                          )
                        }
                        className={INPUT_CLASS}
                      >
                        {!known ? <option value={text}>{text || "(none)"} (current)</option> : null}
                        {SPECIALTY_ICON_OPTIONS.map((option) => (
                          <option key={option.emoji} value={option.emoji}>
                            {option.emoji} {option.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                }
                return (
                  <div key={itemField.key} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <label htmlFor={itemId} className="text-xs font-semibold text-sage-light">
                        {itemField.label}
                      </label>
                      <CharCount value={text} max={itemField.maxLength} />
                    </div>
                    {itemField.kind === "textarea" ? (
                      <textarea
                        id={itemId}
                        rows={3}
                        value={text}
                        disabled={disabled}
                        onChange={(event) =>
                          onChange(
                            field.path,
                            updateObjectListItem(list, index, itemField.key, event.target.value),
                          )
                        }
                        className={`${INPUT_CLASS} resize-y`}
                      />
                    ) : (
                      <input
                        id={itemId}
                        type="text"
                        value={text}
                        disabled={disabled}
                        onChange={(event) =>
                          onChange(
                            field.path,
                            updateObjectListItem(list, index, itemField.key, event.target.value),
                          )
                        }
                        className={INPUT_CLASS}
                      />
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${field.label} item ${index + 1}`}
                onClick={() => onChange(field.path, removeListItem(list, index))}
                className={SMALL_BUTTON_CLASS}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          disabled={disabled || (field.maxItems != null && list.length >= field.maxItems)}
          onClick={() => onChange(field.path, appendObjectListItem(list, field))}
          className={SMALL_BUTTON_CLASS}
        >
          Add {field.label.toLowerCase().replace(/s$/, "")}
        </button>
        <FieldIssues id={issueId} issues={fieldIssues} />
      </fieldset>
    );
  }

  // allowlist
  const options = field.allowlist === "payment" ? PAYMENT_OPTIONS : INSURANCE_OPTIONS;
  const selected = Array.isArray(value) ? (value as string[]) : [];
  return (
    <fieldset {...wrapperProps} className="space-y-2">
      <legend className="text-sm font-semibold text-white">{field.label}</legend>
      {field.help ? <p className="text-xs text-sage-light">{field.help}</p> : null}
      <ul className="space-y-1">
        {options.map((option) => {
          const optionId = `${baseId}-${option}`;
          return (
            <li key={option} className="flex min-h-[44px] items-center gap-2">
              <input
                id={optionId}
                type="checkbox"
                checked={selected.includes(option)}
                disabled={disabled}
                onChange={(event) =>
                  onChange(
                    field.path,
                    toggleAllowlistValue(selected, option, event.target.checked, options),
                  )
                }
                className="h-4 w-4 accent-[var(--color-gold,#d4af37)]"
              />
              <label htmlFor={optionId} className="text-sm text-sage-light">
                {option}
              </label>
            </li>
          );
        })}
      </ul>
      <FieldIssues id={issueId} issues={fieldIssues} />
    </fieldset>
  );
}
