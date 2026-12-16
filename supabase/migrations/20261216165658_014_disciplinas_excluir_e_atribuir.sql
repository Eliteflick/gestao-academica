-- Excluir disciplina: só sem notas, recuperações ou médias, para não sumir com histórico de aluno.
create function private.delete_subject(p_subject uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_inst uuid; v_cs uuid[];
begin
  select institution_id into v_inst from public.subjects where id = p_subject;
  if v_inst is null or not coalesce(private.is_staff(v_inst), false) then
    raise exception 'sem permissão para excluir esta disciplina' using errcode = '42501';
  end if;
  perform private.lock_class(class_id) from public.class_subjects where subject_id = p_subject order by class_id;
  select coalesce(array_agg(id), '{}') into v_cs from public.class_subjects where subject_id = p_subject;
  if exists (select 1 from public.grades g join public.assessments a on a.id = g.assessment_id where a.class_subject_id = any(v_cs) and g.status <> 'pending')
     or exists (select 1 from public.published_grades g join public.assessments a on a.id = g.assessment_id where a.class_subject_id = any(v_cs))
     or exists (select 1 from public.recovery_grades where class_subject_id = any(v_cs))
     or exists (select 1 from public.period_results where class_subject_id = any(v_cs))
     or exists (select 1 from public.academic_results where class_subject_id = any(v_cs)) then
    raise exception 'disciplina com notas';
  end if;
  delete from public.grades g using public.assessments a where a.id = g.assessment_id and a.class_subject_id = any(v_cs);
  delete from public.teacher_assignments where class_subject_id = any(v_cs);
  delete from public.assessments where class_subject_id = any(v_cs);
  delete from public.class_subjects where subject_id = p_subject;
  delete from public.subjects where id = p_subject;
end $$;

-- Define em quais turmas ativas o professor leciona a disciplina. Inclui a disciplina na turma se faltar.
create function private.set_subject_teacher(p_subject uuid, p_teacher uuid, p_classes uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.subjects; c public.classes; v_cs uuid;
begin
  select * into s from public.subjects where id = p_subject and status = 'active';
  if s.id is null or not coalesce(private.is_staff(s.institution_id), false) then
    raise exception 'sem permissão para atribuir esta disciplina' using errcode = '42501';
  end if;
  if not exists (select 1 from public.teachers where id = p_teacher and institution_id = s.institution_id and status = 'active') then
    raise exception 'professor inválido';
  end if;
  if exists (select 1 from unnest(p_classes) x where not exists (select 1 from public.classes k
      where k.id = x and k.institution_id = s.institution_id and k.status = 'active' and k.education_stage = s.education_stage)) then
    raise exception 'turma inválida';
  end if;

  -- turmas desmarcadas: o vínculo deste professor é encerrado, não apagado
  update public.teacher_assignments t set status = 'inactive', ends_on = greatest(current_date, t.starts_on)
    from public.class_subjects cs join public.classes k on k.id = cs.class_id
   where t.class_subject_id = cs.id and cs.subject_id = s.id and t.teacher_id = p_teacher and t.status = 'active'
     and k.status = 'active' and not (k.id = any(p_classes));

  for c in select * from public.classes where id = any(p_classes) order by id loop
    select id into v_cs from public.class_subjects where class_id = c.id and subject_id = s.id;
    if v_cs is null then
      insert into public.class_subjects (institution_id, class_id, subject_id, school_year_id)
      values (s.institution_id, c.id, s.id, c.school_year_id) returning id into v_cs;
    end if;
    perform private.generate_assessments(v_cs);
    update public.teacher_assignments set status = 'inactive', ends_on = greatest(current_date, starts_on)
     where class_subject_id = v_cs and status = 'active' and teacher_id <> p_teacher;
    insert into public.teacher_assignments (institution_id, teacher_id, class_subject_id)
    select s.institution_id, p_teacher, v_cs
     where not exists (select 1 from public.teacher_assignments where class_subject_id = v_cs and teacher_id = p_teacher and status = 'active');
  end loop;
end $$;

revoke all on function private.delete_subject(uuid), private.set_subject_teacher(uuid,uuid,uuid[]) from public;
grant execute on function private.delete_subject(uuid), private.set_subject_teacher(uuid,uuid,uuid[]) to authenticated;
create function public.delete_subject(p_subject uuid) returns void language sql security invoker set search_path = '' as $$
  select private.delete_subject(p_subject) $$;
create function public.set_subject_teacher(p_subject uuid, p_teacher uuid, p_classes uuid[]) returns void language sql security invoker set search_path = '' as $$
  select private.set_subject_teacher(p_subject, p_teacher, p_classes) $$;
revoke all on function public.delete_subject(uuid), public.set_subject_teacher(uuid,uuid,uuid[]) from public, anon;
grant execute on function public.delete_subject(uuid), public.set_subject_teacher(uuid,uuid,uuid[]) to authenticated;
