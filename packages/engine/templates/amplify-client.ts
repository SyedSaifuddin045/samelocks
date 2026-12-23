/**
 * Stands in for @supabase/supabase-js on AWS Amplify. Written by SameLocks.
 *
 * Tables and functions go straight to Amplify's own client, which uses the same
 * calls. Logins are translated here. Features Amplify does not have return an
 * error that says so, rather than failing silently.
 */
import { createClient as createBackend, type BackendClient } from '@aws-amplifygen3/backend-client-js'

/** Whether the database has complete_signup(), which replaces the old signup trigger. */
const HAS_SIGNUP_STEP: boolean = false /* samelocks:signup */

export interface User { id: string; email?: string; created_at: string; email_confirmed_at?: string; role?: string; aud: string; user_metadata: Record<string, any>; app_metadata: Record<string, any> }
export interface Session { access_token: string; refresh_token: string; expires_in: number; expires_at?: number; token_type: 'bearer'; user: User }
export interface AuthError { message: string; name: string; status?: number; code?: string }
export type AuthChangeEvent = 'INITIAL_SESSION' | 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED' | 'USER_UPDATED' | 'PASSWORD_RECOVERY'
export interface Subscription { id: string; unsubscribe: () => void }
export type RealtimeChannel = any
export type PostgrestError = { message: string; details: string; hint: string; code: string }
export type SupabaseClient<Database = any> = ReturnType<typeof createClient<Database>>
type Listener = (event: AuthChangeEvent, session: Session | null) => void | Promise<void>
type Raw = { access_token: string; refresh_token: string; expires_in: number; expires_at?: number; token_type: 'bearer'; user: { id: string; email?: string; name?: string; image?: string; created_at: string; email_confirmed_at?: string; role?: string; aud: string } }

const missing = (what: string): AuthError => ({ name: 'NotOnAmplify', message: `${what} is not available on Amplify. See NOTHING-LOST.md.`, status: 501, code: 'not_on_amplify' })
const problem = (e: any): AuthError | null => (e ? { name: e.name ?? 'AuthError', message: e.message ?? String(e), status: e.status, code: e.code } : null)
const toUser = (u: Raw['user']): User => ({
  id: u.id, email: u.email, created_at: u.created_at, email_confirmed_at: u.email_confirmed_at, role: u.role, aud: u.aud, app_metadata: {},
  user_metadata: { ...(u.name && { name: u.name, full_name: u.name }), ...(u.image && { avatar_url: u.image }) },
})
const toSession = (s: Raw | null | undefined): Session | null => (s ? { ...s, user: toUser(s.user) } : null)
const store = typeof localStorage === 'undefined' ? null : localStorage
const RESET = 'amplify_reset'
const query = () => new URLSearchParams(typeof location === 'undefined' ? '' : location.search)

