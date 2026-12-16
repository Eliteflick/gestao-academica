-- Excluir aluno (Master e Administrador). Sem notas nem médias, tudo é apagado. Com histórico, o acesso
-- é removido e o aluno some das telas, mas os registros acadêmicos são guardados.
create function public.remove_student(p_actor uuid, p_aal text, p_institution uuid, p_user uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_student uuid; v_enr uuid[];
begin
  perform private.assert_account_manager(p_actor, p_aal, p_institution, 'student');
  select s.id into v_student from public.students s join public.memberships m on m.user_id = s.profile_id and m.institution_id = s.institution_id
   where s.profile_id = p_user and s.institution_id = p_institution and m.role = 'student';
  if v_student is null then raise exception 'conta inválida' using errcode = '42501'; end if;
  perform set_config('app.actor_id', p_actor::text, true);
  perform private.lock_class(class_id) from public.enrollments where student_id = v_student order by class_id;
  select coalesce(array_agg(id), '{}') into v_enr from public.enrollments where student_id = v_student;

  delete from public.profile_private where user_id = p_user;
  delete from public.staff_notes where user_id = p_user;
  delete from public.notifications where user_id = p_user;
  delete from public.password_reset_logs where user_id = p_user;
  delete from public.memberships where user_id = p_user and institution_id = p_institution;

  if exists (select 1 from public.grades where enrollment_id = any(v_enr) and status <> 'pending')
     or exists (select 1 from public.published_grades where enrollment_id = any(v_enr))
     or exists (select 1 from public.recovery_grades where enrollment_id = any(v_enr))
     or exists (select 1 from public.period_results where enrollment_id = any(v_enr))
     or exists (select 1 from public.academic_results where enrollment_id = any(v_enr))
     or exists (select 1 from public.data_subject_requests where requester_id = p_user) then
    update public.enrollments set enrollment_status = 'cancelled' where student_id = v_student and enrollment_status = 'active';
    update public.students set status = 'inactive' where id = v_student;
    update public.profiles set account_status = 'blocked', hidden_at = now() where id = p_user;
    return 'arquivado';
  end if;

  delete from public.grades where enrollment_id = any(v_enr);
  delete from public.enrollment_placements where enrollment_id = any(v_enr);
  delete from public.enrollments where student_id = v_student;
  delete from public.student_private where student_id = v_student;
  delete from public.students where id = v_student;
  delete from public.profiles where id = p_user;
  return 'excluido';
end $$;
revoke all on function public.remove_student(uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.remove_student(uuid,text,uuid,uuid) to service_role;
