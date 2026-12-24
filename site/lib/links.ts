/**
 * The repo on GitHub is private. Turn this on after it is made public, and not before:
 * until then, every link to it opens a page that says there is nothing there.
 */
export const REPO_PUBLIC: boolean = false
export const REPO_URL = 'https://github.com/SyedSaifuddin045/samelocks'

/** Where people report a problem. Only a web page or an email address will do. Without one, GitHub is used if people can open it, and else there is no link. */
export function feedbackLink(set: string | undefined, open = REPO_PUBLIC): string | null {
  const url = set?.trim() ?? ''
  return (/^https:\/\/[^\s/]+|^mailto:[^\s@]+@[^\s@]+$/i.test(url) && URL.canParse(url) ? url : null) ?? (open ? `${REPO_URL}/issues/new` : null)
}
/** Written in during the build by next.config.ts, so parts that run in the browser have it too. Nothing about the person's app is ever added to it. */
export const FEEDBACK = feedbackLink(process.env.FEEDBACK_URL)
