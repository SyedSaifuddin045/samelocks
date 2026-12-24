import { describe, expect, it } from 'vitest'
import robots from '../app/robots.ts'
import sitemap from '../app/sitemap.ts'
import { FEEDBACK, REPO_PUBLIC, feedbackLink } from '../lib/links.ts'
import { pageMeta } from '../lib/meta.ts'
import { awsUrl, readPlace } from '../lib/source.ts'

describe('where people report a problem', () => {
  it.each(['https://example.com/form?id=1', 'mailto:hello@example.com', 'mailto:hello@example.com?subject=SameLocks', '  https://example.com/form  '])('takes %s', (url) => { for (const open of [true, false]) expect(feedbackLink(url, open)).toBe(url.trim()) })
  it.each([undefined, '', '  ', 'http://example.com', 'javascript:alert(1)', 'data:text/html,x', '//example.com', 'example.com', 'https://', 'mailto:', 'mailto:nobody', 'https://a b'])('does not take %s', (url) => { expect(feedbackLink(url, false)).toBeNull(); expect(feedbackLink(url, true)).toMatch(/^https:\/\/github\.com\/[^?]+\/issues\/new$/) })
  it('shows no link while the repo is private and nothing is set', () => { if (!REPO_PUBLIC && !process.env.FEEDBACK_URL) expect(FEEDBACK).toBeNull() })
})
describe('what search engines are told', () => {
  it('lists the public pages and no shared result', () => {
    const urls = sitemap().map((x) => new URL(x.url).pathname); expect(urls).toEqual(['/', '/check', '/change', '/agents', '/aws', '/how-we-know']); expect(robots().sitemap).toMatch(/^https?:\/\/.+\/sitemap\.xml$/)
  })
  it('gives each page its own words and address, and a shared result no address', () => {
    expect(pageMeta('A', 'B', '/a')).toMatchObject({ title: 'A', alternates: { canonical: '/a' }, openGraph: { title: 'A', description: 'B', url: '/a' }, twitter: { title: 'A' } }); expect(pageMeta('A', 'B').alternates).toBeUndefined()
  })
})
describe('the way back from the live check', () => {
  it('remembers the check, and can lead nowhere else', () => {
    const p = { source: { kind: 'sample', name: 'chat' } as const, view: 'result' as const }; expect(readPlace(new URL(awsUrl(p), 'https://x.test').searchParams)).toMatchObject(p)
    for (const q of ['', 'sample=//evil.test', 'repo=https://evil.test/a', 'back=https://evil.test']) expect(readPlace(new URLSearchParams(q)), q).toBeNull()
  })
})
