-- A nota salva é rascunho. O aluno só vê a cópia publicada quando alguém clica em "Lançar notas".
create table public.published_grades (
  assessment_id uuid not null,
  enrollment_id uuid not null,
  institution_id uuid not null,
  grade_value numeric(6,3),
  status text not null check (status in ('graded','excused')),
  published_by uuid,
  published_at timestamptz not null default now(),
  primary key (assessment_id, enrollment_id),
  foreign key (assessment_id, institution_id) references public.assessments(id, institution_id) on delete restrict,
  foreign key (enrollment_id, institution_id) references public.enrollments(id, institution_id) on delete restrict
);
create index on public.published_grades (enrollment_id);
alter table public.published_grades enable row level security;
revoke all on public.published_grades from anon, authenticated;
grant select on public.published_grades to authenticated;
grant select, insert, update, delete on public.published_grades to service_role;
create policy sel on public.published_grades for select to authenticated using (
  private.is_staff(institution_id) or private.owns_enrollment(enrollment_id)
  or exists (select 1 from public.assessments a where a.id = published_grades.assessment_id and private.teaches(a.class_subject_id)));

-- o que o aluno já via continua visível
insert into public.published_grades (assessment_id, enrollment_id, institution_id, grade_value, status, published_by, published_at)
select assessment_id, enrollment_id, institution_id, grade_value, status, entered_by, updated_at from public.grades where status <> 'pending';

create trigger audit_capture after insert or update or delete on public.published_grades for each row execute function audit.capture();

-- o aluno deixa de ler a tabela de rascunhos
alter policy sel on public.grades using (private.is_staff(institution_id)
  or exists (select 1 from public.assessments a where a.id = grades.assessment_id and private.teaches(a.class_subject_id)));

create function private.publish_grades(p_assessment uuid) returns int language plpgsql security definer set search_path = '' as $$
declare a public.assessments; cs public.class_subjects; v_role text; v_n int; v_removed int;
begin
  select * into a from public.assessments where id = p_assessment;
  if not found then raise exception 'avaliação não encontrada'; end if;
  select * into cs from public.class_subjects where id = a.class_subject_id;
  v_role := private.role_in(a.institution_id);
  if not coalesce((v_role = 'teacher' and private.teaches(cs.id))
      or (v_role in ('master','admin') and private.has_perm(a.institution_id, 'edit_grades')), false) then
    raise exception 'sem permissão para lançar notas nesta turma/disciplina' using errcode = '42501';
  end if;
  perform private.lock_class(cs.class_id);

  delete from public.published_grades p using public.grades g
   where p.assessment_id = a.id and g.assessment_id = p.assessment_id and g.enrollment_id = p.enrollment_id and g.status = 'pending';
  get diagnostics v_removed = row_count;

  insert into public.published_grades as p (assessment_id, enrollment_id, institution_id, grade_value, status, published_by)
  select g.assessment_id, g.enrollment_id, g.institution_id, g.grade_value, g.status, auth.uid()
    from public.grades g where g.assessment_id = a.id and g.status <> 'pending'
  on conflict (assessment_id, enrollment_id) do update
    set grade_value = excluded.grade_value, status = excluded.status, published_by = excluded.published_by, published_at = now()
    where p.status <> excluded.status or p.grade_value is distinct from excluded.grade_value;
  get diagnostics v_n = row_count;
  return v_n + v_removed;
end $$;
revoke all on function private.publish_grades(uuid) from public;
grant execute on function private.publish_grades(uuid) to authenticated;
create function public.publish_grades(p_assessment uuid) returns int language sql security invoker set search_path = '' as $$
  select private.publish_grades(p_assessment) $$;
revoke all on function public.publish_grades(uuid) from public, anon;
grant execute on function public.publish_grades(uuid) to authenticated;

-- não se encerra período com nota que o aluno ainda não recebeu (a média a revelaria)
create function private.require_published() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if new.status <> 'closed' then return new; end if;
  select count(*) into v_n
    from public.class_subjects cs
    join public.assessments a on a.class_subject_id = cs.id and a.status = 'active'
    join public.academic_periods ap on ap.id = a.period_id and new.period_id in (ap.id, ap.parent_id)
    join public.grades g on g.assessment_id = a.id
    join public.enrollments e on e.id = g.enrollment_id and e.enrollment_status = 'active'
    left join public.published_grades p on p.assessment_id = g.assessment_id and p.enrollment_id = g.enrollment_id
   where cs.class_id = new.class_id and g.status <> 'pending'
     and (p.assessment_id is null or p.status <> g.status or p.grade_value is distinct from g.grade_value);
  if v_n > 0 then raise exception 'não é possível encerrar: % nota(s) salva(s) e ainda não lançada(s)', v_n; end if;
  return new;
end $$;
revoke all on function private.require_published() from public;
create trigger require_published before insert or update on public.academic_closures for each row execute function private.require_published();
