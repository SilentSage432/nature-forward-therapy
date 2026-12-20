"use client";

import { useState } from "react";
import { refreshPublishedButtonsCacheAction } from "@/lib/actions/published-button-recovery";
import { PUBLISHED_BUTTON_REFRESH_UNCERTAIN } from "@/lib/published-button-recovery";

/**
 * Asks the server to refresh the fixed public button caches.
 * The button sends no draft, tag, or route.
 */
export function RefreshPublicButtonCache({ className }: { className?: string }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function onClick() {
    setPending(true);
    setMessage(null);
    try {
      const result = await refreshPublishedButtonsCacheAction();
      setMessage(result.message);
    } catch {
      setMessage(PUBLISHED_BUTTON_REFRESH_UNCERTAIN);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        data-testid="refresh-public-button-cache"
        disabled={pending}
        title="Refreshes the public button cache. This does not publish."
        onClick={() => void onClick()}
        className={
          className ??
          "inline-flex min-h-[36px] items-center rounded-lg border border-sage-dark/40 px-3 py-1 text-sm font-semibold text-sage-light transition-colors hover:border-gold/40 hover:text-gold disabled:cursor-not-allowed disabled:opacity-50"
        }
      >
        {pending ? "Refreshing…" : "Refresh published buttons"}
      </button>
      {message ? (
        <p className="max-w-sm text-sm text-sage-light" role="status" data-testid="refresh-public-button-cache-result">
          {message}
        </p>
      ) : null}
    </div>
  );
}
