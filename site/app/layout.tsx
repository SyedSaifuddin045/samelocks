import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import type { ReactNode } from 'react'
import { Hatch } from '@/components/Shell'
import { WarmUp } from '@/components/WarmUp'
import { Motion } from '@/components/Motion'
import '@/styles/tokens.css'
import '@/styles/base.css'
import '@/styles/controls.css'
import '@/styles/keys.css'
import '@/styles/layout.css'
import '@/styles/results.css'
import '@/styles/motion.css'

const ui = localFont({ src: './fonts/special-gothic-latin-wdth-normal.woff2', variable: '--font-ui', weight: '400 700', declarations: [{ prop: 'font-stretch', value: '75% 125%' }], fallback: ['system-ui', 'sans-serif'] })
const statement = localFont({ src: './fonts/special-gothic-expanded-one-latin-400-normal.woff2', variable: '--font-statement', weight: '400' })
const mono = localFont({ src: './fonts/sometype-mono-latin-wght-normal.woff2', variable: '--font-mono', weight: '400 700', preload: false, adjustFontFallback: false, fallback: ['ui-monospace', 'monospace'] })

const about = 'See who can get into your app today. Then move it to AWS Amplify, and find out if anyone new gets in.'
export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? 'http://localhost:3000'),
  title: { default: 'SameLocks: do the locks still work?', template: '%s · SameLocks' },
  description: about,
  applicationName: 'SameLocks',
  openGraph: { type: 'website', siteName: 'SameLocks', title: 'You moved your app to AWS. Do the locks still work?', description: about },
  twitter: { card: 'summary_large_image' },
}
export const viewport: Viewport = { themeColor: '#dfe6e4', colorScheme: 'light' }

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" className={`${ui.variable} ${statement.variable} ${mono.variable}`}><body><Hatch /><WarmUp /><Motion>{children}</Motion></body></html>
}
