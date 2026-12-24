// Takes the share picture and the phone icon from the parts themselves. Start `npm run dev` first, then:
//   node scripts/share-image.mts http://localhost:3000
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('../app/', import.meta.url)), browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1200, height: 700 } })
await page.goto(`${process.argv[2] ?? 'http://localhost:3000'}/parts/share`)
await page.evaluate(() => document.fonts.ready)
await page.locator('#share-image').screenshot({ path: `${app}opengraph-image.png` })
await page.setViewportSize({ width: 180, height: 180 })
await page.setContent(`<body style="margin:0;background:#edbb45;display:grid;place-items:center;height:180px"><div style="width:140px">${readFileSync(`${app}icon.svg`, 'utf8').replace(/<style>.*<\/style>/, '<style>path{fill:#0e4247}</style>')}</div></body>`)
await page.screenshot({ path: `${app}apple-icon.png` })
await browser.close()
