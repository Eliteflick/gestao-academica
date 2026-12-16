alter table public.institutions add column require_admin_mfa boolean not null default true;

-- ===== funções auxiliares (schema não exposto na API) =====
-- Único ponto de decisão: conta ativa, senha definitiva e, para administradores, 2º fator.
create function private.role_in(p_inst uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  join public.institutions i on i.id = m.institution_id
  where m.user_id = (select auth.uid()) and m.institution_id = p_inst
    and p.account_status = 'active' and not p.must_change_password and i.status = 'active'
    and (m.role not in ('master','admin') or not i.require_admin_mfa or coalesce(auth.jwt()->>'aal','aal1') = 'aal2')
$$;

create function private.is_staff(p_inst uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_in(p_inst) in ('master','admin'), false) $$;

create function private.is_member(p_inst uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.role_in(p_inst) is not null $$;

create function private.has_perm(p_inst uuid, p_perm text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_in(p_inst) = 'master'
    or (private.role_in(p_inst) = 'admin' and exists (select 1 from public.admin_permissions a
        where a.user_id = (select auth.uid()) and a.institution_id = p_inst and a.permission = p_perm)), false) $$;

create function private.teaches(p_cs uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teacher_assignments ta
    join public.teachers t on t.id = ta.teacher_id
    where ta.class_subject_id = p_cs and ta.status = 'active' and t.status = 'active'
      and t.profile_id = (select auth.uid())
      and ta.starts_on <= current_date and (ta.ends_on is null or ta.ends_on >= current_date)
      and private.role_in(ta.institution_id) = 'teacher') $$;

create function private.teaches_class(p_class uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_subjects cs where cs.class_id = p_class and private.teaches(cs.id)) $$;

create function private.is_own_student(p_student uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.students s where s.id = p_student and s.profile_id = (select auth.uid())
    and private.role_in(s.institution_id) = 'student') $$;

create function private.owns_enrollment(p_enr uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.enrollments e where e.id = p_enr and private.is_own_student(e.student_id)) $$;

create function private.in_own_class(p_class uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.enrollments e where e.class_id = p_class and private.is_own_student(e.student_id)) $$;

create function private.teaches_student(p_student uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.enrollments e where e.student_id = p_student and private.teaches_class(e.class_id)) $$;

create function private.staff_of_user(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.user_id = p_user and private.is_staff(m.institution_id)) $$;

revoke all on all functions in schema private from public;
grant usage on schema private to authenticated, service_role;
grant execute on all functions in schema private to authenticated, service_role;

-- ===== privilégios: nada por padrão; anon não acessa nenhuma tabela =====
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant select on
  public.institutions, public.profiles, public.profile_private, public.memberships, public.admin_permissions,
  public.students, public.student_private, public.teachers, public.school_years, public.academic_rules,
  public.academic_periods, public.classes, public.subjects, public.class_subjects, public.teacher_assignments,
  public.enrollments, public.enrollment_placements, public.assessments, public.grades, public.recovery_grades,
  public.period_results, public.academic_results, public.academic_closures, public.notifications,
  public.attachments, public.import_jobs, public.password_reset_logs, public.data_subject_requests
  to authenticated;
grant insert, update on public.school_years, public.academic_rules, public.academic_periods, public.classes,
  public.subjects, public.class_subjects, public.teacher_assignments, public.enrollments,
  public.enrollment_placements, public.assessments, public.student_private to authenticated;
grant update (name, legal_name, document_number, address, phone, email, logo_path) on public.institutions to authenticated;
grant update (registration_number, enrollment_date, status) on public.students to authenticated;
grant update (professional_information, status) on public.teachers to authenticated;
grant insert, delete on public.admin_permissions to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert (institution_id, requester_id, request_type, details) on public.data_subject_requests to authenticated;
grant update (status, closed_at) on public.data_subject_requests to authenticated;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
alter table private.login_attempts enable row level security;

-- ===== políticas =====
create policy sel on public.institutions for select to authenticated using (private.is_member(id));
create policy upd on public.institutions for update to authenticated using (private.role_in(id) = 'master') with check (private.role_in(id) = 'master');

-- o próprio usuário sempre lê seu perfil e vínculo (necessário para o primeiro acesso)
create policy sel on public.profiles for select to authenticated using (id = (select auth.uid()) or private.staff_of_user(id));
create policy sel on public.profile_private for select to authenticated using (user_id = (select auth.uid()) or private.staff_of_user(user_id));
create policy sel on public.memberships for select to authenticated using (user_id = (select auth.uid()) or private.is_staff(institution_id));

create policy sel on public.admin_permissions for select to authenticated using (user_id = (select auth.uid()) or private.role_in(institution_id) = 'master');
create policy ins on public.admin_permissions for insert to authenticated with check (
  private.role_in(institution_id) = 'master'
  and exists (select 1 from public.memberships m where m.user_id = admin_permissions.user_id and m.institution_id = admin_permissions.institution_id and m.role = 'admin'));
create policy del on public.admin_permissions for delete to authenticated using (private.role_in(institution_id) = 'master');

create policy sel on public.students for select to authenticated using (private.is_staff(institution_id) or private.is_own_student(id) or private.teaches_student(id));
create policy upd on public.students for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.student_private for select to authenticated using (private.is_staff(institution_id) or private.is_own_student(student_id));
create policy ins on public.student_private for insert to authenticated with check (private.is_staff(institution_id));
create policy upd on public.student_private for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.teachers for select to authenticated using (private.is_staff(institution_id) or (profile_id = (select auth.uid()) and private.is_member(institution_id)));
create policy upd on public.teachers for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.school_years for select to authenticated using (private.is_member(institution_id));
create policy ins on public.school_years for insert to authenticated with check (private.is_staff(institution_id));
create policy upd on public.school_years for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.academic_rules for select to authenticated using (private.role_in(institution_id) in ('master','admin','teacher'));
create policy ins on public.academic_rules for insert to authenticated with check (private.role_in(institution_id) = 'master');
create policy upd on public.academic_rules for update to authenticated using (private.role_in(institution_id) = 'master') with check (private.role_in(institution_id) = 'master');

create policy sel on public.academic_periods for select to authenticated using (private.is_member(institution_id));
create policy ins on public.academic_periods for insert to authenticated with check (private.role_in(institution_id) = 'master');
create policy upd on public.academic_periods for update to authenticated using (private.role_in(institution_id) = 'master') with check (private.role_in(institution_id) = 'master');

create policy sel on public.classes for select to authenticated using (private.is_staff(institution_id) or private.teaches_class(id) or private.in_own_class(id));
create policy ins on public.classes for insert to authenticated with check (private.is_staff(institution_id));
create policy upd on public.classes for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.subjects for select to authenticated using (private.is_member(institution_id));
create policy ins on public.subjects for insert to authenticated with check (private.is_staff(institution_id));
create policy upd on public.subjects for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.class_subjects for select to authenticated using (private.is_staff(institution_id) or private.teaches(id) or private.in_own_class(class_id));
create policy ins on public.class_subjects for insert to authenticated with check (private.is_staff(institution_id));
create policy upd on public.class_subjects for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.teacher_assignments for select to authenticated using (private.is_staff(institution_id) or private.teaches(class_subject_id));
create policy ins on public.teacher_assignments for insert to authenticated with check (private.is_staff(institution_id));
create policy upd on public.teacher_assignments for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.enrollments for select to authenticated using (private.is_staff(institution_id) or private.is_own_student(student_id) or private.teaches_class(class_id));
create policy ins on public.enrollments for insert to authenticated with check (private.is_staff(institution_id));
create policy upd on public.enrollments for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.enrollment_placements for select to authenticated using (private.is_staff(institution_id) or private.owns_enrollment(enrollment_id) or private.teaches_class(class_id));
create policy ins on public.enrollment_placements for insert to authenticated with check (private.is_staff(institution_id));
create policy upd on public.enrollment_placements for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.assessments for select to authenticated using (
  private.is_staff(institution_id) or private.teaches(class_subject_id)
  or exists (select 1 from public.class_subjects cs where cs.id = class_subject_id and private.in_own_class(cs.class_id)));
create policy ins on public.assessments for insert to authenticated with check (private.is_staff(institution_id));
create policy upd on public.assessments for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

-- notas e resultados: somente leitura; gravação apenas pelas funções do banco
create policy sel on public.grades for select to authenticated using (
  private.is_staff(institution_id) or private.owns_enrollment(enrollment_id)
  or exists (select 1 from public.assessments a where a.id = assessment_id and private.teaches(a.class_subject_id)));
create policy sel on public.recovery_grades for select to authenticated using (private.is_staff(institution_id) or private.owns_enrollment(enrollment_id) or private.teaches(class_subject_id));
create policy sel on public.period_results for select to authenticated using (private.is_staff(institution_id) or private.owns_enrollment(enrollment_id) or private.teaches(class_subject_id));
create policy sel on public.academic_results for select to authenticated using (private.is_staff(institution_id) or private.owns_enrollment(enrollment_id) or private.teaches(class_subject_id));
create policy sel on public.academic_closures for select to authenticated using (private.is_staff(institution_id) or private.teaches_class(class_id));

create policy sel on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy upd on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy sel on public.attachments for select to authenticated using (owner_id = (select auth.uid()) and private.is_member(institution_id) or private.is_staff(institution_id));
create policy sel on public.import_jobs for select to authenticated using (private.is_staff(institution_id));
create policy sel on public.password_reset_logs for select to authenticated using (
  exists (select 1 from public.memberships m where m.user_id = password_reset_logs.user_id and private.role_in(m.institution_id) = 'master'));
create policy sel on public.data_subject_requests for select to authenticated using (requester_id = (select auth.uid()) or private.is_staff(institution_id));
create policy ins on public.data_subject_requests for insert to authenticated with check (requester_id = (select auth.uid()) and private.is_member(institution_id));
create policy upd on public.data_subject_requests for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

-- ===== auditoria (gravada na mesma transação; somente inserção) =====
create table audit.log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  institution_id uuid, actor_id uuid, actor_role text,
  action text not null, table_name text not null, record_id text,
  old_data jsonb, new_data jsonb, justification text
);
create index on audit.log (institution_id, occurred_at desc);
create index on audit.log (table_name, record_id);
alter table audit.log enable row level security;
revoke all on schema audit from public, anon, authenticated;
revoke all on audit.log from public, anon, authenticated, service_role;

create function audit.block_change() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'registros de auditoria não podem ser alterados nem apagados'; end $$;
create trigger no_change before update or delete on audit.log for each row execute function audit.block_change();
create trigger no_truncate before truncate on audit.log for each statement execute function audit.block_change();

create function audit.capture() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb; v_inst uuid; v_actor uuid; v_role text; k text;
begin
  if tg_op = 'UPDATE' and v_old = v_new then return new; end if;
  v_row := coalesce(v_new, v_old);
  v_actor := coalesce(auth.uid(), nullif(current_setting('app.actor_id', true), '')::uuid);
  if tg_table_name = 'institutions' then v_inst := (v_row->>'id')::uuid;
  else v_inst := (v_row->>'institution_id')::uuid; end if;
  if v_inst is null then
    select m.institution_id into v_inst from public.memberships m
     where m.user_id = coalesce(v_row->>'user_id', v_row->>'id')::uuid limit 1;
  end if;
  select m.role into v_role from public.memberships m where m.user_id = v_actor and m.institution_id = v_inst;
  -- mascara dados pessoais sensíveis
  foreach k in array array['contact_email','phone','birth_date','document_number','address'] loop
    if v_old ->> k is not null then v_old := jsonb_set(v_old, array[k], '"***"'); end if;
    if v_new ->> k is not null then v_new := jsonb_set(v_new, array[k], '"***"'); end if;
  end loop;
  insert into audit.log (institution_id, actor_id, actor_role, action, table_name, record_id, old_data, new_data, justification)
  values (v_inst, v_actor, v_role, tg_op, tg_table_name,
          coalesce(v_row->>'id', v_row->>'user_id', v_row->>'student_id'), v_old, v_new,
          nullif(current_setting('app.justification', true), ''));
  return coalesce(new, old);
end $$;
revoke all on function audit.capture() from public;

do $$
declare t text;
begin
  foreach t in array array['institutions','profiles','profile_private','memberships','admin_permissions','students','student_private',
    'teachers','school_years','academic_rules','academic_periods','classes','subjects','class_subjects','teacher_assignments',
    'enrollments','enrollment_placements','assessments','grades','recovery_grades','period_results','academic_results',
    'academic_closures','attachments','import_jobs','data_subject_requests'] loop
    execute format('create trigger audit_capture after insert or update or delete on public.%I for each row execute function audit.capture()', t);
  end loop;
end $$;

create function private.audit_search(p_institution uuid, p_table text, p_record text, p_limit int, p_offset int)
returns setof audit.log language plpgsql stable security definer set search_path = '' as $$
declare r text := private.role_in(p_institution); me uuid := auth.uid();
begin
  if r is null or r = 'student' then raise exception 'sem permissão para consultar a auditoria' using errcode = '42501'; end if;
  return query select l.* from audit.log l
   where l.institution_id = p_institution
     and (p_table is null or l.table_name = p_table) and (p_record is null or l.record_id = p_record)
     and (r = 'master'
          or (r = 'admin' and l.table_name in ('students','classes','enrollments','assessments','grades','recovery_grades','period_results','academic_results','academic_closures'))
          or (r = 'teacher' and l.actor_id = me and l.table_name in ('grades','recovery_grades')))
   order by l.id desc limit least(coalesce(p_limit,50), 200) offset greatest(coalesce(p_offset,0), 0);
end $$;
revoke all on function private.audit_search(uuid,text,text,int,int) from public;
grant execute on function private.audit_search(uuid,text,text,int,int) to authenticated;
grant usage on schema audit to authenticated;  -- apenas o tipo; a tabela continua sem privilégios

create function public.audit_search(p_institution uuid, p_table text default null, p_record text default null, p_limit int default 50, p_offset int default 0)
returns setof audit.log language sql stable security invoker set search_path = '' as $$
  select * from private.audit_search(p_institution, p_table, p_record, p_limit, p_offset) $$;
revoke all on function public.audit_search(uuid,text,text,int,int) from public, anon;
grant execute on function public.audit_search(uuid,text,text,int,int) to authenticated;

-- ===== integridade =====
create function private.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
do $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c where c.table_schema='public' and c.column_name='updated_at' loop
    execute format('create trigger touch before update on public.%I for each row execute function private.touch()', t);
  end loop;
end $$;

create function private.check_links() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'class_subjects' then
    if not exists (select 1 from public.classes c join public.subjects s on s.education_stage = c.education_stage
                   where c.id = new.class_id and s.id = new.subject_id) then
      raise exception 'disciplina e turma são de etapas de ensino diferentes';
    end if;
  elsif tg_table_name = 'assessments' then
    if not exists (select 1 from public.class_subjects cs
        join public.classes c on c.id = cs.class_id
        join public.academic_periods p on p.id = new.period_id and p.school_year_id = cs.school_year_id
        join public.academic_rules r on r.id = p.rule_id and r.education_stage = c.education_stage
        where cs.id = new.class_subject_id and r.maximum_grade >= new.maximum_grade
          and p.kind = case r.regime when 'semestral' then 'semester' else 'bimester' end) then
      raise exception 'avaliação incompatível com o período, a etapa ou a escala da turma';
    end if;
    if exists (select 1 from public.academic_closures ac
        join public.class_subjects cs on cs.class_id = ac.class_id
        join public.academic_periods p on p.id = new.period_id
        where cs.id = new.class_subject_id and ac.status = 'closed' and ac.period_id in (p.id, p.parent_id)) then
      raise exception 'período encerrado: não é possível alterar avaliações';
    end if;
  elsif tg_table_name = 'academic_periods' then
    if not exists (select 1 from public.academic_rules r where r.id = new.rule_id and r.school_year_id = new.school_year_id) then
      raise exception 'período e regra são de anos letivos diferentes';
    end if;
    if new.parent_id is not null and not exists (select 1 from public.academic_periods p
        where p.id = new.parent_id and p.rule_id = new.rule_id and p.kind = 'semester') then
      raise exception 'bimestre deve pertencer a um semestre da mesma regra';
    end if;
  end if;
  return new;
end $$;
create trigger check_links before insert or update on public.class_subjects for each row execute function private.check_links();
create trigger check_links before insert or update on public.assessments for each row execute function private.check_links();
create trigger check_links before insert or update on public.academic_periods for each row execute function private.check_links();

create function private.lock_used_rule() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.period_results pr where pr.rule_id = old.id)
     and (to_jsonb(new) - 'status' - 'updated_at') <> (to_jsonb(old) - 'status' - 'updated_at') then
    raise exception 'regra já utilizada em encerramento: crie uma nova versão';
  end if;
  return new;
end $$;
create trigger lock_used_rule before update on public.academic_rules for each row execute function private.lock_used_rule();

-- primeiro acesso: trocar a senha no Supabase Auth libera a conta
create function private.on_password_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    update public.profiles set must_change_password = false where id = new.id;
  end if;
  return new;
end $$;
create trigger on_password_change after update of encrypted_password on auth.users for each row execute function private.on_password_change();

revoke all on function private.touch(), private.check_links(), private.lock_used_rule(), private.on_password_change() from public;
