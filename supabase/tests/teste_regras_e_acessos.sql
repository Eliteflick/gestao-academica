-- Teste de ponta a ponta com dados fictícios. Tudo é desfeito no final:
-- o bloco termina com uma exceção que devolve o relatório e causa rollback.
do $test$
declare
  i1 uuid := gen_random_uuid(); i2 uuid := gen_random_uuid();
  um uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ut2 uuid := gen_random_uuid();
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sy uuid; rf uuid; rm uuid; s1 uuid; s2 uuid; ms1 uuid; ms2 uuid; b1 uuid; b2 uuid; b3 uuid; b4 uuid;
  cl uuid; cl2 uuid; sj uuid; sj2 uuid; cs uuid; cs2 uuid; t1 uuid; t2 uuid; sa uuid; sb uuid; sc uuid;
  ea uuid; eb uuid; ec uuid; a record; u uuid; rep text := ''; ok int := 0; bad int := 0; n int; v numeric; v2 numeric; st text; req uuid := gen_random_uuid();
  -- executa um comando como um usuário; devolve o erro ou null
  q text; err text;
begin
  create function pg_temp.run(p_uid uuid, p_sql text, p_aal text default 'aal1') returns text language plpgsql as $f$
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
    perform set_config('role', 'authenticated', true);
    begin execute p_sql; exception when others then
      perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); return sqlerrm; end;
    perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true);
    return null;
  end $f$;
  create function pg_temp.val(p_uid uuid, p_sql text, p_aal text default 'aal1') returns bigint language plpgsql as $f$
  declare r bigint;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
    perform set_config('role', 'authenticated', true);
    execute p_sql into r;
    perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true);
    return r;
  end $f$;
  create temp table checks (n serial, name text, passed boolean, detail text) on commit drop;

  foreach u in array array[um,ug,ut,ut2,ua,ub,uc,ux] loop
    insert into auth.users (id, email, encrypted_password) values (u, u || '@teste.invalid', 'x');
    insert into public.profiles (id, full_name, must_change_password) values (u, 'Ficticio ' || left(u::text,4), false);
  end loop;
  insert into public.institutions (id, name) values (i1, 'Escola Fictícia'), (i2, 'Outra Escola');
  insert into public.memberships (user_id, institution_id, role) values
    (um,i1,'master'),(ug,i1,'admin'),(ut,i1,'teacher'),(ut2,i1,'teacher'),(ua,i1,'student'),(ub,i1,'student'),(uc,i1,'student'),(ux,i2,'master');
  insert into public.school_years (institution_id, year, start_date, end_date) values (i1, 2027, '2027-02-01', '2027-12-15') returning id into sy;
  insert into public.academic_rules (institution_id, school_year_id, education_stage, status) values (i1, sy, 'fundamental', 'active') returning id into rf;
  insert into public.academic_rules (institution_id, school_year_id, education_stage, regime, assessments_per_period, status)
    values (i1, sy, 'medio', 'bimestral', 2, 'active') returning id into rm;
  insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence) values (i1,sy,rf,'1º semestre','semester',1) returning id into s1;
  insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence) values (i1,sy,rf,'2º semestre','semester',2) returning id into s2;
  insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence) values (i1,sy,rm,'1º semestre','semester',1) returning id into ms1;
  insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence) values (i1,sy,rm,'2º semestre','semester',2) returning id into ms2;
  insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence, parent_id) values (i1,sy,rm,'1º bimestre','bimester',1,ms1) returning id into b1;
  insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence, parent_id) values (i1,sy,rm,'2º bimestre','bimester',2,ms1) returning id into b2;
  insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence, parent_id) values (i1,sy,rm,'3º bimestre','bimester',3,ms2) returning id into b3;
  insert into public.academic_periods (institution_id, school_year_id, rule_id, name, kind, sequence, parent_id) values (i1,sy,rm,'4º bimestre','bimester',4,ms2) returning id into b4;
  insert into public.classes (institution_id, school_year_id, name, education_stage, grade_level, shift) values (i1,sy,'9A','fundamental',9,'manha') returning id into cl;
  insert into public.classes (institution_id, school_year_id, name, education_stage, grade_level, shift) values (i1,sy,'1A','medio',1,'manha') returning id into cl2;
  insert into public.subjects (institution_id, name, code, education_stage) values (i1,'Matemática','MAT-F','fundamental') returning id into sj;
  insert into public.subjects (institution_id, name, code, education_stage) values (i1,'Física','FIS-M','medio') returning id into sj2;
  insert into public.class_subjects (institution_id, class_id, subject_id, school_year_id) values (i1,cl,sj,sy) returning id into cs;
  insert into public.class_subjects (institution_id, class_id, subject_id, school_year_id) values (i1,cl2,sj2,sy) returning id into cs2;
  insert into public.teachers (profile_id, institution_id) values (ut,i1) returning id into t1;
  insert into public.teachers (profile_id, institution_id) values (ut2,i1) returning id into t2;
  insert into public.teacher_assignments (institution_id, teacher_id, class_subject_id, starts_on) values (i1,t1,cs,current_date),(i1,t2,cs2,current_date);
  insert into public.students (profile_id, institution_id, registration_number) values (ua,i1,'2027001') returning id into sa;
  insert into public.students (profile_id, institution_id, registration_number) values (ub,i1,'2027002') returning id into sb;
  insert into public.students (profile_id, institution_id, registration_number) values (uc,i1,'2027003') returning id into sc;
  insert into public.enrollments (institution_id, student_id, class_id, school_year_id) values (i1,sa,cl,sy) returning id into ea;
  insert into public.enrollments (institution_id, student_id, class_id, school_year_id) values (i1,sb,cl,sy) returning id into eb;
  insert into public.enrollments (institution_id, student_id, class_id, school_year_id) values (i1,sc,cl2,sy) returning id into ec;

  err := pg_temp.run(um, format('select public.generate_assessments(%L)', cs), 'aal2');
  err := coalesce(err, pg_temp.run(um, format('select public.generate_assessments(%L)', cs2), 'aal2'));
  insert into checks(name,passed,detail) values ('gera avaliações (6 no semestral, 8 no bimestral)',
    err is null and (select count(*) from assessments where class_subject_id = cs) = 6 and (select count(*) from assessments where class_subject_id = cs2) = 8, err);

  -- validações de lançamento
  select id into a from assessments where class_subject_id = cs and period_id = s1 and name = 'Avaliação 1';
  q := 'select public.save_grades(%L, %L::jsonb)';
  err := pg_temp.run(ut, format(q, a.id, json_build_array(json_build_object('enrollment_id',ea,'grade_value',10.5))));
  insert into checks(name,passed,detail) values ('nota acima do máximo é recusada', err like '%fora do intervalo%', err);
  err := pg_temp.run(ut, format(q, a.id, json_build_array(json_build_object('enrollment_id',ea,'grade_value',-1))));
  insert into checks(name,passed,detail) values ('nota negativa é recusada', err like '%fora do intervalo%', err);
  err := pg_temp.run(ut2, format(q, a.id, json_build_array(json_build_object('enrollment_id',ea,'grade_value',5))));
  insert into checks(name,passed,detail) values ('professor de outra turma não lança nota', err like '%sem permissão%', err);
  err := pg_temp.run(ua, format(q, a.id, json_build_array(json_build_object('enrollment_id',ea,'grade_value',10))));
  insert into checks(name,passed,detail) values ('aluno não lança nota pela função', err like '%sem permissão%', err);
  err := pg_temp.run(ua, format('insert into public.grades (institution_id,assessment_id,enrollment_id,grade_value,status,entered_by) values (%L,%L,%L,10,''graded'',%L)', i1,a.id,ea,ua));
  insert into checks(name,passed,detail) values ('aluno não grava direto na tabela de notas', err like '%permission denied%', err);
  err := pg_temp.run(ug, format(q, a.id, json_build_array(json_build_object('enrollment_id',ea,'grade_value',5))), 'aal2');
  insert into checks(name,passed,detail) values ('administrador sem autorização não altera nota', err like '%sem permissão%', err);
  err := pg_temp.run(um, format(q, a.id, json_build_array(json_build_object('enrollment_id',ea,'grade_value',5))), 'aal2');
  insert into checks(name,passed,detail) values ('master sem justificativa não altera nota', err like '%justificativa%', err);

  -- semestre com pendência não encerra
  err := pg_temp.run(ut, format(q, a.id, json_build_array(json_build_object('enrollment_id',ea,'status','pending'))));
  insert into checks(name,passed,detail) values ('nota em branco fica nula, não zero', err is null and exists (select 1 from grades where enrollment_id = ea and grade_value is null and status='pending'), err);
  err := pg_temp.run(um, format('select public.close_period(%L,%L)', s1, cl), 'aal2');
  insert into checks(name,passed,detail) values ('não encerra com nota pendente', err like '%pendente%', err);

  -- aluno A: 5,8 5,9 5,9 e 6 6 6 | aluno B: 4 em tudo
  err := null;
  for a in select id, period_id, name from assessments where class_subject_id = cs order by period_id, name loop
    v := case when a.period_id = s2 then 6.0 when a.name = 'Avaliação 1' then 5.8 else 5.9 end;
    err := coalesce(err, pg_temp.run(ut, format(q, a.id, json_build_array(
      json_build_object('enrollment_id',ea,'grade_value',v,'version',(select version from grades where assessment_id=a.id and enrollment_id=ea)),
      json_build_object('enrollment_id',eb,'grade_value',4)))));
  end loop;
  insert into checks(name,passed,detail) values ('professor lança em lote na própria turma', err is null, err);

  select id into a from assessments where class_subject_id = cs and period_id = s1 and name = 'Avaliação 1';
  err := pg_temp.run(ut, format(q, a.id, json_build_array(json_build_object('enrollment_id',ea,'grade_value',9,'version',99))));
  insert into checks(name,passed,detail) values ('versão desatualizada gera conflito', err like '%conflito%', err);
  err := pg_temp.run(ut, format('select public.save_grades(%L, %L::jsonb, null, %L)', a.id, json_build_array(json_build_object('enrollment_id',eb,'grade_value',4,'version',1)), req));
  err := coalesce(err, pg_temp.run(ut, format('select public.save_grades(%L, %L::jsonb, null, %L)', a.id, json_build_array(json_build_object('enrollment_id',eb,'grade_value',4,'version',1)), req)));
  insert into checks(name,passed,detail) values ('reenvio do mesmo lote não duplica', err is null and (select count(*) from grades where assessment_id=a.id and enrollment_id=eb)=1, err);

  err := pg_temp.run(ut, format('select public.close_period(%L,%L)', s1, cl));
  insert into checks(name,passed,detail) values ('professor não encerra período', err like '%sem permissão%', err);
  err := pg_temp.run(um, format('select public.close_period(%L,%L)', s1, cl), 'aal2');
  select final_average into v from period_results where enrollment_id=ea and period_id=s1 and superseded_at is null;
  insert into checks(name,passed,detail) values ('1º semestre: (5,8+5,9+5,9)/3 = 5,9', err is null and v = 5.9, coalesce(err, v::text));
  err := pg_temp.run(ut, format(q, a.id, json_build_array(json_build_object('enrollment_id',ea,'grade_value',9,'version',1))));
  insert into checks(name,passed,detail) values ('período encerrado bloqueia lançamento', err like '%encerrado%', err);

  err := pg_temp.run(ut, format('select public.save_recovery(%L,%L,''semester'',%L,7)', eb, cs, s1));
  select average, final_average into v, v2 from period_results where enrollment_id=eb and period_id=s1 and superseded_at is null;
  insert into checks(name,passed,detail) values ('recuperação semestral: maior nota vale, original preservada',
    err is null and v = 4.0 and v2 = 7.0 and not exists (select 1 from grades where enrollment_id=eb and grade_value <> 4), coalesce(err, v||' / '||v2));

  err := pg_temp.run(um, format('select public.close_period(%L,%L)', s2, cl), 'aal2');
  select final_average, final_status into v, st from academic_results where enrollment_id=ea and superseded_at is null;
  insert into checks(name,passed,detail) values ('média final (5,9+6,0)/2 = 5,95 → 6,0 aprovado', err is null and v = 6.0 and st='approved', coalesce(err, v||' '||st));
  select final_average, final_status into v, st from academic_results where enrollment_id=eb and superseded_at is null;
  insert into checks(name,passed,detail) values ('aluno B: (7+4)/2 = 5,5 → em recuperação', v = 5.5 and st='recovery', v||' '||st);
  err := pg_temp.run(ut, format('select public.save_recovery(%L,%L,''final'',null,4)', eb, cs));
  select final_average, final_status into v, st from academic_results where enrollment_id=eb and superseded_at is null;
  insert into checks(name,passed,detail) values ('recuperação final (5,5+4)/2 → 4,8 reprovado', err is null and v = 4.8 and st='failed', coalesce(err, v||' '||st));
  err := pg_temp.run(ut, format('select public.save_recovery(%L,%L,''final'',null,5,''correção de digitação na prova'')', eb, cs));
  select final_average, final_status into v, st from academic_results where enrollment_id=eb and superseded_at is null;
  insert into checks(name,passed,detail) values ('correção da recuperação (5,5+5)/2 → 5,3 aprovado', err is null and v = 5.3 and st='approved', coalesce(err, v||' '||st));

  -- regime bimestral
  err := null;
  for a in select x.id, p.sequence, x.name from assessments x join academic_periods p on p.id=x.period_id where x.class_subject_id = cs2 loop
    v := case a.sequence when 1 then case a.name when 'Avaliação 1' then 5 else 6 end
                         when 2 then case a.name when 'Avaliação 1' then 6.5 else 7 end when 3 then 7 else 5 end;
    err := coalesce(err, pg_temp.run(ut2, format(q, a.id, json_build_array(json_build_object('enrollment_id',ec,'grade_value',v)))));
  end loop;
  insert into checks(name,passed,detail) values ('lançamento bimestral', err is null, err);
  err := pg_temp.run(um, format('select public.close_period(%L,%L)', ms1, cl2), 'aal2');
  insert into checks(name,passed,detail) values ('semestre exige bimestres encerrados', err like '%bimestres%', err);
  err := null;
  foreach u in array array[b1,b2,ms1,b3,b4,ms2] loop
    err := coalesce(err, pg_temp.run(um, format('select public.close_period(%L,%L)', u, cl2), 'aal2'));
  end loop;
  select final_average into v from period_results where enrollment_id=ec and period_id=ms1 and superseded_at is null;
  select final_average into v2 from academic_results where enrollment_id=ec and superseded_at is null;
  insert into checks(name,passed,detail) values ('bimestral: semestre 6,2 e final 6,1', err is null and v = 6.2 and v2 = 6.1, coalesce(err, v||' / '||v2));

  -- reabertura
  err := pg_temp.run(ug, format('select public.reopen_period(%L,%L,''tentativa indevida aqui'')', s2, cl), 'aal2');
  insert into checks(name,passed,detail) values ('administrador geral não reabre', err like '%Master%', err);
  err := pg_temp.run(um, format('select public.reopen_period(%L,%L,'''')', s2, cl), 'aal2');
  insert into checks(name,passed,detail) values ('reabrir exige justificativa', err like '%justificativa%', err);
  err := pg_temp.run(um, format('select public.reopen_period(%L,%L,''revisão solicitada pela coordenação'')', s2, cl), 'aal2');
  insert into checks(name,passed,detail) values ('master reabre; resultado antigo fica no histórico', err is null
    and not exists (select 1 from academic_results where enrollment_id=ea and superseded_at is null)
    and exists (select 1 from academic_results where enrollment_id=ea), err);
  err := pg_temp.run(um, format('update public.academic_rules set minimum_average = 5 where id = %L', rf), 'aal2');
  insert into checks(name,passed,detail) values ('regra já usada não pode ser alterada', err like '%nova versão%', err);

  -- leitura
  n := pg_temp.val(ua, 'select count(*) from public.grades');
  insert into checks(name,passed,detail) values ('aluno vê só as próprias notas', n = 6 and pg_temp.val(ua, format('select count(*) from public.grades where enrollment_id <> %L', ea)) = 0, n::text);
  insert into checks(name,passed,detail) values ('aluno vê só o próprio cadastro', pg_temp.val(ua,'select count(*) from public.students') = 1 and pg_temp.val(ua,'select count(*) from public.profiles') = 1, null);
  insert into checks(name,passed,detail) values ('professor não vê turma alheia', pg_temp.val(ut, format('select count(*) from public.grades where enrollment_id = %L', ec)) = 0, null);
  insert into checks(name,passed,detail) values ('outra instituição não vê nada', pg_temp.val(ux,'select count(*) from public.students','aal2') = 0 and pg_temp.val(ux,'select count(*) from public.grades','aal2') = 0, null);
  insert into checks(name,passed,detail) values ('administrador sem 2º fator não vê dados', pg_temp.val(um,'select count(*) from public.students') = 0 and pg_temp.val(um,'select count(*) from public.students','aal2') = 3, null);
  err := pg_temp.run(ua, format('update public.memberships set role = ''master'' where user_id = %L', ua));
  insert into checks(name,passed,detail) values ('usuário não muda o próprio papel', err like '%permission denied%', err);
  err := pg_temp.run(ug, format('insert into public.admin_permissions values (%L,%L,''edit_grades'')', ug, i1), 'aal2');
  insert into checks(name,passed,detail) values ('administrador não eleva o próprio nível', err like '%row-level security%', err);
  update profiles set account_status='blocked' where id = ua;
  insert into checks(name,passed,detail) values ('conta bloqueada não lê notas', pg_temp.val(ua,'select count(*) from public.grades') = 0, null);
  update profiles set account_status='active', must_change_password = true where id = ua;
  insert into checks(name,passed,detail) values ('primeiro acesso: sem trocar a senha não lê notas', pg_temp.val(ua,'select count(*) from public.grades') = 0, null);
  begin
    insert into enrollments (institution_id, student_id, class_id, school_year_id, enrollment_status) values (i2, sa, cl, sy, 'cancelled');
    insert into checks(name,passed) values ('vínculo entre instituições é impedido', false);
  exception when foreign_key_violation then insert into checks(name,passed) values ('vínculo entre instituições é impedido', true); end;

  -- anônimo e auditoria
  begin
    perform set_config('role','anon',true); perform count(*) from public.students; perform set_config('role','postgres',true);
    insert into checks(name,passed) values ('visitante sem login não lê alunos', false);
  exception when insufficient_privilege then
    insert into checks(name,passed) values ('visitante sem login não lê alunos', true);
  end;
  perform set_config('role','postgres',true);
  insert into checks(name,passed,detail) values ('auditoria registra quem e por quê', exists (select 1 from audit.log where table_name='academic_closures' and actor_id=um and justification like 'revisão%'), null);
  err := pg_temp.run(ua, format('select * from public.audit_search(%L)', i1));
  insert into checks(name,passed,detail) values ('aluno não consulta auditoria', err is not null, err);
  insert into checks(name,passed,detail) values ('professor vê apenas as próprias ações em notas',
    pg_temp.val(ut, format('select count(*) from public.audit_search(%L, null, null, 200) where actor_id <> %L or table_name not in (''grades'',''recovery_grades'')', i1, ut)) = 0
    and pg_temp.val(ut, format('select count(*) from public.audit_search(%L)', i1)) > 0, null);
  begin
    delete from audit.log;
    insert into checks(name,passed) values ('auditoria não pode ser apagada', false);
  exception when others then insert into checks(name,passed) values ('auditoria não pode ser apagada', sqlerrm like '%não podem%'); end;
  insert into checks(name,passed,detail) values ('nenhuma tabela exposta sem RLS',
    not exists (select 1 from pg_tables where schemaname='public' and not rowsecurity), null);

  select count(*) filter (where passed), count(*) filter (where passed is not true),
         coalesce(string_agg(case when passed is not true then format('FALHOU %s. %s [%s]', checks.n, name, detail) end, E'\n'), '')
    into ok, bad, rep from checks;
  raise exception E'RELATORIO: % passaram, % falharam\n%', ok, bad, rep;
end $test$;
