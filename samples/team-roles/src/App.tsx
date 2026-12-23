import { useAuth } from './hooks/useAuth'
import Login from './pages/Login'
import Projects from './pages/Projects'

export default function App() {
  const { user, signOut } = useAuth()
  return user ? <><button onClick={signOut}>Sign out</button><Projects userId={user.id} /></> : <Login />
}
