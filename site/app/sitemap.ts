import type { MetadataRoute } from 'next'
import { SITE } from '@/lib/agents'
import { PUBLIC_PAGES } from '@/lib/meta'

export default function sitemap(): MetadataRoute.Sitemap { return PUBLIC_PAGES.map((path) => ({ url: `${SITE}${path === '/' ? '' : path}` })) }
