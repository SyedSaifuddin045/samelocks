import { describe, expect, it } from 'vitest'
import { readAddress } from '../lib/address.ts'
import { changeUrl, checkUrl, readPlace } from '../lib/source.ts'

describe('an address, however it was typed', () => {
  it.each([
    'github.com/someone/their-app', 'https://github.com/someone/their-app', 'http://www.github.com/someone/their-app/', '  github.com/someone/their-app  ', 'https://github.com/someone/their-app.git', 'git@github.com:someone/their-app.git',
    'git+https://github.com/someone/their-app.git', 'someone/their-app', '<https://github.com/someone/their-app>', 'https://github.com/someone/their-app/issues/4', 'github.com/someone/ their-app', 'https://github.com/someone/their-app?tab=readme#top',
  ])('%s', (typed) => expect(readAddress(typed)).toMatchObject({ address: 'github.com/someone/their-app' }))
  it('keeps the branch', () => expect(readAddress('https://github.com/a/b/tree/feat/x')).toMatchObject({ address: 'github.com/a/b/tree/feat/x', repo: { branch: 'feat/x' } }))
  it.each([['', 'empty'], ['   ', 'empty'], ['hello', 'not-an-address'], ['what is this', 'not-an-address'], ['gitlab.com/a/b', 'not-a-repo'], ['github.com/someone', 'not-a-repo'], ['https://github.com.evil.example/a/b', 'not-a-repo'], ['github.com/a/b/tree/../x', 'bad-branch'], ['github.com/a/b/tree/%E0%A4%A', 'bad-branch']])('refuses %j', (typed, problem) => {
    const r = readAddress(typed)
    // The URL parser folds "..", so that one may come back as a plain repo, but never with the dots.
    if (typed.includes('..')) expect(JSON.stringify(r)).not.toContain('..')
    else expect(r).toEqual({ problem })
  })
})
describe('the address bar', () => {
  const back = (url: string) => readPlace(new URL(url, 'http://x').searchParams)
  it('holds all that is needed to run a check again', () => {
    const place = { source: { kind: 'repo' as const, address: 'github.com/a/b/tree/dev' }, options: { accept: ['invoices', 'notes'], as: 'app_user', original: true }, view: 'today' as const, trying: false, slow: true }
    expect(back(checkUrl(place))).toEqual(place)
    expect(back(changeUrl({ source: { kind: 'sample', name: 'chat' }, trying: true }))).toMatchObject({ source: { kind: 'sample', name: 'chat' }, trying: true })
  })
  it('ignores what does not belong there', () => {
    expect(back('/check')).toBeNull(); expect(back('/check?sample=nope')).toBeNull(); expect(back('/check?repo=javascript:alert(1)')).toBeNull()
    expect(back('/check?sample=chat&view=zzz&accept=<b>&as=a%20b')).toMatchObject({ view: 'compare', options: { accept: [], as: null } })
  })
})
