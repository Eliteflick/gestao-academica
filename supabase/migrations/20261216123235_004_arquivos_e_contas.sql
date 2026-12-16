insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('student-photos','student-photos',false, 3145728, array['image/jpeg','image/png','image/webp']),
  ('teacher-photos','teacher-photos',false, 3145728, array['image/jpeg','image/png','image/webp']),
  ('academic-documents','academic-documents',false, 10485760, array['application/pdf','image/jpeg','image/png']),
  ('import-files','import-files',false, 10485760, array['text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']),
  ('institutional-assets','institutional-assets',false, 3145728, array['image/jpeg','image/png','image/webp']),
  ('report-files','report-files',false, 20971520, array['application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

create function private.try_uuid(p text) returns uuid language sql immutable set search_path = '' as $$
  select case when p ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end $$;

-- caminho: instituicao/dono/arquivo. Só leitura; envio apenas por Edge Function.
create function private.can_read_file(p_bucket text, p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  with k as (select private.try_uuid(split_part(p_name,'/',1)) inst, private.try_uuid(split_part(p_name,'/',2)) owner)
  select coalesce(case p_bucket
    when 'student-photos' then exists (select 1 from public.students s where s.id = k.owner and s.institution_id = k.inst
        and (private.is_staff(s.institution_id) or private.is_own_student(s.id) or private.teaches_student(s.id)))
    when 'teacher-photos' then exists (select 1 from public.teachers t where t.id = k.owner and t.institution_id = k.inst
        and (private.is_staff(t.institution_id) or (t.profile_id = auth.uid() and private.is_member(t.institution_id))))
    when 'academic-documents' then exists (select 1 from public.students s where s.id = k.owner and s.institution_id = k.inst
        and (private.is_staff(s.institution_id) or private.is_own_student(s.id)))
    when 'institutional-assets' then private.is_member(k.inst)
    when 'import-files' then private.is_staff(k.inst)
    when 'report-files' then private.is_staff(k.inst)
  end, false) from k $$;
revoke all on function private.try_uuid(text), private.can_read_file(text,text) from public;
grant execute on function private.can_read_file(text,text) to authenticated;
create policy leitura_autorizada on storage.objects for select to authenticated using (private.can_read_file(bucket_id, name));

-- ===== funções usadas somente pelas Edge Functions (chave secreta) =====
create function public.login_prepare(p_registration text, p_institution uuid, p_ip text)
returns table (allowed boolean, email text) language plpgsql security definer set search_path = '' as $$
declare v_inst uuid := p_institution; v_reg text := trim(p_registration); v_key text; v_email text; v_since timestamptz := now() - interval '15 minutes';
begin
  if v_inst is null and (select count(*) from public.institutions where status = 'active') = 1 then
    select id into v_inst from public.institutions where status = 'active';
  end if;
  v_key := coalesce(v_inst::text,'') || ':' || v_reg;
  if (select count(*) from private.login_attempts where attempt_key = v_key || '|' || p_ip and not succeeded and created_at > v_since) >= 5
     or (select count(*) from private.login_attempts where starts_with(attempt_key, v_key || '|') and not succeeded and created_at > v_since) >= 20
     or (select count(*) from private.login_attempts where split_part(attempt_key,'|',2) = p_ip and not succeeded and created_at > v_since) >= 100 then
    return query select false, null::text; return;
  end if;
  select u.email into v_email from public.students s
    join public.profiles p on p.id = s.profile_id and p.account_status = 'active'
    join auth.users u on u.id = p.id
   where s.institution_id = v_inst and s.registration_number = v_reg and s.status = 'active';
  return query select true, v_email;
end $$;

create function public.login_register(p_registration text, p_institution uuid, p_ip text, p_success boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_inst uuid := p_institution;
begin
  if v_inst is null and (select count(*) from public.institutions where status = 'active') = 1 then
    select id into v_inst from public.institutions where status = 'active';
  end if;
  insert into private.login_attempts (attempt_key, succeeded) values (coalesce(v_inst::text,'') || ':' || trim(p_registration) || '|' || p_ip, p_success);
  insert into audit.log (institution_id, action, table_name, new_data)
  values (v_inst, case when p_success then 'LOGIN' else 'LOGIN_FALHOU' end, 'auth', jsonb_build_object('matricula', trim(p_registration), 'ip', p_ip));
end $$;

-- valida quem pede: Master cria qualquer perfil (menos Master); Administrador Geral cria professor e aluno
create function private.assert_account_manager(p_actor uuid, p_aal text, p_institution uuid, p_target_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_mfa boolean;
begin
  select m.role into v_role from public.memberships m join public.profiles p on p.id = m.user_id
   where m.user_id = p_actor and m.institution_id = p_institution and p.account_status = 'active' and not p.must_change_password;
  select require_admin_mfa into v_mfa from public.institutions where id = p_institution;
  if v_role is null or v_role not in ('master','admin') or (v_mfa and p_aal is distinct from 'aal2')
     or p_target_role = 'master' or (v_role = 'admin' and p_target_role not in ('teacher','student')) then
    raise exception 'sem permissão para gerenciar esta conta' using errcode = '42501';
  end if;
end $$;

create function public.account_check(p_actor uuid, p_aal text, p_institution uuid, p_target_role text) returns void
language sql security definer set search_path = '' as $$ select private.assert_account_manager(p_actor, p_aal, p_institution, p_target_role) $$;

create function public.account_register(p_actor uuid, p_aal text, p_institution uuid, p_user uuid, p_role text, p_full_name text,
  p_email text default null, p_registration text default null, p_birth_date date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.assert_account_manager(p_actor, p_aal, p_institution, p_role);
  perform set_config('app.actor_id', p_actor::text, true);
  insert into public.profiles (id, full_name, must_change_password) values (p_user, trim(p_full_name), true);
  insert into public.memberships (user_id, institution_id, role) values (p_user, p_institution, p_role);
  insert into public.profile_private (user_id, contact_email) values (p_user, nullif(trim(coalesce(p_email,'')),''));
  if p_role = 'student' then
    if coalesce(trim(p_registration),'') = '' then raise exception 'matrícula obrigatória'; end if;
    insert into public.students (profile_id, institution_id, registration_number) values (p_user, p_institution, trim(p_registration)) returning id into v_id;
    insert into public.student_private (student_id, institution_id, birth_date) values (v_id, p_institution, p_birth_date);
  elsif p_role = 'teacher' then
    insert into public.teachers (profile_id, institution_id) values (p_user, p_institution) returning id into v_id;
  end if;
  return coalesce(v_id, p_user);
end $$;

-- bloquear, desbloquear ou exigir nova senha
create function public.account_update(p_actor uuid, p_aal text, p_institution uuid, p_user uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  select role into v_role from public.memberships where user_id = p_user and institution_id = p_institution;
  if v_role is null or p_user = p_actor then raise exception 'conta inválida' using errcode = '42501'; end if;
  perform private.assert_account_manager(p_actor, p_aal, p_institution, v_role);
  if p_action in ('block','unblock') and exists (select 1 from public.memberships where user_id = p_actor and institution_id = p_institution and role = 'admin')
     and not exists (select 1 from public.admin_permissions where user_id = p_actor and institution_id = p_institution and permission = 'block_users') then
    raise exception 'sem permissão para bloquear usuários' using errcode = '42501';
  end if;
  perform set_config('app.actor_id', p_actor::text, true);
  if p_action = 'block' then update public.profiles set account_status = 'blocked' where id = p_user;
  elsif p_action = 'unblock' then update public.profiles set account_status = 'active' where id = p_user;
  elsif p_action = 'force_password_change' then update public.profiles set must_change_password = true where id = p_user;
  else raise exception 'ação inválida'; end if;
end $$;

revoke all on function private.assert_account_manager(uuid,text,uuid,text) from public;
revoke all on function public.login_prepare(text,uuid,text), public.login_register(text,uuid,text,boolean), public.account_check(uuid,text,uuid,text),
  public.account_register(uuid,text,uuid,uuid,text,text,text,text,date), public.account_update(uuid,text,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.login_prepare(text,uuid,text), public.login_register(text,uuid,text,boolean), public.account_check(uuid,text,uuid,text),
  public.account_register(uuid,text,uuid,uuid,text,text,text,text,date), public.account_update(uuid,text,uuid,uuid,text) to service_role;
