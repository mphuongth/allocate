import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/seo'

// The landing page and the two legal pages are the whole public surface; the signed-in
// screens redirect to /auth/login, and the auth pages are disallowed in robots.ts, so
// listing any of them would just feed Search Console redirect warnings.
//
// Both languages live at the same URL — the locale comes from a cookie (i18n/request.ts),
// not the path — so the landing page's alternates point at `/` and simply tell crawlers
// the page is available in either language.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${SITE_URL}/`,
      changeFrequency: 'weekly',
      priority: 1,
      alternates: {
        languages: { vi: `${SITE_URL}/`, en: `${SITE_URL}/` },
      },
    },
    { url: `${SITE_URL}/privacy`, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${SITE_URL}/terms`, changeFrequency: 'yearly', priority: 0.3 },
  ]
}
