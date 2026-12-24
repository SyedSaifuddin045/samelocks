import type { Metadata } from 'next'

export const LEAD = 'You moved your app to AWS. Do the locks still work?'
export const ABOUT_SITE = 'Free check for apps built on Supabase, Postgres or AWS Amplify. See who can get into your data today, then move to Amplify and find out if anyone new gets in.'
/** The pages that search engines may list. Shared results are never among them. */
export const PUBLIC_PAGES = ['/', '/check', '/change', '/agents', '/aws', '/how-we-know']
// A page with words of its own does not get the picture in app/ by itself, so it is named here.
const images = [{ url: '/opengraph-image.png', width: 1200, height: 630, alt: 'You moved your app to AWS. Do the locks still work? Two keys on one ring: the original has five cuts, and the one for Amplify has one.' }]
/** What a page says about itself to search engines, and wherever its link is pasted. The picture is the same for all of them. */
export function pageMeta(title: string, description: string, path?: string): Metadata {
  return {
    title, description, ...(path && { alternates: { canonical: path } }),
    openGraph: { type: 'website', siteName: 'SameLocks', title, description, images, ...(path && { url: path }) },
    twitter: { card: 'summary_large_image', title, description, images },
  }
}
