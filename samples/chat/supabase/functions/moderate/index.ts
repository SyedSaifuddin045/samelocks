// Runs on Supabase Edge Functions (Deno)
Deno.serve(async (req: Request) => {
  const { body } = await req.json()
  const allowed = !/spam/i.test(body)
  return new Response(JSON.stringify({ allowed }), { headers: { 'content-type': 'application/json' } })
})
