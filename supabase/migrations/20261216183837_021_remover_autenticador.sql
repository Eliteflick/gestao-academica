-- Um Administrador (ou o Master) remove o autenticador de outro Administrador que perdeu o celular.
-- Nunca o próprio e nunca o do Master.
create function private.reset_admin_mfa(p_institution uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  -- exige quem pede: Master ou Administrador ativo, senha própria e segundo fator
  perform private.assert_account_manager(auth.uid(), auth.jwt()->>'aal', p_institution, 'teacher');
  if p_user = auth.uid() or not exists (select 1 from public.memberships
       where user_id = p_user and institution_id = p_institution and role = 'admin') then
    raise exception 'só é possível remover o autenticador de outro Administrador' using errcode = '42501';
  end if;
  delete from auth.mfa_factors where user_id = p_user;
  if not found then raise exception 'esta conta não tem autenticador'; end if;
  delete from auth.sessions where user_id = p_user;
  select full_name into v_name from public.profiles where id = p_user;
  insert into audit.log (institution_id, actor_id, actor_role, action, table_name, record_id, new_data)
  select p_institution, auth.uid(), m.role, 'MFA_REMOVIDO', 'auth', p_user::text, jsonb_build_object('conta', v_name)
    from public.memberships m where m.user_id = auth.uid() and m.institution_id = p_institution;
end $$;

-- quais Administradores têm autenticador cadastrado (só para Master e Administrador)
create function private.admins_with_mfa(p_institution uuid) returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assert_account_manager(auth.uid(), auth.jwt()->>'aal', p_institution, 'teacher');
  return query select m.user_id from public.memberships m
    where m.institution_id = p_institution and m.role = 'admin'
      and exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified');
end $$;

revoke all on function private.reset_admin_mfa(uuid,uuid), private.admins_with_mfa(uuid) from public;
grant execute on function private.reset_admin_mfa(uuid,uuid), private.admins_with_mfa(uuid) to authenticated;
create function public.reset_admin_mfa(p_institution uuid, p_user uuid) returns void
language sql security invoker set search_path = '' as $$ select private.reset_admin_mfa(p_institution, p_user) $$;
create function public.admins_with_mfa(p_institution uuid) returns setof uuid
language sql stable security invoker set search_path = '' as $$ select private.admins_with_mfa(p_institution) $$;
revoke all on function public.reset_admin_mfa(uuid,uuid), public.admins_with_mfa(uuid) from public, anon;
grant execute on function public.reset_admin_mfa(uuid,uuid), public.admins_with_mfa(uuid) to authenticated;
