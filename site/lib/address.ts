export interface Repo { owner: string; name: string; branch: string | null }
export type Read = { repo: Repo; address: string } | { problem: 'empty' | 'not-an-address' | 'not-a-repo' | 'bad-branch' }

/** Reads an address however it was typed, and gives back a tidy one. */
export function readAddress(typed: string): Read {
  let s = typed.replace(/[\s\u200b\ufeff]+/g, '').replace(/^[<"'(]+|[>"'),;]+$/g, '')
  if (!s) return { problem: 'empty' }
  s = s.replace(/^git\+/i, '').replace(/^(ssh:\/\/)?git@github\.com[:/]/i, 'https://github.com/').replace(/^git:\/\//i, 'https://')
  // "owner/name", as GitHub itself writes it.
  if (/^[\w-]+\/[\w.-]+(\/tree\/.+)?$/.test(s) && !/^(www\.)?[\w-]+\.(com|org|net|io|dev|app)\//i.test(s)) s = `https://github.com/${s}`
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`) } catch { return { problem: 'not-an-address' } }
  if (!u.hostname.includes('.') || (!u.pathname.replace(/\/+$/, '') && /\s/.test(typed.trim()))) return { problem: 'not-an-address' }
  const [owner = '', repo = '', kind, ...rest] = u.pathname.split('/').filter(Boolean), clean = repo.replace(/\.git$/i, '')
  if (!/^(www\.|m\.)?github\.com$/i.test(u.hostname) || !/^[\w-]{1,39}$/.test(owner) || !/^[\w.-]{1,100}$/.test(clean) || /^\.+$/.test(clean)) return { problem: 'not-a-repo' }
  let branch: string | null = null
  if (kind === 'tree' && rest.length) {
    try { branch = decodeURIComponent(rest.join('/')) } catch { return { problem: 'bad-branch' } }
    if (!/^[\w./-]{1,200}$/.test(branch) || branch.includes('..')) return { problem: 'bad-branch' }
  }
  return { repo: { owner, name: clean, branch }, address: `github.com/${owner}/${clean}${branch ? `/tree/${branch}` : ''}` }
}
