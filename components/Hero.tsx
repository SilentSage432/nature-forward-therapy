import Image from "next/image";
import type { CSSProperties } from "react";
import { AtmosphereGlow } from "@/components/AtmosphereGlow";
import { BotanicalLine } from "@/components/BotanicalLine";
import { isDefaultHeroBackground } from "@/lib/hero-background";
import { configuredHeadwayUrl } from "@/lib/headway-url";
import type { SiteContent } from "@/lib/types";

type HeroProps = {
  profile: SiteContent["profile"];
};

export function Hero({ profile }: HeroProps) {
  const displayName = `${profile.name}, ${profile.credentials}`;
  const headwayUrl = configuredHeadwayUrl(profile.headwayUrl);
  const useOptimizedDefault = isDefaultHeroBackground(profile.heroBackgroundUrl);
  const heroStyle = useOptimizedDefault
    ? undefined
    : ({
        "--hero-image": `url('${profile.heroBackgroundUrl}')`,
      } as CSSProperties);

  return (
    <section
      id="hero"
      className={`hero-bg relative flex min-h-[100svh] flex-col items-center justify-center overflow-hidden px-5 pt-28 pb-14 sm:px-6 sm:pt-24 sm:pb-16 md:pt-28 ${
        useOptimizedDefault ? "hero-bg--optimized" : "hero-bg--custom"
      }`}
      style={heroStyle}
    >
      <AtmosphereGlow variant="warm" />
      <div className="relative z-10 mx-auto flex w-full max-w-4xl flex-col items-center text-center">
        <div className="animate-fade-in delay-1">
          <div className="organic-portrait headshot-ring relative mx-auto mb-6 h-36 w-36 overflow-hidden sm:mb-8 sm:h-40 sm:w-40 md:h-48 md:w-48">
            <Image
              src={profile.headshotPath}
              alt={displayName}
              width={192}
              height={192}
              priority
              quality={80}
              sizes="(max-width: 640px) 144px, (max-width: 768px) 160px, 192px"
              className="h-full w-full object-cover"
            />
          </div>
        </div>
        <h1 className="site-fg-heading animate-slide-up delay-2 mb-3 font-heading leading-tight font-bold sm:mb-3">
          {displayName}
        </h1>
        <p className="site-fg-supporting animate-slide-up delay-3 mb-3 max-w-xl text-base leading-relaxed sm:mb-2 sm:text-lg md:text-xl">
          Clinical Social Work &amp; Therapy | {profile.location}
        </p>
        <BotanicalLine className="animate-fade-in delay-3 mx-auto my-3 w-24 sm:my-4 sm:w-32" />
        <p className="site-fg-soft editorial-serif animate-slide-up delay-4 mx-auto mb-8 max-w-2xl leading-snug opacity-95 sm:mb-10">
          {profile.tagline}
        </p>
        <div className="animate-slide-up delay-4 flex w-full max-w-md flex-col items-stretch justify-center gap-3 sm:max-w-none sm:flex-row sm:items-center sm:gap-4">
          {headwayUrl ? (
            <a
              href={headwayUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-gold site-accent-fg w-full rounded-lg px-8 py-4 text-center font-heading font-semibold sm:w-auto"
            >
              Book via Headway
            </a>
          ) : null}
          <a
            href={profile.psychologyTodayUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-outline w-full rounded-lg px-8 py-4 text-center font-heading font-semibold sm:w-auto"
          >
            View Psychology Today Profile
          </a>
        </div>
      </div>
    </section>
  );
}
