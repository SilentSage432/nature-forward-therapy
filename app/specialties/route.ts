import { redirectHomepageSection } from "@/lib/public-recovery";

export function GET(request: Request) {
  return redirectHomepageSection(request);
}

export function HEAD(request: Request) {
  return redirectHomepageSection(request);
}
