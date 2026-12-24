// Draws favicon.ico from icon.svg, for the places that ask for that name and cannot read an SVG:
//   node scripts/favicon.mts
import { chromium } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('../app/', import.meta.url)), mark = readFileSync(`${app}icon.svg`, 'utf8').replace(/<style>.*<\/style>/, '<style>path{fill:#0e4247}</style>'), browser = await chromium.launch(), page = await browser.newPage(), sizes = [16, 32, 48], pictures: Buffer[] = []
for (const s of sizes) {
  await page.setViewportSize({ width: s, height: s })
  await page.setContent(`<style>html,body{margin:0;background:transparent}div{width:${s}px;height:${s}px;border-radius:${s / 8}px;background:#edbb45}svg{display:block;width:100%;height:100%}</style><div>${mark}</div>`)
  pictures.push(await page.screenshot({ omitBackground: true }))
}
await browser.close()
// An .ico file is a short list of pictures, then the pictures.
const head = Buffer.alloc(6 + 16 * sizes.length)
head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4)
let at = head.length
sizes.forEach((s, i) => { const o = 6 + 16 * i; head.writeUInt8(s, o); head.writeUInt8(s, o + 1); head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pictures[i]!.length, o + 8); head.writeUInt32LE(at, o + 12); at += pictures[i]!.length })
writeFileSync(`${app}favicon.ico`, Buffer.concat([head, ...pictures]))
