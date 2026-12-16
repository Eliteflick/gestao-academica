-- Excluir turma. Sem nenhum registro acadêmico, a turma é apagada; com notas, médias ou encerramentos,
-- ela é arquivada (some das telas) para que o histórico não se perca.
alter table public.classes drop constraint classes_school_year_id_name_shift_key;
create unique index classes_school_year_id_name_shift_key on public.classes (school_year_id, name, shift) where status = 'active';

create function private.delete_class(p_class uuid) returns text language plpgsql security definer set search_path = '' as $$
declare v_inst uuid; v_subjects uuid[]; v_enrollments uuid[];
begin
  select institution_id into v_inst from public.classes where id = p_class and status = 'active';
  if v_inst is null or not coalesce(private.is_staff(v_inst), false) then
    raise exception 'sem permissão para excluir esta turma' using errcode = '42501';
  end if;
  perform private.lock_class(p_class);
  select coalesce(array_agg(id), '{}') into v_subjects from public.class_subjects where class_id = p_class;
  select coalesce(array_agg(id), '{}') into v_enrollments from public.enrollments where class_id = p_class;

  if exists (select 1 from public.grades g join public.assessments a on a.id = g.assessment_id where a.class_subject_id = any(v_subjects))
     or exists (select 1 from public.published_grades g join public.assessments a on a.id = g.assessment_id where a.class_subject_id = any(v_subjects))
     or exists (select 1 from public.recovery_grades where class_subject_id = any(v_subjects) or enrollment_id = any(v_enrollments))
     or exists (select 1 from public.period_results where class_subject_id = any(v_subjects) or enrollment_id = any(v_enrollments))
     or exists (select 1 from public.academic_results where class_subject_id = any(v_subjects) or enrollment_id = any(v_enrollments))
     or exists (select 1 from public.academic_closures where class_id = p_class) then
    update public.enrollments set enrollment_status = 'cancelled' where class_id = p_class and enrollment_status = 'active';
    update public.teacher_assignments set status = 'inactive', ends_on = greatest(current_date, starts_on) where class_subject_id = any(v_subjects) and status = 'active';
    update public.classes set status = 'inactive' where id = p_class;
    return 'arquivada';
  end if;

  delete from public.teacher_assignments where class_subject_id = any(v_subjects);
  delete from public.assessments where class_subject_id = any(v_subjects);
  delete from public.class_subjects where class_id = p_class;
  delete from public.enrollment_placements where class_id = p_class or enrollment_id = any(v_enrollments);
  delete from public.enrollments where class_id = p_class;
  delete from public.classes where id = p_class;
  return 'excluida';
end $$;
revoke all on function private.delete_class(uuid) from public;
grant execute on function private.delete_class(uuid) to authenticated;
create function public.delete_class(p_class uuid) returns text language sql security invoker set search_path = '' as $$
  select private.delete_class(p_class) $$;
revoke all on function public.delete_class(uuid) from public, anon;
grant execute on function public.delete_class(uuid) to authenticated;

-- auditoria filtrada por período (datas no horário de Brasília)
drop function public.audit_search(uuid,text,text,int,int);
drop function private.audit_search(uuid,text,text,int,int);
create function private.audit_search(p_institution uuid, p_table text, p_record text, p_limit int, p_offset int, p_from date, p_to date)
returns setof audit.log language plpgsql stable security definer set search_path = '' as $$
declare r text := private.role_in(p_institution); me uuid := auth.uid();
begin
  if r is null or r = 'student' then raise exception 'sem permissão para consultar a auditoria' using errcode = '42501'; end if;
  return query select l.* from audit.log l
   where l.institution_id = p_institution
     and (p_table is null or l.table_name = p_table) and (p_record is null or l.record_id = p_record)
     and (p_from is null or l.occurred_at >= (p_from::timestamp at time zone 'America/Sao_Paulo'))
     and (p_to is null or l.occurred_at < ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo'))
     and (r = 'master'
          or (r = 'admin' and l.table_name in ('students','classes','enrollments','assessments','grades','recovery_grades','period_results','academic_results','academic_closures'))
          or (r = 'teacher' and l.actor_id = me and l.table_name in ('grades','recovery_grades')))
   order by l.id desc limit least(coalesce(p_limit,50), 200) offset greatest(coalesce(p_offset,0), 0);
end $$;
revoke all on function private.audit_search(uuid,text,text,int,int,date,date) from public;
grant execute on function private.audit_search(uuid,text,text,int,int,date,date) to authenticated;
create function public.audit_search(p_institution uuid, p_table text default null, p_record text default null, p_limit int default 50, p_offset int default 0, p_from date default null, p_to date default null)
returns setof audit.log language sql stable security invoker set search_path = '' as $$
  select * from private.audit_search(p_institution, p_table, p_record, p_limit, p_offset, p_from, p_to) $$;
revoke all on function public.audit_search(uuid,text,text,int,int,date,date) from public, anon;
grant execute on function public.audit_search(uuid,text,text,int,int,date,date) to authenticated;
