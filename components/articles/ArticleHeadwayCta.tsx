import { configuredHeadwayUrl } from "@/lib/headway-url";

type ArticleHeadwayCtaProps = {
  headwayUrl: string;
};

/** Article consultation button. Renders nothing when Headway is absent or invalid. */
export function ArticleHeadwayCta({ headwayUrl }: ArticleHeadwayCtaProps) {
  const href = configuredHeadwayUrl(headwayUrl);
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="btn-gold mt-6 inline-flex items-center justify-center rounded-lg px-5 py-3 font-heading text-sm font-semibold"
    >
      Book a Consultation on Headway
    </a>
  );
}
