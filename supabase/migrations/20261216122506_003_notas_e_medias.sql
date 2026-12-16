create table private.requests (
  id uuid primary key, user_id uuid not null, result jsonb not null, created_at timestamptz not null default now()
);
alter table private.requests enable row level security;

create function private.lock_class(p_class uuid) returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(p_class::text, 0)) $$;

create function private.is_closed(p_period uuid, p_class uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.academic_closures ac
    join public.academic_periods p on p.id = p_period
    where ac.class_id = p_class and ac.status = 'closed' and ac.period_id in (p.id, p.parent_id)) $$;

-- ===== lançamento em lote: tudo ou nada =====
create function private.save_grades(p_assessment uuid, p_items jsonb, p_justification text, p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.assessments; cs public.class_subjects; g public.grades; it jsonb;
  v_role text; v_val numeric; v_status text; v_enr uuid; v_n int := 0; v_result jsonb;
  v_just text := nullif(trim(coalesce(p_justification,'')), '');
begin
  select * into a from public.assessments where id = p_assessment;
  if not found then raise exception 'avaliação não encontrada'; end if;
  select * into cs from public.class_subjects where id = a.class_subject_id;
  v_role := private.role_in(a.institution_id);
  if not coalesce((v_role = 'teacher' and private.teaches(cs.id))
      or (v_role in ('master','admin') and private.has_perm(a.institution_id, 'edit_grades')), false) then
    raise exception 'sem permissão para lançar notas nesta turma/disciplina' using errcode = '42501';
  end if;
  if v_role in ('master','admin') and coalesce(length(v_just),0) < 10 then
    raise exception 'justificativa obrigatória (mínimo 10 caracteres)';
  end if;
  if p_request is not null then
    select result into v_result from private.requests where id = p_request and user_id = auth.uid();
    if found then return v_result; end if;
  end if;
  perform private.lock_class(cs.class_id);
  if a.status <> 'active' then raise exception 'avaliação cancelada'; end if;
  if private.is_closed(a.period_id, cs.class_id) then raise exception 'período encerrado: reabertura necessária'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then
    raise exception 'lote deve ter de 1 a 200 notas';
  end if;
  perform set_config('app.justification', coalesce(v_just,''), true);

  for it in select value from jsonb_array_elements(p_items) loop
    v_enr := (it->>'enrollment_id')::uuid;
    v_status := coalesce(it->>'status', 'graded');
    v_val := (it->>'grade_value')::numeric;  -- vazio permanece nulo, nunca zero
    if not exists (select 1 from public.enrollments e where e.id = v_enr and e.class_id = cs.class_id and e.enrollment_status = 'active') then
      raise exception 'matrícula % não está ativa nesta turma', v_enr;
    end if;
    if v_status = 'graded' and v_val is null then raise exception 'nota lançada sem valor'; end if;
    if v_status <> 'graded' and v_val is not null then raise exception 'nota pendente ou dispensada não pode ter valor'; end if;
    if v_status = 'excused' and v_role = 'teacher' then raise exception 'somente a administração pode dispensar avaliação' using errcode = '42501'; end if;
    if v_val is not null and (v_val < 0 or v_val > a.maximum_grade) then
      raise exception 'nota % fora do intervalo 0 a %', v_val, a.maximum_grade;
    end if;
    if v_val is not null and v_val <> round(v_val, 3) then raise exception 'máximo de 3 casas decimais'; end if;

    select * into g from public.grades where assessment_id = a.id and enrollment_id = v_enr for update;
    if not found then
      if it->>'version' is not null then raise exception 'conflito: a nota foi alterada por outra pessoa'; end if;
      insert into public.grades (institution_id, assessment_id, enrollment_id, grade_value, status, entered_by)
      values (a.institution_id, a.id, v_enr, v_val, v_status, auth.uid());
    else
      if (it->>'version')::int is distinct from g.version then raise exception 'conflito: a nota foi alterada por outra pessoa'; end if;
      if g.grade_value is not distinct from v_val and g.status = v_status then continue; end if;
      update public.grades set grade_value = v_val, status = v_status, entered_by = auth.uid(), version = g.version + 1 where id = g.id;
    end if;
    v_n := v_n + 1;
  end loop;

  v_result := jsonb_build_object('saved', v_n);
  if p_request is not null then insert into private.requests (id, user_id, result) values (p_request, auth.uid(), v_result); end if;
  return v_result;
end $$;

-- ===== média anual (só existe com todos os semestres encerrados) =====
create function private.compute_annual(p_class uuid, p_rule uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r public.academic_rules; x record; v_total int; v_annual numeric; v_final numeric; v_rec numeric; v_status text;
begin
  select * into r from public.academic_rules where id = p_rule;
  select count(*) into v_total from public.academic_periods where rule_id = p_rule and kind = 'semester';
  for x in
    select e.id enrollment_id, cs.id cs_id, cs.school_year_id, round(avg(pr.final_average), r.decimal_places) annual, count(*) n,
           jsonb_agg(jsonb_build_object('period', p.name, 'average', pr.final_average) order by p.sequence) inputs
    from public.enrollments e
    join public.class_subjects cs on cs.class_id = e.class_id
    join public.period_results pr on pr.enrollment_id = e.id and pr.class_subject_id = cs.id and pr.superseded_at is null and pr.rule_id = p_rule
    join public.academic_periods p on p.id = pr.period_id and p.kind = 'semester'
    where e.class_id = p_class and e.enrollment_status = 'active'
    group by e.id, cs.id, cs.school_year_id
  loop
    continue when x.n <> v_total;
    v_annual := x.annual;
    select grade_value into v_rec from public.recovery_grades
      where enrollment_id = x.enrollment_id and class_subject_id = x.cs_id and recovery_type = 'final';
    if v_annual >= r.minimum_average then
      v_status := 'approved'; v_final := v_annual; v_rec := null;
    elsif v_rec is null then
      v_status := 'recovery'; v_final := v_annual;
    else
      v_final := round((v_annual + v_rec) / 2, r.decimal_places);
      v_status := case when v_final >= r.final_recovery_minimum then 'approved' else 'failed' end;
    end if;
    update public.academic_results set superseded_at = now()
      where enrollment_id = x.enrollment_id and class_subject_id = x.cs_id and superseded_at is null;
    insert into public.academic_results (institution_id, enrollment_id, class_subject_id, school_year_id, rule_id,
      annual_average, recovery_grade, final_average, final_status, inputs)
    values (r.institution_id, x.enrollment_id, x.cs_id, x.school_year_id, r.id, v_annual, v_rec, v_final, v_status,
      jsonb_build_object('semesters', x.inputs, 'minimum', r.minimum_average, 'decimals', r.decimal_places));
  end loop;
end $$;

-- ===== encerramento de bimestre ou semestre =====
create function private.close_period(p_period uuid, p_class uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.academic_periods; c public.classes; r public.academic_rules; v_children int; v_bad int; v_rows int;
begin
  select * into p from public.academic_periods where id = p_period;
  select * into c from public.classes where id = p_class;
  if p.id is null or c.id is null or p.institution_id <> c.institution_id then raise exception 'período ou turma inválidos'; end if;
  if not private.has_perm(c.institution_id, 'close_periods') then raise exception 'sem permissão para encerrar períodos' using errcode = '42501'; end if;
  select * into r from public.academic_rules where id = p.rule_id;
  if p.school_year_id <> c.school_year_id or r.education_stage <> c.education_stage then raise exception 'período não pertence a esta turma'; end if;
  perform private.lock_class(c.id);
  if private.is_closed(p.id, c.id) then raise exception 'período já encerrado'; end if;
  if not exists (select 1 from public.class_subjects where class_id = c.id)
     or not exists (select 1 from public.enrollments where class_id = c.id and enrollment_status = 'active') then
    raise exception 'turma sem disciplinas ou sem alunos ativos';
  end if;
  select count(*) into v_children from public.academic_periods where parent_id = p.id;
  if r.regime = 'bimestral' and p.kind = 'semester' and v_children = 0 then raise exception 'semestre sem bimestres cadastrados'; end if;

  if v_children = 0 then
    select count(*) into v_bad from public.class_subjects cs where cs.class_id = c.id
      and (select count(*) from public.assessments a where a.class_subject_id = cs.id and a.period_id = p.id and a.status = 'active' and a.required) < r.assessments_per_period;
    if v_bad > 0 then raise exception '% disciplina(s) com menos avaliações que o exigido pela regra', v_bad; end if;
    select count(*) into v_bad
      from public.enrollments e
      join public.class_subjects cs on cs.class_id = e.class_id
      join public.assessments a on a.class_subject_id = cs.id and a.period_id = p.id and a.status = 'active' and a.required
      left join public.grades g on g.assessment_id = a.id and g.enrollment_id = e.id
      where e.class_id = c.id and e.enrollment_status = 'active' and coalesce(g.status, 'pending') = 'pending';
    if v_bad > 0 then raise exception 'não é possível encerrar: % nota(s) obrigatória(s) pendente(s)', v_bad; end if;

    insert into public.period_results (institution_id, enrollment_id, class_subject_id, period_id, rule_id, average, recovery_grade, final_average, inputs)
    select c.institution_id, q.eid, q.csid, p.id, r.id, q.average, rg.grade_value,
           case when r.semester_recovery = 'maior' and rg.grade_value is not null
                then round(greatest(q.average, rg.grade_value), r.decimal_places) else q.average end,
           q.inputs
    from (
      select e.id eid, cs.id csid,
             round(sum(g.grade_value * r.maximum_grade / a.maximum_grade * a.weight) / sum(a.weight), r.decimal_places) average,
             jsonb_agg(jsonb_build_object('assessment', a.name, 'grade', g.grade_value, 'max', a.maximum_grade, 'weight', a.weight) order by a.name) inputs
      from public.enrollments e
      join public.class_subjects cs on cs.class_id = e.class_id
      join public.assessments a on a.class_subject_id = cs.id and a.period_id = p.id and a.status = 'active'
      join public.grades g on g.assessment_id = a.id and g.enrollment_id = e.id and g.status = 'graded'
      where e.class_id = c.id and e.enrollment_status = 'active'
      group by e.id, cs.id
    ) q
    left join public.recovery_grades rg on p.kind = 'semester' and rg.enrollment_id = q.eid and rg.class_subject_id = q.csid
      and rg.period_id = p.id and rg.recovery_type = 'semester';
  else
    if exists (select 1 from public.academic_periods ch where ch.parent_id = p.id and not exists
        (select 1 from public.academic_closures ac where ac.period_id = ch.id and ac.class_id = c.id and ac.status = 'closed')) then
      raise exception 'encerre os bimestres antes do semestre';
    end if;
    insert into public.period_results (institution_id, enrollment_id, class_subject_id, period_id, rule_id, average, recovery_grade, final_average, inputs)
    select c.institution_id, q.eid, q.csid, p.id, r.id, q.average, rg.grade_value,
           case when r.semester_recovery = 'maior' and rg.grade_value is not null
                then round(greatest(q.average, rg.grade_value), r.decimal_places) else q.average end,
           q.inputs
    from (
      select e.id eid, cs.id csid, round(avg(pr.final_average), r.decimal_places) average,
             jsonb_agg(jsonb_build_object('period', ch.name, 'average', pr.final_average) order by ch.sequence) inputs
      from public.enrollments e
      join public.class_subjects cs on cs.class_id = e.class_id
      join public.academic_periods ch on ch.parent_id = p.id
      join public.period_results pr on pr.period_id = ch.id and pr.enrollment_id = e.id and pr.class_subject_id = cs.id and pr.superseded_at is null
      where e.class_id = c.id and e.enrollment_status = 'active'
      group by e.id, cs.id
      having count(*) = v_children
    ) q
    left join public.recovery_grades rg on rg.enrollment_id = q.eid and rg.class_subject_id = q.csid and rg.period_id = p.id and rg.recovery_type = 'semester';
  end if;
  get diagnostics v_rows = row_count;

  -- nenhum aluno pode ficar sem média (ex.: todas as avaliações dispensadas)
  if v_rows <> (select count(*) from public.enrollments e join public.class_subjects cs on cs.class_id = e.class_id
                where e.class_id = c.id and e.enrollment_status = 'active') then
    raise exception 'há alunos sem nota suficiente para calcular a média';
  end if;

  insert into public.academic_closures (institution_id, period_id, class_id, closed_by) values (c.institution_id, p.id, c.id, auth.uid());
  if p.kind = 'semester' then perform private.compute_annual(c.id, r.id); end if;
  return jsonb_build_object('averages', v_rows);
end $$;

create function private.reopen_period(p_period uuid, p_class uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.classes; p public.academic_periods;
begin
  select * into c from public.classes where id = p_class;
  select * into p from public.academic_periods where id = p_period;
  if c.id is null or private.role_in(c.institution_id) is distinct from 'master' then
    raise exception 'somente o Administrador Master pode reabrir períodos' using errcode = '42501';
  end if;
  if coalesce(length(trim(p_reason)),0) < 10 then raise exception 'justificativa obrigatória (mínimo 10 caracteres)'; end if;
  perform private.lock_class(c.id);
  if p.parent_id is not null and private.is_closed(p.parent_id, c.id) then raise exception 'reabra primeiro o semestre'; end if;
  perform set_config('app.justification', trim(p_reason), true);
  update public.academic_closures set status = 'reopened', reopened_by = auth.uid(), reopened_at = now(), reopening_reason = trim(p_reason)
    where period_id = p_period and class_id = p_class and status = 'closed';
  if not found then raise exception 'período não está encerrado'; end if;
  update public.period_results pr set superseded_at = now() from public.class_subjects cs
    where cs.id = pr.class_subject_id and cs.class_id = p_class and pr.period_id = p_period and pr.superseded_at is null;
  update public.academic_results ar set superseded_at = now() from public.class_subjects cs
    where cs.id = ar.class_subject_id and cs.class_id = p_class and ar.superseded_at is null and ar.rule_id = p.rule_id;
end $$;

-- ===== recuperação: nunca sobrescreve as notas originais =====
create function private.save_recovery(p_enrollment uuid, p_cs uuid, p_type text, p_period uuid, p_value numeric, p_justification text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  cs public.class_subjects; r public.academic_rules; pr public.period_results; ar public.academic_results;
  v_role text; v_old public.recovery_grades; v_just text := nullif(trim(coalesce(p_justification,'')), '');
begin
  select * into cs from public.class_subjects where id = p_cs;
  if cs.id is null or not exists (select 1 from public.enrollments e where e.id = p_enrollment and e.class_id = cs.class_id and e.enrollment_status = 'active') then
    raise exception 'matrícula não está ativa nesta turma';
  end if;
  v_role := private.role_in(cs.institution_id);
  if not coalesce((v_role = 'teacher' and private.teaches(cs.id))
      or (v_role in ('master','admin') and private.has_perm(cs.institution_id, 'edit_grades')), false) then
    raise exception 'sem permissão para lançar recuperação' using errcode = '42501';
  end if;
  perform private.lock_class(cs.class_id);
  select * into v_old from public.recovery_grades where enrollment_id = p_enrollment and class_subject_id = p_cs
    and recovery_type = p_type and period_id is not distinct from p_period;
  if (v_role in ('master','admin') or v_old.id is not null) and coalesce(length(v_just),0) < 10 then
    raise exception 'justificativa obrigatória (mínimo 10 caracteres)';
  end if;

  if p_type = 'semester' then
    select * into pr from public.period_results where enrollment_id = p_enrollment and class_subject_id = p_cs
      and period_id = p_period and superseded_at is null;
    if pr.id is null or not exists (select 1 from public.academic_periods where id = p_period and kind = 'semester') then
      raise exception 'encerre o semestre antes de lançar a recuperação';
    end if;
    select * into r from public.academic_rules where id = pr.rule_id;
    if r.semester_recovery = 'nenhuma' then raise exception 'a regra não prevê recuperação semestral'; end if;
    if pr.average >= r.minimum_average then raise exception 'aluno atingiu a média: não há recuperação'; end if;
  elsif p_type = 'final' then
    select * into ar from public.academic_results where enrollment_id = p_enrollment and class_subject_id = p_cs and superseded_at is null;
    if ar.id is null then raise exception 'média anual ainda não calculada'; end if;
    select * into r from public.academic_rules where id = ar.rule_id;
    if ar.annual_average >= r.minimum_average then raise exception 'aluno atingiu a média: não há recuperação'; end if;
  else raise exception 'tipo de recuperação inválido';
  end if;
  if p_value is null or p_value < r.minimum_grade or p_value > r.maximum_grade or p_value <> round(p_value,3) then
    raise exception 'nota de recuperação inválida';
  end if;

  perform set_config('app.justification', coalesce(v_just,''), true);
  if v_old.id is null then
    insert into public.recovery_grades (institution_id, enrollment_id, class_subject_id, period_id, recovery_type, grade_value, entered_by)
    values (cs.institution_id, p_enrollment, p_cs, p_period, p_type, p_value, auth.uid());
  else
    update public.recovery_grades set grade_value = p_value, entered_by = auth.uid(), version = version + 1 where id = v_old.id;
  end if;

  if p_type = 'semester' then
    update public.period_results set superseded_at = now() where id = pr.id;
    insert into public.period_results (institution_id, enrollment_id, class_subject_id, period_id, rule_id, average, recovery_grade, final_average, inputs)
    values (pr.institution_id, pr.enrollment_id, pr.class_subject_id, pr.period_id, pr.rule_id, pr.average, p_value,
            round(greatest(pr.average, p_value), r.decimal_places), pr.inputs);
  end if;
  perform private.compute_annual(cs.class_id, r.id);
end $$;

create function private.generate_assessments(p_cs uuid) returns int language plpgsql security definer set search_path = '' as $$
declare cs public.class_subjects; v_n int;
begin
  select * into cs from public.class_subjects where id = p_cs;
  if cs.id is null or not private.is_staff(cs.institution_id) then raise exception 'sem permissão' using errcode = '42501'; end if;
  perform private.lock_class(cs.class_id);
  insert into public.assessments (institution_id, class_subject_id, period_id, name, maximum_grade)
  select cs.institution_id, cs.id, p.id, 'Avaliação ' || n, r.maximum_grade
  from public.classes c
  join public.academic_rules r on r.school_year_id = c.school_year_id and r.education_stage = c.education_stage and r.status = 'active'
  join public.academic_periods p on p.rule_id = r.id and p.kind = case r.regime when 'semestral' then 'semester' else 'bimester' end
  cross join lateral generate_series(1, r.assessments_per_period) n
  where c.id = cs.class_id and not exists (select 1 from public.assessments a where a.class_subject_id = cs.id and a.period_id = p.id and a.name = 'Avaliação ' || n);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ===== pontos de entrada da API =====
create function public.save_grades(p_assessment uuid, p_items jsonb, p_justification text default null, p_request uuid default null)
returns jsonb language sql security invoker set search_path = '' as $$ select private.save_grades(p_assessment, p_items, p_justification, p_request) $$;
create function public.close_period(p_period uuid, p_class uuid) returns jsonb language sql security invoker set search_path = '' as $$
  select private.close_period(p_period, p_class) $$;
create function public.reopen_period(p_period uuid, p_class uuid, p_reason text) returns void language sql security invoker set search_path = '' as $$
  select private.reopen_period(p_period, p_class, p_reason) $$;
create function public.save_recovery(p_enrollment uuid, p_class_subject uuid, p_type text, p_period uuid, p_value numeric, p_justification text default null)
returns void language sql security invoker set search_path = '' as $$ select private.save_recovery(p_enrollment, p_class_subject, p_type, p_period, p_value, p_justification) $$;
create function public.generate_assessments(p_class_subject uuid) returns int language sql security invoker set search_path = '' as $$
  select private.generate_assessments(p_class_subject) $$;

revoke all on all functions in schema private from public;
grant execute on function private.save_grades(uuid,jsonb,text,uuid), private.close_period(uuid,uuid), private.reopen_period(uuid,uuid,text),
  private.save_recovery(uuid,uuid,text,uuid,numeric,text), private.generate_assessments(uuid) to authenticated;
revoke all on function public.save_grades(uuid,jsonb,text,uuid), public.close_period(uuid,uuid), public.reopen_period(uuid,uuid,text),
  public.save_recovery(uuid,uuid,text,uuid,numeric,text), public.generate_assessments(uuid) from public, anon;
grant execute on function public.save_grades(uuid,jsonb,text,uuid), public.close_period(uuid,uuid), public.reopen_period(uuid,uuid,text),
  public.save_recovery(uuid,uuid,text,uuid,numeric,text), public.generate_assessments(uuid) to authenticated;
