-- data de criação exibida e corrigível pela equipe (created_at continua sendo o registro técnico)
alter table public.classes add column created_on date;
update public.classes set created_on = (created_at at time zone 'America/Sao_Paulo')::date;
alter table public.classes alter column created_on set default ((now() at time zone 'America/Sao_Paulo')::date);
alter table public.classes alter column created_on set not null;

-- Nova turma com o ano digitado. Um ano letivo novo recebe cópia da regra e dos períodos mais recentes.
create function private.create_class(p_year int, p_name text, p_grade int, p_shift text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_inst uuid; v_now int := extract(year from now() at time zone 'America/Sao_Paulo');
  v_year uuid; v_rule public.academic_rules; v_new uuid; v_class uuid; p record; v_id uuid;
begin
  select institution_id into v_inst from public.memberships where user_id = (select auth.uid()) limit 1;
  if v_inst is null or not coalesce(private.is_staff(v_inst), false) then
    raise exception 'sem permissão para criar turma' using errcode = '42501';
  end if;
  if p_year is null or p_year < v_now or p_year > v_now + 5 then
    raise exception 'Ano inválido' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_inst::text || ':' || p_year, 0));
  select id into v_year from public.school_years where institution_id = v_inst and year = p_year;
  if v_year is null then
    insert into public.school_years (institution_id, year, start_date, end_date)
    values (v_inst, p_year, make_date(p_year, 1, 1), make_date(p_year, 12, 31)) returning id into v_year;
  end if;

  if not exists (select 1 from public.academic_rules where school_year_id = v_year and education_stage = 'fundamental' and status = 'active') then
    select r.* into v_rule from public.academic_rules r join public.school_years y on y.id = r.school_year_id
     where r.institution_id = v_inst and r.education_stage = 'fundamental' and r.status = 'active'
     order by y.year desc limit 1;
    if v_rule.id is null then raise exception 'não há regra acadêmica para copiar'; end if;
    insert into public.academic_rules (institution_id, school_year_id, education_stage, version, regime, minimum_average, minimum_grade,
      maximum_grade, decimal_places, assessments_per_period, semester_recovery, final_recovery_minimum, status)
    values (v_inst, v_year, 'fundamental',
      (select coalesce(max(version), 0) + 1 from public.academic_rules where school_year_id = v_year and education_stage = 'fundamental'),
      v_rule.regime, v_rule.minimum_average, v_rule.minimum_grade, v_rule.maximum_grade, v_rule.decimal_places,
      v_rule.assessments_per_period, v_rule.semester_recovery, v_rule.final_recovery_minimum, 'active')
    returning id into v_new;
    -- semestres primeiro, depois os bimestres ligados a eles
    for p in select * from public.academic_periods where rule_id = v_rule.id and kind = 'semester' order by sequence loop
      insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence)
      values (v_inst, v_year, v_new, p.name, p.kind, p.sequence) returning id into v_id;
      insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence, parent_id)
      select v_inst, v_year, v_new, b.name, b.kind, b.sequence, v_id from public.academic_periods b where b.parent_id = p.id;
    end loop;
  end if;

  insert into public.classes (institution_id, school_year_id, name, education_stage, grade_level, shift)
  values (v_inst, v_year, trim(p_name), 'fundamental', p_grade, p_shift) returning id into v_class;
  return v_class;
end $$;
revoke all on function private.create_class(int,text,int,text) from public;
grant execute on function private.create_class(int,text,int,text) to authenticated;

create function public.create_class(p_year int, p_name text, p_grade int, p_shift text) returns uuid
language sql security invoker set search_path = '' as $$ select private.create_class(p_year, p_name, p_grade, p_shift) $$;
revoke all on function public.create_class(int,text,int,text) from public, anon;
grant execute on function public.create_class(int,text,int,text) to authenticated;
