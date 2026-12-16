-- Monitor de uso (só Master). Cada sessão aberta avisa que está ativa; nada além do horário é guardado.
create table private.presence (user_id uuid primary key references auth.users(id) on delete cascade, last_seen timestamptz not null default now());
alter table private.presence enable row level security;

create function private.heartbeat(p_leaving boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_leaving then delete from private.presence where user_id = auth.uid();
  else insert into private.presence (user_id) select auth.uid() where exists (select 1 from public.memberships where user_id = auth.uid())
       on conflict (user_id) do update set last_seen = now();
  end if;
end $$;

create function private.online_summary() returns table(role text, total int) language plpgsql stable security definer set search_path = '' as $$
declare v_inst uuid;
begin
  select m.institution_id into v_inst from public.memberships m where m.user_id = auth.uid();
  if coalesce(private.role_in(v_inst), '') <> 'master' then raise exception 'somente o Master acompanha o uso' using errcode = '42501'; end if;
  return query select m.role, count(*)::int from private.presence p join public.memberships m on m.user_id = p.user_id
    where m.institution_id = v_inst and p.last_seen > now() - interval '150 seconds' group by m.role;
end $$;

revoke all on function private.heartbeat(boolean), private.online_summary() from public;
grant execute on function private.heartbeat(boolean), private.online_summary() to authenticated;
create function public.heartbeat(p_leaving boolean default false) returns void language sql security invoker set search_path = '' as $$ select private.heartbeat(p_leaving) $$;
create function public.online_summary() returns table(role text, total int) language sql stable security invoker set search_path = '' as $$ select * from private.online_summary() $$;
revoke all on function public.heartbeat(boolean), public.online_summary() from public, anon;
grant execute on function public.heartbeat(boolean), public.online_summary() to authenticated;
