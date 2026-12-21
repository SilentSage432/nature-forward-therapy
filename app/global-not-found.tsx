import type { Metadata } from "next";
import { SkipToContent } from "@/components/site/SkipToContent";
import { getPublishedPresentationConfig } from "@/lib/site-design/published";
import { PUBLIC_MAIN_CONTENT_ID } from "@/lib/site-design/public-keyboard";
import { ROOT_CHROME_FONT_VARIABLE_CLASSNAME } from "@/lib/site-design/site-font-chrome";
import "./globals.css";

export const metadata: Metadata = {
  title: "Page not found",
  description: "That address is not a page on this site.",
};

const recoveryLinks = [
  { href: "/", label: "Home" },
  { href: "/#about", label: "About" },
  { href: "/#specialties", label: "Specialties" },
  { href: "/articles", label: "Essays" },
  { href: "/bookshelf", label: "Bookshelf" },
  { href: "/#contact", label: "Contact" },
] as const;

export default async function GlobalNotFound() {
  const presentation = await getPublishedPresentationConfig();

  return (
    <html
      lang="en"
      className={`${ROOT_CHROME_FONT_VARIABLE_CLASSNAME} scroll-smooth antialiased`}
    >
      <body className="min-h-screen font-body">
        <div
          data-site-theme={presentation.themePresetId}
          data-site-font={presentation.typography.fontFamilyId}
          data-site-heading={presentation.typography.headingScaleId}
          data-site-body={presentation.typography.bodyScaleId}
        >
          <SkipToContent />
          <main
            id={PUBLIC_MAIN_CONTENT_ID}
            tabIndex={-1}
            className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-16"
          >
            <p className="text-xs font-semibold tracking-[0.2em] text-gold uppercase">
              Flock of Fox
            </p>
            <h1 className="site-fg-heading mt-4 font-heading text-3xl font-bold">
              Page not found
            </h1>
            <p className="site-fg-supporting mt-4 leading-relaxed">
              That address is not a page on this site.
            </p>
            <nav className="mt-8" aria-label="Public pages">
              <ul className="flex flex-col gap-3">
                {recoveryLinks.map((link) => (
                  <li key={link.href}>
                    <a
                      href={link.href}
                      className="site-fg-supporting font-medium underline decoration-[color-mix(in_srgb,var(--site-accent)_45%,transparent)] underline-offset-4 hover:text-[var(--site-accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--site-accent)]"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </main>
        </div>
      </body>
    </html>
  );
}
