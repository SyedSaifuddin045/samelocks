import { useEffect, useState } from 'react'
import { supabase } from '../integrations/supabase/client'

type Job = { id: string; title: string; status: string; price_cents: number }

export default function Jobs({ userId }: { userId: string }) {
  const [jobs, setJobs] = useState<Job[]>([])
  const [clientId, setClientId] = useState('')

  const load = async () => {
    const { data } = await supabase
      .from('jobs')
      .select('id, title, status, price_cents')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
    setJobs((data as Job[] | null) ?? [])
  }
  useEffect(() => { void load() }, [userId])

  const addClient = async (name: string) => {
    const { data } = await supabase.from('clients').insert({ name, user_id: userId }).select('id').single()
    if (data) setClientId((data as { id: string }).id)
  }
  const addJob = async (title: string) => {
    await supabase.from('jobs').insert({ title, client_id: clientId, user_id: userId })
    await load()
  }
  const invoice = async (jobId: string, cents: number) => {
    await supabase.from('invoices').insert({ job_id: jobId, user_id: userId, amount_cents: cents })
  }
  return (
    <main>
      <button onClick={() => addClient('Rivera Roofing')}>Add client</button>
      <button disabled={!clientId} onClick={() => addJob('Fix gutter')}>Add job</button>
      <ul>{jobs.map((j) => <li key={j.id}>{j.title} <button onClick={() => invoice(j.id, j.price_cents)}>Invoice</button></li>)}</ul>
    </main>
  )
}
