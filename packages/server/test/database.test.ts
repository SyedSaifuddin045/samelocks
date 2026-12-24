import { describe, expect, it } from 'vitest'
import { databaseRoute, isPublic, parseLink, readDatabase } from '../src/database.ts'

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => e.code)
const link = 'postgresql://me:pa55@db.example.com:5432/app'
describe('a link to a database', () => {
  it('is read however it was pasted', () => {
    expect(parseLink(` "${link}?sslmode=require" `)).toEqual({ user: 'me', password: 'pa55', host: 'db.example.com', port: 5432, database: 'app' })
    expect(parseLink('postgres://me:p@ss:w/rd#1@h.example.com/x')).toMatchObject({ password: 'p@ss:w/rd#1', host: 'h.example.com', port: 5432 })
    expect(parseLink('postgres://me:a%40b@h.example.com')).toMatchObject({ password: 'a@b', database: 'postgres' })
  })
  it('says what is wrong with it', () => {
    const says = (s: string) => { try { parseLink(s); return 'ok' } catch (e) { return (e as { code: string }).code } }
    expect(says('postgresql://postgres.x:[YOUR-PASSWORD]@a.example.com:5432/postgres')).toBe('no_password')
    expect(says('mysql://a:b@c.com/d')).toBe('other_database'); expect(says('https://x.supabase.co')).toBe('bad_link'); expect(says('postgres://a:b@c.com:22/d')).toBe('bad_link'); expect(says('postgres://c.com/d')).toBe('bad_link')
  })
  it('never leads into a private network', async () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', '::ffff:10.0.0.1', '::ffff:7f00:1', 'fd00::1', 'fe80::1', '64:ff9b::a00:1', '2002:a00:1::']) expect(isPublic(ip), ip).toBe(false)
    for (const ip of ['8.8.8.8', '3.120.1.1', '2600:1f18::1']) expect(isPublic(ip), ip).toBe(true)
    expect(await code(readDatabase(link, { find: async () => [{ address: '8.8.8.8' }, { address: '10.0.0.1' }] }))).toBe('private_host')
    expect(await code(readDatabase('postgres://a:b@169.254.169.254/x'))).toBe('private_host')
    expect(await code(readDatabase('postgres://a:b@localhost/x'))).toBe('private_host')
    expect(await code(readDatabase(link, { find: async () => [{ address: '2600:1f18::1' }] }))).toBe('ipv6_only')
    expect(await code(readDatabase(link, { find: async () => { throw new Error('ENOTFOUND') } }))).toBe('no_host')
  })
  it('never comes back in an answer', async () => {
    const route = databaseRoute({ find: async () => [{ address: '10.0.0.1' }] }), post = (body: string, type = 'application/json') => route(new Request('http://x/api/database', { method: 'POST', body, headers: { 'content-type': type } }))
    const r = await post(JSON.stringify({ link })), text = await r.text()
    expect(r.status).toBe(422); expect(text).not.toContain('pa55'); expect(text).not.toContain('example.com'); expect(r.headers.get('cache-control')).toBe('no-store')
    expect((await post(JSON.stringify({ link }), 'text/plain')).status).toBe(415); expect((await post('{')).status).toBe(400); expect((await post('null')).status).toBe(400)
  })
})
