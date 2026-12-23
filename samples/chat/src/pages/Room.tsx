import { useEffect, useState } from 'react'
import { supabase } from '../integrations/supabase/client'

type Message = { id: number; body: string; sender_id: string }

export default function Room({ roomId, userId }: { roomId: number; userId: string }) {
  const [messages, setMessages] = useState<Message[]>([])

  useEffect(() => {
    const load = () => supabase.from('messages').select('id, body, sender_id').eq('room_id', roomId).then(({ data }) => setMessages((data as Message[] | null) ?? []))
    void load()
    const channel = supabase
      .channel(`room-${roomId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => void load())
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [roomId])

  const send = async (body: string) => {
    const { data } = await supabase.functions.invoke('moderate', { body: { body } })
    if (data?.allowed) await supabase.from('messages').insert({ room_id: roomId, sender_id: userId, body })
  }
  const avatar = async (file: File) => {
    await supabase.storage.from('avatars').upload(`${userId}/me.png`, file)
    await supabase.from('profiles').update({ avatar_url: `${userId}/me.png` }).eq('id', userId)
  }
  const lookUp = (table: string) => supabase.from(table).select('*')
  const gif = () => fetch(`https://api.example.com/gifs?key=${import.meta.env.VITE_GIF_KEY}`)
  return <main>{messages.map((m) => <p key={m.id}>{m.body}</p>)}<button onClick={() => send('Hello')}>Send</button><input type="file" onChange={(e) => e.target.files?.[0] && avatar(e.target.files[0])} /><button onClick={() => { void lookUp('rooms'); void gif() }}>More</button></main>
}
