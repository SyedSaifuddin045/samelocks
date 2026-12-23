import type { Session, User } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { supabase } from '../integrations/supabase/client'

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setUser(next?.user ?? null)
    })
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    return () => subscription.unsubscribe()
  }, [])

  return { session, user, signOut: () => supabase.auth.signOut() }
}
