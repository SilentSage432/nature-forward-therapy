import Image from "next/image";
import type { CSSProperties } from "react";
import { About } from "@/components/About";
import { AtmosphereGlow } from "@/components/AtmosphereGlow";
import { BotanicalLine } from "@/components/BotanicalLine";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { Specialties } from "@/components/Specialties";
import { SiteTheme } from "@/components/site/SiteTheme";
import { isDefaultHeroBackground } from "@/lib/hero-background";
import { toTelHref } from "@/lib/profile-contact";
import {
  homepageStudioPreviewArticlePlacements,
  homepageStudioPreviewLinks,
  type HomepageStudioPreviewLink,
} from "@/lib/homepage-studio/preview-links";
import { siteContentFromHomepageStudioDocument } from "@/lib/homepage-studio/document-to-site-content";
import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";
import { PUBLIC_MAIN_CONTENT_ID } from "@/lib/site-design/public-keyboard";
import { presentationFromDesign } from "@/lib/site-design/presentation";
import type { SiteContent } from "@/lib/types";

/**
 * Private homepage preview for a version 2 document.
 * Hero and Contact buttons come from the document links. The public Hero and
 * Contact components are not used, so their profile-column buttons cannot
 * appear beside these placements.
 */

const HERO_PRIMARY =
  "btn-gold site-accent-fg w-full rounded-lg px-8 py-4 text-center font-heading font-semibold sm:w-auto";
const HERO_SECONDARY =
  "btn-outline w-full rounded-lg px-8 py-4 text-center font-heading font-semibold sm:w-auto";
const CONTACT_PRIMARY =
  "btn-gold site-accent-fg rounded-lg px-6 py-4 text-center font-heading font-semibold";
const CONTACT_SECONDARY =
  "btn-outline rounded-lg px-6 py-4 text-center font-heading font-semibold";

function PreviewLinks({
  links,
  className,
  primaryClassName,
  secondaryClassName,
}: {
  links: HomepageStudioPreviewLink[];
  className: string;
  primaryClassName: string;
  secondaryClassName: string;
}) {
  if (links.length === 0) return null;
  return (
    <div className={className} data-homepage-studio-preview-links="">
      {links.map((link) => (
        <a
          key={link.placementId}
          href={link.href}
          target={link.target}
          rel={link.rel}
          className={link.emphasis === "primary" ? primaryClassName : secondaryClassName}
          data-homepage-studio-preview-link=""
          data-placement-id={link.placementId}
          data-surface={link.surface}
          data-emphasis={link.emphasis}
        >
          {link.label}
          <span className="sr-only"> {link.screenReaderText}</span>
        </a>
      ))}
    </div>
  );
}

function PreviewHero({
  profile,
  links,
}: {
  profile: SiteContent["profile"];
  links: HomepageStudioPreviewLink[];
}) {
  const displayName = `${profile.name}, ${profile.credentials}`;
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
      <div className="hero-copy relative z-10 mx-auto flex w-full max-w-4xl flex-col items-center text-center">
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
          {profile.name},{" "}
          <span
            className="hero-credential"
            style={
              {
                "--credential-ch": Math.max(profile.credentials.length, 1),
              } as CSSProperties
            }
          >
            {profile.credentials}
          </span>
        </h1>
        <p className="site-fg-supporting animate-slide-up delay-3 mb-3 max-w-xl text-base leading-relaxed sm:mb-2 sm:text-lg md:text-xl">
          Clinical Social Work &amp; Therapy | {profile.location}
        </p>
        <BotanicalLine className="animate-fade-in delay-3 mx-auto my-3 w-24 sm:my-4 sm:w-32" />
        <p className="site-fg-soft editorial-serif animate-slide-up delay-4 mx-auto mb-8 max-w-2xl leading-snug opacity-95 sm:mb-10">
          {profile.tagline}
        </p>
        <PreviewLinks
          links={links}
          className="animate-slide-up delay-4 flex w-full max-w-md flex-col items-stretch justify-center gap-3 sm:max-w-none sm:flex-row sm:items-center sm:gap-4"
          primaryClassName={HERO_PRIMARY}
          secondaryClassName={HERO_SECONDARY}
        />
      </div>
    </section>
  );
}

