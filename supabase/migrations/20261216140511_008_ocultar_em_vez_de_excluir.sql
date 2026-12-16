-- A exclusão criada na 007 (nunca usada) dá lugar a ocultar: só muda o que aparece nas listas
drop trigger keep_deleted on public.profiles;
drop function private.keep_deleted();
drop function public.account_remove(uuid,text,uuid,uuid);
alter table public.profiles rename column deleted_at to hidden_at;

create function private.set_hidden(p_user uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_inst uuid;
begin
  select institution_id into v_inst from public.memberships where user_id = p_user and role in ('student','teacher') limit 1;
  if v_inst is null or not coalesce(private.is_staff(v_inst), false) then
    raise exception 'sem permissão para ocultar este usuário' using errcode = '42501';
  end if;
  update public.profiles set hidden_at = case when p_hidden then now() end where id = p_user;
end $$;
revoke all on function private.set_hidden(uuid,boolean) from public;
grant execute on function private.set_hidden(uuid,boolean) to authenticated;

create function public.set_hidden(p_user uuid, p_hidden boolean) returns void
language sql security invoker set search_path = '' as $$ select private.set_hidden(p_user, p_hidden) $$;
revoke all on function public.set_hidden(uuid,boolean) from public, anon;
grant execute on function public.set_hidden(uuid,boolean) to authenticated;
