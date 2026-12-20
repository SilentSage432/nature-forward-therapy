import { HomePresentation } from "@/components/site/HomePresentation";
import { PublicFontScope } from "@/components/site/PublicFontScope";
import { getActiveAnnouncement } from "@/lib/articles";
import { getSiteContent } from "@/lib/content";
import { getPublishedButtons } from "@/lib/public-booking-read";
import { getPublishedPresentationConfig } from "@/lib/site-design/published";

export const revalidate = 60;

export default async function HomePage() {
  const [content, banner, presentation, publishedButtons] = await Promise.all([
    getSiteContent(),
    getActiveAnnouncement(),
    getPublishedPresentationConfig(),
    getPublishedButtons(),
  ]);

  return (
    <PublicFontScope>
      <HomePresentation
        content={content}
        banner={banner}
        presentation={presentation}
        publishedButtons={publishedButtons}
      />
    </PublicFontScope>
  );
}
