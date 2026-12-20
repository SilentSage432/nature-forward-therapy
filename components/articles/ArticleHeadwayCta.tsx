import { PublicBookingLinks } from "@/components/public/PublicBookingLinks";
import type { PublishedButton } from "@/lib/public-booking-buttons";

type ArticleHeadwayCtaProps = {
  buttons: readonly PublishedButton[];
};

/** Article consultation buttons from one published snapshot. Renders nothing when that list is empty. */
export function ArticleHeadwayCta({ buttons }: ArticleHeadwayCtaProps) {
  return <PublicBookingLinks buttons={buttons} layout="article" />;
}
