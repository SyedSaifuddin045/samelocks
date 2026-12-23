import { useAuth } from './hooks/useAuth'
import Jobs from './pages/Jobs'
import Login from './pages/Login'

export default function App() {
  const { user, signOut } = useAuth()
  return user ? <><button onClick={signOut}>Sign out</button><Jobs userId={user.id} /></> : <Login />
}
