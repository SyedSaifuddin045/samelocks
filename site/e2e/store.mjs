// Stands in for the site's database: it answers the two calls that sharing needs, from memory.
import http from 'node:http'

const kept = new Map()
http.createServer((req, res) => {
  let body = ''
  req.on('data', (d) => { body += d })
  req.on('end', () => {
    const name = req.url?.split('/').pop(), args = body ? JSON.parse(body) : {}, say = (status, x) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)) }
    if (args._id === 'brokenbroken') return say(500, { code: 'XX000', message: 'down' })
    if (name === 'save_receipt') { kept.set(args._id, { ...args._payload, created_at: '2026-12-23T18:42:00Z' }); return say(200, true) }
    if (name === 'read_receipt') return say(200, kept.get(args._id) ?? null)
    say(404, { message: 'none' })
  })
}).listen(Number(process.env.PORT))
