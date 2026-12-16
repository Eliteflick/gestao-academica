-- Permissões também para professores (Equipe). Valem só nas turmas e disciplinas em que ele leciona.
--   edit_grades   lançar notas e recuperação (vem marcada; sem ela o professor só consulta)
--   close_periods encerrar períodos das turmas em que leciona
--   block_users   bloquear alunos dessas turmas (e desbloquear apenas quem ele mesmo bloqueou)

create function private.teacher_can(p_inst uuid, p_perm text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_in(p_inst) = 'teacher' and exists (select 1 from public.admin_permissions a
    where a.user_id = (select auth.uid()) and a.institution_id = p_inst and a.permission = p_perm), false) $$;
revoke all on function private.teacher_can(uuid,text) from public;
grant execute on function private.teacher_can(uuid,text) to authenticated;

create function private.default_teacher_permissions() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.admin_permissions (user_id, institution_id, permission)
  values (new.user_id, new.institution_id, 'edit_grades') on conflict do nothing;
  return new;
end $$;
create trigger teacher_defaults after insert on public.memberships for each row when (new.role = 'teacher')
  execute function private.default_teacher_permissions();
insert into public.admin_permissions (user_id, institution_id, permission)
  select user_id, institution_id, 'edit_grades' from public.memberships where role = 'teacher' on conflict do nothing;

-- Master altera permissões de administradores e professores; Administrador, só de professores.
create function private.can_set_permissions(p_user uuid, p_inst uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.user_id = p_user and m.institution_id = p_inst
    and ((private.role_in(p_inst) = 'master' and m.role in ('admin','teacher'))
      or (private.role_in(p_inst) = 'admin' and m.role = 'teacher'))) $$;
revoke all on function private.can_set_permissions(uuid,uuid) from public;
grant execute on function private.can_set_permissions(uuid,uuid) to authenticated;
alter policy sel on public.admin_permissions using (user_id = (select auth.uid()) or private.is_staff(institution_id));
alter policy ins on public.admin_permissions with check (private.can_set_permissions(user_id, institution_id) and permission in ('edit_grades','close_periods','block_users'));
alter policy del on public.admin_permissions using (private.can_set_permissions(user_id, institution_id));

-- acrescenta a exigência da permissão nas funções já existentes, sem reescrever o cálculo
do $$
declare f record; v_def text; v_new text;
begin
  for f in select * from (values
    ('private.save_grades(uuid,jsonb,text,uuid)', '(v_role = ''teacher'' and private.teaches(cs.id))', '(v_role = ''teacher'' and private.teaches(cs.id) and private.teacher_can(cs.institution_id, ''edit_grades''))'),
    ('private.publish_grades(uuid)',              '(v_role = ''teacher'' and private.teaches(cs.id))', '(v_role = ''teacher'' and private.teaches(cs.id) and private.teacher_can(cs.institution_id, ''edit_grades''))'),
    ('private.save_recovery(uuid,uuid,text,uuid,numeric,text)', '(v_role = ''teacher'' and private.teaches(cs.id))', '(v_role = ''teacher'' and private.teaches(cs.id) and private.teacher_can(cs.institution_id, ''edit_grades''))'),
    ('private.close_period(uuid,uuid)', 'if not private.has_perm(c.institution_id, ''close_periods'') then', 'if not (private.has_perm(c.institution_id, ''close_periods'') or (private.teacher_can(c.institution_id, ''close_periods'') and private.teaches_class(c.id))) then')
  ) as x(fn, find, repl) loop
    v_def := pg_get_functiondef(f.fn::regprocedure);
    v_new := replace(v_def, f.find, f.repl);
    if v_new = v_def then raise exception 'trecho não encontrado em %', f.fn; end if;
    execute v_new;
  end loop;
end $$;

alter table public.profiles add column blocked_by uuid;

create or replace function public.account_update(p_actor uuid, p_aal text, p_institution uuid, p_user uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_actor_role text; v_status text; v_blocked_by uuid;
begin
  select role into v_role from public.memberships where user_id = p_user and institution_id = p_institution;
  if v_role is null or p_user = p_actor then raise exception 'conta inválida' using errcode = '42501'; end if;
  select role into v_actor_role from public.memberships where user_id = p_actor and institution_id = p_institution;
  select account_status, blocked_by into v_status, v_blocked_by from public.profiles where id = p_user;

  if v_actor_role = 'teacher' then
    if p_action not in ('block','unblock') or v_role <> 'student'
       or not exists (select 1 from public.profiles where id = p_actor and account_status = 'active' and not must_change_password)
       or not exists (select 1 from public.admin_permissions where user_id = p_actor and institution_id = p_institution and permission = 'block_users')
       or not exists (select 1 from public.students s
            join public.enrollments e on e.student_id = s.id and e.enrollment_status = 'active'
            join public.classes c on c.id = e.class_id and c.status = 'active'
            join public.class_subjects cs on cs.class_id = c.id
            join public.teacher_assignments ta on ta.class_subject_id = cs.id and ta.status = 'active'
              and ta.starts_on <= current_date and (ta.ends_on is null or ta.ends_on >= current_date)
            join public.teachers t on t.id = ta.teacher_id and t.status = 'active'
            where s.profile_id = p_user and s.institution_id = p_institution and t.profile_id = p_actor) then
      raise exception 'sem permissão' using errcode = '42501';
    end if;
    -- não toca em bloqueio feito pela administração
    if (p_action = 'block' and v_status <> 'active') or (p_action = 'unblock' and v_blocked_by is distinct from p_actor) then
      raise exception 'somente a administração pode alterar este bloqueio' using errcode = '42501';
    end if;
  else
    perform private.assert_account_manager(p_actor, p_aal, p_institution, v_role);
    if p_action in ('block','unblock') and v_actor_role = 'admin'
       and not exists (select 1 from public.admin_permissions where user_id = p_actor and institution_id = p_institution and permission = 'block_users') then
      raise exception 'sem permissão para bloquear usuários' using errcode = '42501';
    end if;
  end if;

  perform set_config('app.actor_id', p_actor::text, true);
  if p_action = 'block' then update public.profiles set account_status = 'blocked', blocked_by = p_actor where id = p_user;
  elsif p_action = 'unblock' then update public.profiles set account_status = 'active', blocked_by = null where id = p_user;
  elsif p_action = 'force_password_change' then update public.profiles set must_change_password = true where id = p_user;
  else raise exception 'ação inválida'; end if;
end $$;
