import { useAuth } from './hooks/useAuth'
import Login from './pages/Login'
import Room from './pages/Room'

export default function App() {
  const { user, signOut } = useAuth()
  return user ? <><button onClick={signOut}>Sign out</button><Room roomId={1} userId={user.id} /></> : <Login />
}
