-- Cadastro de um aluno a partir da lista da turma: matrícula automática (ano + sequência) e matrícula na turma, tudo ou nada.
create function public.import_student(p_actor uuid, p_aal text, p_institution uuid, p_user uuid, p_full_name text, p_class uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_year int; v_school_year uuid; v_reg text; v_student uuid;
begin
  perform private.assert_account_manager(p_actor, p_aal, p_institution, 'student');
  select y.year, y.id into v_year, v_school_year
    from public.classes c join public.school_years y on y.id = c.school_year_id
   where c.id = p_class and c.institution_id = p_institution and c.status = 'active';
  if not found then raise exception 'turma inválida'; end if;
  -- uma geração de matrícula por vez
  perform pg_advisory_xact_lock(hashtext('matricula:' || p_institution::text));
  select v_year::text || lpad((coalesce(max(substr(registration_number, 5)::int), 0) + 1)::text, 4, '0') into v_reg
    from public.students
   where institution_id = p_institution and registration_number ~ ('^' || v_year::text || '[0-9]{1,6}$');
  v_student := public.account_register(p_actor, p_aal, p_institution, p_user, 'student', p_full_name, null, v_reg, null);
  insert into public.enrollments (institution_id, student_id, class_id, school_year_id) values (p_institution, v_student, p_class, v_school_year);
  return v_reg;
end $$;

-- Só o Master exclui Administrador (assert_account_manager recusa os demais). O perfil fica, sem acesso,
-- para que a auditoria continue mostrando quem fez cada coisa.
create function public.remove_admin(p_actor uuid, p_aal text, p_institution uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_account_manager(p_actor, p_aal, p_institution, 'admin');
  if not exists (select 1 from public.memberships where user_id = p_user and institution_id = p_institution and role = 'admin') then
    raise exception 'conta inválida' using errcode = '42501';
  end if;
  perform set_config('app.actor_id', p_actor::text, true);
  delete from public.admin_permissions where user_id = p_user and institution_id = p_institution;
  delete from public.memberships where user_id = p_user and institution_id = p_institution;
  delete from public.profile_private where user_id = p_user;
  update public.profiles set account_status = 'blocked', hidden_at = now() where id = p_user;
end $$;

revoke all on function public.import_student(uuid,text,uuid,uuid,text,uuid), public.remove_admin(uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.import_student(uuid,text,uuid,uuid,text,uuid), public.remove_admin(uuid,text,uuid,uuid) to service_role;
