import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'

const PORT = 4311, STORE = 4398
// On a Mac, Firefox stops with "Could not find profile folder" if it may not write to the home folder.
// It gets a home of its own among the temporary files, and nothing is made in the real one.
const home = path.join(tmpdir(), 'samelocks-firefox'), mac = process.platform === 'darwin'
if (mac) mkdirSync(home, { recursive: true })

/** Runs against a production build: `npm run build` first, then `npm run e2e`. */
export default defineConfig({
  testDir: 'e2e', timeout: 45_000, expect: { timeout: 15_000 }, workers: 3, fullyParallel: true, reporter: [['list']], forbidOnly: true,
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'webkit', testMatch: /main\.spec/, use: { ...devices['Desktop Safari'] } },
    { name: 'firefox', testMatch: /main\.spec/, use: { ...devices['Desktop Firefox'], ...(mac && { launchOptions: { env: { ...process.env, CFFIXED_USER_HOME: home } as Record<string, string> } }) } },
  ],
  webServer: [
    { command: 'node e2e/store.mjs', port: STORE, env: { PORT: String(STORE) } },
    // The keys are made up. They only let the client sign its requests to the stand-in above.
    { command: `node ../node_modules/next/dist/bin/next start -p ${PORT}`, port: PORT, env: { AMPLIFY_BACKEND_URL: `http://localhost:${STORE}`, AWS_ACCESS_KEY_ID: 'test', AWS_SECRET_ACCESS_KEY: 'test', AWS_REGION: 'us-east-1' } },
  ],
})
