-- professor precisa ver o nome dos alunos das próprias turmas
create function private.teaches_profile(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.students s where s.profile_id = p_user and private.teaches_student(s.id)) $$;
revoke all on function private.teaches_profile(uuid) from public;
grant execute on function private.teaches_profile(uuid) to authenticated;
alter policy sel on public.profiles using (id = (select auth.uid()) or private.staff_of_user(id) or private.teaches_profile(id));

-- dados mínimos da regra da turma para destacar notas na tela (o aluno não lê a tabela de regras)
create function private.class_rule(p_class uuid)
returns table (minimum_average numeric, maximum_grade numeric, decimal_places int, regime text)
language sql stable security definer set search_path = '' as $$
  select r.minimum_average, r.maximum_grade, r.decimal_places, r.regime
  from public.classes c
  join public.academic_rules r on r.school_year_id = c.school_year_id and r.education_stage = c.education_stage and r.status = 'active'
  where c.id = p_class and (private.is_staff(c.institution_id) or private.teaches_class(c.id) or private.in_own_class(c.id)) $$;
revoke all on function private.class_rule(uuid) from public;
grant execute on function private.class_rule(uuid) to authenticated;
create function public.class_rule(p_class uuid)
returns table (minimum_average numeric, maximum_grade numeric, decimal_places int, regime text)
language sql stable security invoker set search_path = '' as $$ select * from private.class_rule(p_class) $$;
revoke all on function public.class_rule(uuid) from public, anon;
grant execute on function public.class_rule(uuid) to authenticated;
