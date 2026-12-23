import { useEffect, useState } from 'react'
import { supabase } from '../integrations/supabase/client'

type Project = { id: string; name: string }

export default function Projects({ userId }: { userId: string }) {
  const [projects, setProjects] = useState<Project[]>([])
  const [admin, setAdmin] = useState(false)

  useEffect(() => {
    void supabase.from('project_names').select('id, name').then(({ data }) => setProjects((data as Project[] | null) ?? []))
    void supabase.rpc('has_role', { _user_id: userId, _role: 'admin' }).then(({ data }) => setAdmin(data === true))
  }, [userId])

  const add = () => supabase.from('projects').insert({ name: 'New project' })
  const remove = (id: string) => supabase.from('projects').delete().eq('id', id)
  return <main><button onClick={add}>Add</button>{projects.map((p) => <p key={p.id}>{p.name} {admin && <button onClick={() => remove(p.id)}>Delete</button>}</p>)}</main>
}
