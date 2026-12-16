-- Dados cadastrais de alunos e professores, editados pelo Master e pelo Administrador.
alter table public.profile_private
  add column address text check (char_length(address) <= 200),
  add column guardian_name text check (char_length(guardian_name) <= 120);

create function private.update_user_data(p_user uuid, p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v_inst uuid; v_role text; v_birth date; v_email text;
begin
  select institution_id, role into v_inst, v_role from public.memberships where user_id = p_user;
  if v_inst is null or not coalesce(private.is_staff(v_inst), false) or v_role not in ('student','teacher') then
    raise exception 'sem permissão para editar este cadastro' using errcode = '42501';
  end if;
  perform private.set_full_name(p_user, p_data->>'full_name');

  insert into public.profile_private (user_id, phone, address, guardian_name)
  values (p_user, nullif(trim(p_data->>'phone'), ''), nullif(trim(p_data->>'address'), ''), nullif(trim(p_data->>'guardian_name'), ''))
  on conflict (user_id) do update set phone = excluded.phone, address = excluded.address, guardian_name = excluded.guardian_name;

  if v_role = 'student' then
    -- no aluno o e-mail é só de contato; no professor é o login e muda pela função de contas
    v_email := nullif(lower(trim(p_data->>'email')), '');
    if v_email is not null and v_email !~ '^\S+@\S+\.\S+$' then raise exception 'e-mail inválido'; end if;
    update public.profile_private set contact_email = v_email where user_id = p_user;
    v_birth := nullif(p_data->>'birth_date', '')::date;
    if v_birth > current_date then raise exception 'data de nascimento inválida'; end if;
    insert into public.student_private (student_id, institution_id, birth_date)
      select id, institution_id, v_birth from public.students where profile_id = p_user
      on conflict (student_id) do update set birth_date = excluded.birth_date;
  else
    update public.teachers set professional_information = nullif(left(trim(p_data->>'professional_information'), 300), '') where profile_id = p_user;
  end if;
end $$;
revoke all on function private.update_user_data(uuid,jsonb) from public;
grant execute on function private.update_user_data(uuid,jsonb) to authenticated;
create function public.update_user_data(p_user uuid, p_data jsonb) returns void language sql security invoker set search_path = '' as $$
  select private.update_user_data(p_user, p_data) $$;
revoke all on function public.update_user_data(uuid,jsonb) from public, anon;
grant execute on function public.update_user_data(uuid,jsonb) to authenticated;

-- o nome do responsável também é dado pessoal: mascarado na auditoria
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('audit.capture()'::regprocedure);
  v_new := replace(v_def, '''document_number'',''address''', '''document_number'',''address'',''guardian_name''');
  if v_new = v_def then raise exception 'lista de campos mascarados não encontrada'; end if;
  execute v_new;
end $$;
