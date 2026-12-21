/**
 * Homepage sections are the content authority for these legacy paths.
 * A permanent redirect keeps them from being indexed as separate pages.
 * The incoming fragment is not available to the server, so the destination
 * fragment replaces it. The query string is kept.
 */
const HOMEPAGE_SECTION_IDS = {
  "/about": "about",
  "/specialties": "specialties",
  "/contact": "contact",
} as const;

export type HomepageSectionPath = keyof typeof HOMEPAGE_SECTION_IDS;

export function homepageSectionLocation(
  pathname: string,
  search = "",
): string | null {
  const path =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  const id = HOMEPAGE_SECTION_IDS[path as HomepageSectionPath];
  if (!id) return null;
  const query = search
    ? search.startsWith("?")
      ? search
      : `?${search}`
    : "";
  return `/${query}#${id}`;
}

export function redirectHomepageSection(request: Request): Response {
  const url = new URL(request.url);
  const location = homepageSectionLocation(url.pathname, url.search);
  if (!location) {
    return new Response("Not found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(null, {
    status: 308,
    headers: {
      Location: new URL(location, url.origin).href,
    },
  });
}
