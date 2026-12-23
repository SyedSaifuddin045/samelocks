import { useState } from 'react'
import { supabase } from '../integrations/supabase/client'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')

  const signIn = async () => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setMessage(error.message)
  }
  const signUp = async () => {
    const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: email.split('@')[0] } } })
    if (error) setMessage(error.message)
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void signIn() }}>
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button>Sign in</button>
      <button type="button" onClick={signUp}>Sign up</button>
      <p>{message}</p>
    </form>
  )
}
