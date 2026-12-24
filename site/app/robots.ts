import type { MetadataRoute } from 'next'
import { SITE } from '@/lib/agents'

// Shared results ask not to be listed on their own pages. They are not blocked here, because then nobody could read that.
export default function robots(): MetadataRoute.Robots { return { rules: { userAgent: '*', allow: '/' }, sitemap: `${SITE}/sitemap.xml` } }
