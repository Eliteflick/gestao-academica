-- Trocar o e-mail de um professor. Só professor: assim o Administrador nunca alcança a conta de outro
-- Administrador ou do Master. Devolve o e-mail anterior, para desfazer se o login não puder ser trocado.
create function public.set_teacher_email(p_actor uuid, p_aal text, p_institution uuid, p_user uuid, p_email text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  perform private.assert_account_manager(p_actor, p_aal, p_institution, 'teacher');
  if not exists (select 1 from public.memberships where user_id = p_user and institution_id = p_institution and role = 'teacher') then
    raise exception 'conta inválida' using errcode = '42501';
  end if;
  perform set_config('app.actor_id', p_actor::text, true);
  select contact_email into v_old from public.profile_private where user_id = p_user;
  insert into public.profile_private (user_id, contact_email) values (p_user, p_email)
    on conflict (user_id) do update set contact_email = excluded.contact_email;
  return v_old;
end $$;
revoke all on function public.set_teacher_email(uuid,text,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.set_teacher_email(uuid,text,uuid,uuid,text) to service_role;
