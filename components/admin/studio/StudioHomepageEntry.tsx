import Link from "next/link";
import { studioHomepageEntry } from "@/components/admin/studio/studio-navigation";
import { isStudioHomepageNavEnabled } from "@/components/admin/studio/studio-navigation-gate";

/**
 * Overview card for the private homepage canvas.
 * Hidden unless the private-preview flag is exactly enabled.
 * It links to the existing canvas. It does not create or save a draft.
 */
export function StudioHomepageEntry() {
  const entry = studioHomepageEntry(isStudioHomepageNavEnabled());
  if (!entry) return null;

  return (
    <Link
      href={entry.href}
      data-studio-homepage-entry=""
      className="block rounded-2xl border border-gold/40 bg-forest-soft/70 p-5 transition-colors hover:border-gold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
    >
      <p className="text-xs font-semibold tracking-wide text-gold uppercase">
        Website Studio
      </p>
      <h2 className="mt-1 font-heading text-xl font-semibold text-white">
        {entry.title}
      </h2>
      <p className="mt-2 text-sm text-sage-light">{entry.summary}</p>
      <p className="mt-1 text-sm text-sage-light">{entry.detail}</p>
    </Link>
  );
}
