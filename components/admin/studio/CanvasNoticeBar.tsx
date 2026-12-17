"use client";

import { useId, useState, type ReactNode } from "react";

export type CanvasNoticeTone = "info" | "warn" | "danger" | "success";

const TONE_CLASSES: Record<CanvasNoticeTone, string> = {
  info: "border-sky-400/40 bg-sky-400/10 text-sky-100",
  warn: "border-amber-400/40 bg-amber-400/10 text-amber-100",
  danger: "border-red-400/40 bg-red-400/10 text-red-100",
  success: "border-emerald-400/40 bg-emerald-400/10 text-emerald-100",
};

type CanvasNoticeBarProps = {
  tone: CanvasNoticeTone;
  testId: string;
  /** `alert` for problems the user must notice; `status` for context. */
  role: "alert" | "status" | "alertdialog";
  ariaLabel?: string;
  /** One short line — the whole message at a glance. */
  summary: ReactNode;
  /** Longer explanation, revealed on demand (progressive disclosure). */
  details?: ReactNode;
  defaultOpen?: boolean;
  /** Inline actions (buttons). */
  actions?: ReactNode;
};

/**
 * Compact one-line notice for the canvas editor (H5.1). The summary always
 * states the important fact; the full explanation sits behind a disclosure so
 * stacked notices do not push the canvas down.
 */
export function CanvasNoticeBar({
  tone,
  testId,
  role,
  ariaLabel,
  summary,
  details,
  defaultOpen = false,
  actions,
}: CanvasNoticeBarProps) {
  const [open, setOpen] = useState(defaultOpen);
  const detailsId = useId();

  return (
    <div
      role={role}
      aria-label={ariaLabel}
      data-testid={testId}
      className={`border-b px-3 py-1.5 text-xs ${TONE_CLASSES[tone]}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 basis-64 leading-5">{summary}</p>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        {details ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen((value) => !value)}
            className="rounded-md border border-current/30 px-2 py-0.5 font-semibold underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            {open ? "Hide details" : "Details"}
          </button>
        ) : null}
      </div>
      {details ? (
        <div
          id={detailsId}
          hidden={!open}
          className="mt-1.5 space-y-1 border-t border-current/20 pt-1.5 leading-5"
        >
          {details}
        </div>
      ) : null}
    </div>
  );
}
