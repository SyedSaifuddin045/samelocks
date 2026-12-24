import { describe, expect, it } from 'vitest'
import { attack, check, compare, loadSource, loadTarget, translate } from '../src/index.ts'
const one = (sql: string) => [{ path: '20260101000000_a.sql', sql }]
const APP = `create type public.app_role as enum ('admin', 'user');
create table public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) not null, role app_role not null default 'user');
create table public.orders (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) not null, total int);
alter table user_roles enable row level security; alter table orders enable row level security;
create function public.has_role(_user_id uuid, _role app_role) returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;
create policy a on orders for select using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy r on user_roles for select using (user_id = auth.uid());
create view public.order_totals as select user_id, total from orders;
create view public.my_orders with (security_invoker = true) as select * from orders;
create function public.orders_of(_user uuid) returns setof orders language sql security definer as $$ select * from orders where user_id = _user and _user = auth.uid() $$;
create function public.cancel(_order uuid) returns void language plpgsql security definer as $$ begin
  if not exists (select 1 from orders where id = _order and user_id = auth.uid()) then raise exception 'Not yours'; end if;
  delete from orders where id = _order; end $$;`

describe.concurrent('views, functions and admins', () => {
  it('attacks all of them and finds nothing looser', async () => {
    const r = await check(one(APP))
    expect(r.errors).toEqual({ source: [], target: [] })
    const is = (g: 'source' | 'target', k: string) => r[g][k]!.result
    expect(['stranger', 'owner', 'other', 'admin'].map((p) => is('target', `orders.select.${p}`))).toEqual(['deny', 'allow', 'deny', 'allow'])
    expect(['stranger', 'owner', 'other', 'admin'].map((p) => is('target', `orders_of.call.${p}`))).toEqual(['deny', 'allow', 'deny', 'deny'])
    // On Supabase a plain view ignores access rules: a hole Amplify closes.
    expect(is('source', 'order_totals.view.stranger')).toBe('allow'); expect(r.verdicts['order_totals.view.stranger']).toBe('stricter')
    expect(r.verdicts['order_totals.view.admin']).toBe('same'); expect(r.verdicts['my_orders.view.owner']).toBe('same')
    expect(Object.values(r.verdicts)).not.toContain('looser')
  }, 30_000)
  it('catches a function that leaks and a view that shows more rows', async () => {
    const t = await translate(one(APP)), ids = new Set(Object.keys(t.userIds))
    const bad = t.files.map((f) => ({ ...f, sql: f.sql.replace('and _user = auth.uid()', '').replace(`_user_id and role = _role`, `_user_id`) }))
    const [a, b] = await Promise.all([loadSource(one(APP)), loadTarget(bad)])
    const v = compare(await attack(a, ids, t.callables), await attack(b, ids, t.callables))
    expect(v['orders_of.call.stranger']).toBe('looser'); expect(v['my_orders.view.other']).toBe('looser')
  }, 30_000)
})