/** Takes the old arguments so existing code still compiles; Amplify provides the real address and key. */
export function createClient<Database = any>(url?: string, key?: string, _options?: unknown) {
  const env = (import.meta as any).env ?? {}
  const backend: BackendClient<Database> = createBackend<Database>(env.AMPLIFY_BACKEND_URL || url || '', env.AMPLIFY_BACKEND_PUBLISHABLE_KEY || key || '')
  const settled = new Map<string, Promise<void>>()

  /** Runs the signup step once per user and page load. The database ignores repeats. */
  function settle(session: Session | null): Promise<void> {
    if (!HAS_SIGNUP_STEP || !session) return Promise.resolve()
    const { id, email } = session.user, slot = `signup:${email}`
    if (!settled.has(id)) settled.set(id, (async () => {
      const { error } = await (backend as any).rpc('complete_signup', { _meta: JSON.parse(store?.getItem(slot) ?? 'null') ?? session.user.user_metadata })
      if (error) { settled.delete(id); console.error('The signup step failed:', error.message) } else store?.removeItem(slot)
    })())
    return settled.get(id)!
  }
  async function current() {
    const { data, error } = await backend.auth.getSession()
    const session = toSession(data?.session as Raw | null)
    await settle(session)
    return { session, error: problem(error) }
  }
  const after = async (raw: unknown, error: unknown) => {
    const session = toSession(raw as Raw | null)
    await settle(session)
    return { data: { user: session?.user ?? null, session }, error: problem(error) }
  }

  const auth = {
    async signInWithPassword({ email, password }: { email: string; password: string }) {
      const { data, error } = await backend.auth.signIn.email({ email, password })
      return after(data?.session, error)
    },
    async signUp({ email, password, options }: { email: string; password: string; options?: { data?: Record<string, any>; emailRedirectTo?: string } }) {
      const meta = options?.data ?? {}, name = meta.full_name ?? meta.name ?? meta.display_name ?? meta.username
      if (HAS_SIGNUP_STEP) store?.setItem(`signup:${email}`, JSON.stringify(meta))
      const { data, error } = await backend.auth.signUp.email({ email, password, ...(name && { name: String(name) }), ...(options?.emailRedirectTo && { callbackURL: options.emailRedirectTo }) })
      const result = await after(data?.session, error)
      return { ...result, data: { ...result.data, user: result.data.user ?? (data?.user ? toUser(data.user as Raw['user']) : null) } }
    },
    async signOut(_options?: unknown) { const { error } = await backend.auth.signOut(); return { error: problem(error) } },
    async getSession() { const { session, error } = await current(); return { data: { session }, error } },
    async getUser(_jwt?: string) { const { session, error } = await current(); return { data: { user: session?.user ?? null }, error } },
    onAuthStateChange(listener: Listener) {
      let last: string | null | undefined, token: string | undefined, live = true
      const tell = (event: AuthChangeEvent, session: Session | null) => { if (live) void listener(event, session) }
      void current().then(({ session }) => {
        if (last !== undefined) return
        last = session?.user.id ?? null; token = session?.access_token
        tell('INITIAL_SESSION', session)
        if (query().has(RESET) && query().has('token')) tell('PASSWORD_RECOVERY', session)
      })
      const stop = backend.auth.$store.subscribe(async (state) => {
        if (state.isPending || state.error) return
        const session = toSession(state.data?.session as Raw | undefined), id = session?.user.id ?? null
        const first = last === undefined, changed = id !== last, renewed = !!id && session?.access_token !== token
        if (!first && !changed && !renewed) return
        last = id; token = session?.access_token
        await settle(session)
        tell(first ? 'INITIAL_SESSION' : changed ? (id ? 'SIGNED_IN' : 'SIGNED_OUT') : 'TOKEN_REFRESHED', session)
      })
      const subscription: Subscription = { id: Math.random().toString(36).slice(2), unsubscribe() { live = false; stop() } }
      return { data: { subscription } }
    },
    async resetPasswordForEmail(email: string, options?: { redirectTo?: string }) {
      const to = new URL(options?.redirectTo ?? location.href)
      to.searchParams.set(RESET, '1')
      const { error } = await backend.auth.requestPasswordReset({ email, redirectTo: to.href })
      return { data: error ? null : {}, error: problem(error) }
    },
    async updateUser(change: { password?: string; email?: string; data?: Record<string, any> }) {
      if (change.email) return { data: { user: null }, error: missing('Changing an email address this way') }
      if (change.password) {
        const token = query().get('token')
        if (!token) return { data: { user: null }, error: missing('Changing a password without the current one') }
        const { error } = await backend.auth.resetPassword({ token, newPassword: change.password })
        return { data: { user: null }, error: problem(error) }
      }
      const { full_name, name, display_name, avatar_url, ...rest } = change.data ?? {}
      if (Object.keys(rest).length) return { data: { user: null }, error: missing(`Saving ${Object.keys(rest).join(', ')} on the user`) }
      const { data, error } = await backend.auth.updateUser({ name: full_name ?? name ?? display_name, image: avatar_url })
      return { data: { user: data?.user ? toUser(data.user as Raw['user']) : null }, error: problem(error) }
    },
    async signInWithOAuth({ provider, options }: { provider: string; options?: { redirectTo?: string; [other: string]: unknown } }) {
      const { data, error } = await backend.auth.signIn.social({ provider, callbackURL: options?.redirectTo ?? location.origin })
      if (data?.url && !options?.skipBrowserRedirect) location.assign(data.url)
      return { data: { provider, url: data?.url ?? null }, error: problem(error) }
    },
    async signInWithOtp({ email, options }: { email?: string; phone?: string; options?: { emailRedirectTo?: string; [other: string]: unknown } }) {
      if (!email) return { data: { user: null, session: null }, error: missing('Signing in by phone') }
      const { error } = await backend.auth.signIn.magicLink({ email, callbackURL: options?.emailRedirectTo ?? location.origin })
      return { data: { user: null, session: null }, error: problem(error) }
    },
  }

  /** Any call on this returns an error result, however it is chained. */
  const absent = (what: string): any => new Proxy(function () {}, {
    get: (_t, name) => (name === 'then' ? undefined : name === 'getPublicUrl' ? () => ({ data: { publicUrl: '' } }) : async () => ({ data: null, error: missing(what) })),
  })
  const channel = (_name: string, _options?: unknown): any => {
    console.warn(missing('Live updates').message)
    const quiet: any = { on: () => quiet, subscribe: () => quiet, unsubscribe: async () => 'ok', send: async () => 'error', track: async () => 'error', untrack: async () => 'ok', presenceState: () => ({}) }
    return quiet
  }

  return {
    from: backend.from.bind(backend) as BackendClient<Database>['from'],
    rpc: backend.rpc.bind(backend) as BackendClient<Database>['rpc'],
    auth: new Proxy(auth as typeof auth & Record<string, any>, { get: (t, name: string) => (name in t ? t[name] : async () => ({ data: null, error: missing(`auth.${name}`) })) }) as typeof auth,
    storage: { from: (_bucket: string) => absent('File storage') },
    functions: { invoke: async (name: string, _options?: unknown): Promise<{ data: any; error: AuthError | null }> => ({ data: null, error: missing(`The endpoint ${name}`) }) },
    channel, removeChannel: async (_c: unknown) => 'ok' as const, removeAllChannels: async () => [] as string[],
  }
}
