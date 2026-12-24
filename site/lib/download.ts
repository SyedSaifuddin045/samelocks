import type { FullReport } from '@samelocks/engine'

/** Makes the zip in this tab. The engine refuses when anything is looser, and so do we. */
export async function download(title: string, report: FullReport): Promise<void> {
  const { bundleFiles, zip } = await import('@samelocks/engine/bundle')
  const bytes = zip(await bundleFiles(title, report)), url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-app'}-amplify.zip`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
/** What is in the zip, with a word about each file. */
export function contents(report: FullReport, before: string[]): { path: string; about: string }[] {
  const about = (path: string) => /amplify-client\.[jt]s$/.test(path) ? 'The replacement client' : /vite\.config/.test(path) ? 'Two settings added' : /package\.json$/.test(path) ? 'One dependency swapped' : /supabase\/client\.[jt]sx?$/.test(path) ? 'Points to Amplify' : before.includes(path) ? 'Import changed' : 'New'
  return [
    { path: 'GUIDE.md', about: 'Seven steps, from copying the files to going live' }, { path: 'NOTHING-LOST.md', about: 'Every feature and its status' }, { path: 'ACCESS-CHECK.md', about: 'Every permission, before and after' },
    { path: 'amplify.jsonc', about: 'Settings for Amplify' }, { path: 'migrations/', about: 'The rewritten SQL, plus one new file for access' },
    ...report.patch.files.map((f) => ({ path: f.path, about: about(f.path) })), { path: 'samelocks.json', about: 'Keep this in your project, to check later changes' },
  ]
}
