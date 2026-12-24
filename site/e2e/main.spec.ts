import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'

const APPS = [['Crewboard', 'crewboard', 'Your locks still match. One is tighter.'], ['Team roles', 'team-roles', 'Your locks still match.'], ['Chat', 'chat', 'Your locks still match.']] as const
for (const [title, name, headline] of APPS) test(`${title}: from the first page to the zip`, async ({ page }) => {
  const wrong: string[] = []
  page.on('pageerror', (e) => wrong.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') wrong.push(m.text()) })
  await page.goto('/')
  await page.locator('#samples').getByRole('link', { name: `Check ${title}` }).click()
  await page.getByRole('button', { name: 'See every detail' }).click()
  await expect(page).toHaveURL(`/check?sample=${name}&view=result`)
  await expect(page.locator('h1')).toHaveText(headline)
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download the zip' }).first().click()])
  const files = unzipSync(readFileSync(await file.path()))
  expect(Object.keys(files)).toEqual(expect.arrayContaining(['GUIDE.md', 'NOTHING-LOST.md', 'ACCESS-CHECK.md', 'amplify.jsonc', 'samelocks.json']))
  expect(file.suggestedFilename()).toBe(`${name}-amplify.zip`)
  expect(wrong).toEqual([])
})