function PreviewContact({
  profile,
  processSteps,
  links,
}: {
  profile: SiteContent["profile"];
  processSteps: SiteContent["practice"]["processSteps"];
  links: HomepageStudioPreviewLink[];
}) {
  const location = profile.location?.trim() || null;
  const phone = profile.phone?.trim() || null;
  const fax = profile.fax?.trim() || null;
  const publicEmail = profile.publicEmail?.trim() || null;
  const hasContactInfo = Boolean(location || phone || fax || publicEmail);

  return (
    <section
      id="contact"
      className="relative scroll-mt-24 overflow-hidden px-6 py-20 md:py-28"
    >
      <AtmosphereGlow variant="warm" />
      <div className="relative z-10 mx-auto max-w-5xl">
        <h2 className="site-fg-heading mb-3 text-center font-heading font-bold">
          Take the Next Step
        </h2>
        <p className="site-fg-supporting editorial-serif mb-6 text-center">
          Begin gently, with clarity and care.
        </p>
        <BotanicalLine className="mx-auto mb-14 w-24" />
        <div className="grid items-start gap-12 md:grid-cols-2 md:gap-16">
          <div>
            <h3 className="site-accent mb-6 font-heading text-xl font-semibold">
              The Path
            </h3>
            <ol className="space-y-5">
              {processSteps.map((step, index) => (
                <li
                  key={step.title}
                  className="card-hover frosted-leaf-card site-border-organic site-surface-elevated-strong flex gap-4 border p-4 hover:shadow-[0_0_25px_var(--site-card-glow)]"
                >
                  <span className="site-accent site-accent-muted-fill site-border-secondary flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border font-heading font-bold">
                    {index + 1}
                  </span>
                  <div>
                    <strong className="site-fg-warm">{step.title}</strong>
                    <p className="site-fg-supporting editorial-serif mt-1 text-base opacity-90">
                      {step.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <div className="site-border-organic-soft organic-frame mb-8 overflow-hidden border shadow-2xl">
              <Image
                src={profile.contactImageUrl}
                alt="Sagebrush and calm landscape"
                width={800}
                height={320}
                quality={80}
                sizes="(max-width: 768px) 100vw, 480px"
                className="h-56 w-full object-cover"
              />
            </div>
            {hasContactInfo ? (
              <div className="mb-8 space-y-3">
                <h3 className="site-accent font-heading text-xl font-semibold">
                  Contact Information
                </h3>
                <dl className="site-fg-supporting space-y-2 text-sm sm:text-base">
                  {location ? (
                    <div>
                      <dt className="sr-only">Location</dt>
                      <dd className="site-fg-soft opacity-95">{location}</dd>
                    </div>
                  ) : null}
                  {phone ? (
                    <div className="flex flex-wrap gap-x-2 gap-y-1">
                      <dt className="site-fg-warm font-semibold">Phone</dt>
                      <dd>
                        <a
                          href={toTelHref(phone)}
                          className="site-accent transition-colors hover:text-[var(--site-accent-soft)]"
                        >
                          {phone}
                        </a>
                      </dd>
                    </div>
                  ) : null}
                  {fax ? (
                    <div className="flex flex-wrap gap-x-2 gap-y-1">
                      <dt className="site-fg-warm font-semibold">Fax</dt>
                      <dd className="site-fg-soft opacity-95">{fax}</dd>
                    </div>
                  ) : null}
                  {publicEmail ? (
                    <div className="flex flex-wrap gap-x-2 gap-y-1">
                      <dt className="site-fg-warm font-semibold">Email</dt>
                      <dd>
                        <a
                          href={`mailto:${publicEmail}`}
                          className="site-accent break-all transition-colors hover:text-[var(--site-accent-soft)]"
                        >
                          {publicEmail}
                        </a>
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>
            ) : null}
            <h3 className="site-accent mb-4 font-heading text-xl font-semibold">
              View Detailed Profiles
            </h3>
            <PreviewLinks
              links={links}
              className="flex flex-col gap-4"
              primaryClassName={CONTACT_PRIMARY}
              secondaryClassName={CONTACT_SECONDARY}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

export function HomepageStudioPreviewV2Document({
  document,
}: {
  document: HomepageStudioDocumentV2;
}) {
  const content = siteContentFromHomepageStudioDocument({
    schemaVersion: 1,
    content: document.content,
    design: document.design,
  });
  const presentation = presentationFromDesign(document.design, "canonical-default", null);
  const themePreset = presentation.themePresetId ?? "forest-gold";
  const typography = presentation.typography ?? {
    fontFamilyId: "classic" as const,
    headingScaleId: "comfortable" as const,
    bodyScaleId: "comfortable" as const,
  };
  const articlePlacements = homepageStudioPreviewArticlePlacements(document);

  return (
    <>
      {articlePlacements.length > 0 ? (
        <p
          data-homepage-studio-preview-article-limitation=""
          className="bg-forest px-4 py-2 text-center text-xs text-sage-light"
        >
          Article buttons stay in this preview document and are not shown on the homepage.
        </p>
      ) : null}
      <SiteTheme
        preset={themePreset}
        fontFamilyId={typography.fontFamilyId}
        headingScaleId={typography.headingScaleId}
        bodyScaleId={typography.bodyScaleId}
      >
        <Navbar banner={null} />
        <main id={PUBLIC_MAIN_CONTENT_ID} tabIndex={-1}>
          <PreviewHero
            profile={content.profile}
            links={homepageStudioPreviewLinks(document, "hero")}
          />
          <About profile={content.profile} />
          <Specialties
            profile={content.profile}
            specialties={content.specialties}
            focusTags={content.focusTags}
            practice={content.practice}
          />
          <PreviewContact
            profile={content.profile}
            processSteps={content.practice.processSteps}
            links={homepageStudioPreviewLinks(document, "contact")}
          />
        </main>
        <Footer profile={content.profile} />
      </SiteTheme>
    </>
  );
}
