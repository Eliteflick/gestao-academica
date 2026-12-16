-- Master e Administrador corrigem o nome de alunos e professores (a alteração fica na auditoria)
create function private.set_full_name(p_user uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_inst uuid;
begin
  select institution_id into v_inst from public.memberships where user_id = p_user and role in ('student','teacher') limit 1;
  if v_inst is null or not coalesce(private.is_staff(v_inst), false) then
    raise exception 'sem permissão para alterar este nome' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_name,''))) not between 2 and 120 then
    raise exception 'nome inválido' using errcode = '22023';
  end if;
  update public.profiles set full_name = trim(p_name) where id = p_user;
end $$;
revoke all on function private.set_full_name(uuid,text) from public;
grant execute on function private.set_full_name(uuid,text) to authenticated;

create function public.set_full_name(p_user uuid, p_name text) returns void
language sql security invoker set search_path = '' as $$ select private.set_full_name(p_user, p_name) $$;
revoke all on function public.set_full_name(uuid,text) from public, anon;
grant execute on function public.set_full_name(uuid,text) to authenticated;
