import { readExternalLinkUrl } from "@/lib/external-links";
import type { PublishedButton } from "@/lib/public-booking-buttons";

type PublicBookingLinksProps = {
  buttons: readonly PublishedButton[];
  layout: "hero" | "contact" | "article";
};

function className(layout: PublicBookingLinksProps["layout"], emphasis: PublishedButton["emphasis"]): string {
  if (layout === "hero") {
    return emphasis === "primary"
      ? "btn-gold site-accent-fg w-full rounded-lg px-8 py-4 text-center font-heading font-semibold sm:w-auto"
      : "btn-outline w-full rounded-lg px-8 py-4 text-center font-heading font-semibold sm:w-auto";
  }
  if (layout === "contact") {
    return emphasis === "primary"
      ? "btn-gold site-accent-fg rounded-lg px-6 py-4 text-center font-heading font-semibold"
      : "btn-outline rounded-lg px-6 py-4 text-center font-heading font-semibold";
  }
  return emphasis === "primary"
    ? "btn-gold inline-flex items-center justify-center rounded-lg px-5 py-3 font-heading text-sm font-semibold"
    : "btn-outline inline-flex items-center justify-center rounded-lg px-5 py-3 font-heading text-sm font-semibold";
}

/** Renders an already-decided button list. It does not choose generation or legacy URLs. */
export function PublicBookingLinks({ buttons, layout }: PublicBookingLinksProps) {
  const links = buttons.flatMap((button) => {
    const href = readExternalLinkUrl(button.href);
    if (!href) return [];
    return [
      <a
        key={button.id}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={className(layout, button.emphasis)}
      >
        {button.label}
      </a>,
    ];
  });
  if (links.length === 0) return null;
  if (layout === "article") {
    return <div className="mt-6 flex flex-col items-start gap-3">{links}</div>;
  }
  return links;
}
