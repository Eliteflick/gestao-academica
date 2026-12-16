create schema if not exists private;
create schema if not exists audit;

create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null, legal_name text, document_number text, address text, phone text, email text, logo_path text,
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null check (length(trim(full_name)) > 1),
  avatar_path text,
  account_status text not null default 'active' check (account_status in ('active','blocked')),
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.profile_private (
  user_id uuid primary key references public.profiles(id) on delete restrict,
  contact_email text, phone text,
  updated_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  role text not null check (role in ('master','admin','teacher','student')),
  created_at timestamptz not null default now(),
  unique (user_id, institution_id)
);

create table public.admin_permissions (
  user_id uuid not null references public.profiles(id) on delete restrict,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  permission text not null check (permission in ('edit_grades','close_periods','block_users','import_data')),
  created_at timestamptz not null default now(),
  primary key (user_id, institution_id, permission)
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete restrict,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  registration_number text not null,
  enrollment_date date not null default current_date,
  status text not null default 'active' check (status in ('active','inactive','transferred')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (institution_id, registration_number), unique (institution_id, profile_id), unique (id, institution_id)
);

create table public.student_private (
  student_id uuid primary key,
  institution_id uuid not null,
  birth_date date,
  updated_at timestamptz not null default now(),
  foreign key (student_id, institution_id) references public.students(id, institution_id) on delete restrict
);

create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete restrict,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  professional_information text,
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (institution_id, profile_id), unique (id, institution_id)
);

create table public.school_years (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  year int not null check (year between 2000 and 2100),
  start_date date not null, end_date date not null check (end_date > start_date),
  status text not null default 'planning' check (status in ('planning','active','finished')),
  created_at timestamptz not null default now(),
  unique (institution_id, year), unique (id, institution_id)
);

create table public.academic_rules (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  school_year_id uuid not null,
  education_stage text not null check (education_stage in ('fundamental','medio')),
  version int not null default 1,
  regime text not null default 'semestral' check (regime in ('semestral','bimestral')),
  minimum_average numeric(6,3) not null default 6,
  minimum_grade numeric(6,3) not null default 0,
  maximum_grade numeric(6,3) not null default 10,
  decimal_places int not null default 1 check (decimal_places between 0 and 3),
  assessments_per_period int not null default 3 check (assessments_per_period between 1 and 20),
  semester_recovery text not null default 'maior' check (semester_recovery in ('maior','nenhuma')),
  final_recovery_minimum numeric(6,3) not null default 5,
  status text not null default 'draft' check (status in ('draft','active','archived')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (maximum_grade > minimum_grade and minimum_average between minimum_grade and maximum_grade),
  foreign key (school_year_id, institution_id) references public.school_years(id, institution_id) on delete restrict,
  unique (school_year_id, education_stage, version), unique (id, institution_id)
);
create unique index academic_rules_one_active on public.academic_rules (school_year_id, education_stage) where status = 'active';

create table public.academic_periods (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  school_year_id uuid not null,
  rule_id uuid not null,
  name text not null,
  kind text not null check (kind in ('semester','bimester')),
  sequence int not null check (sequence > 0),
  parent_id uuid references public.academic_periods(id) on delete restrict,
  start_date date, end_date date,
  created_at timestamptz not null default now(),
  check ((kind = 'bimester') = (parent_id is not null)),
  foreign key (school_year_id, institution_id) references public.school_years(id, institution_id) on delete restrict,
  foreign key (rule_id, institution_id) references public.academic_rules(id, institution_id) on delete restrict,
  unique (rule_id, kind, sequence), unique (id, institution_id)
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  school_year_id uuid not null,
  name text not null,
  education_stage text not null check (education_stage in ('fundamental','medio')),
  grade_level int not null check (grade_level between 1 and 9),
  shift text not null check (shift in ('manha','tarde','noite','integral')),
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (school_year_id, institution_id) references public.school_years(id, institution_id) on delete restrict,
  unique (school_year_id, name, shift), unique (id, institution_id), unique (id, school_year_id)
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  name text not null, code text not null,
  education_stage text not null check (education_stage in ('fundamental','medio')),
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (institution_id, code), unique (id, institution_id)
);

create table public.class_subjects (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  class_id uuid not null,
  subject_id uuid not null,
  school_year_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (class_id, institution_id) references public.classes(id, institution_id) on delete restrict,
  foreign key (class_id, school_year_id) references public.classes(id, school_year_id) on delete restrict,
  foreign key (subject_id, institution_id) references public.subjects(id, institution_id) on delete restrict,
  unique (class_id, subject_id), unique (id, institution_id)
);

create table public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  teacher_id uuid not null,
  class_subject_id uuid not null,
  starts_on date not null default current_date, ends_on date check (ends_on >= starts_on),
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(),
  foreign key (teacher_id, institution_id) references public.teachers(id, institution_id) on delete restrict,
  foreign key (class_subject_id, institution_id) references public.class_subjects(id, institution_id) on delete restrict
);
create unique index teacher_assignments_active on public.teacher_assignments (teacher_id, class_subject_id) where status = 'active';

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  student_id uuid not null,
  class_id uuid not null,
  school_year_id uuid not null,
  enrollment_status text not null default 'active' check (enrollment_status in ('active','transferred','cancelled')),
  enrollment_date date not null default current_date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (student_id, institution_id) references public.students(id, institution_id) on delete restrict,
  foreign key (class_id, institution_id) references public.classes(id, institution_id) on delete restrict,
  foreign key (class_id, school_year_id) references public.classes(id, school_year_id) on delete restrict,
  unique (id, institution_id)
);
create unique index enrollments_one_active on public.enrollments (student_id, school_year_id) where enrollment_status = 'active';

create table public.enrollment_placements (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  enrollment_id uuid not null,
  class_id uuid not null,
  starts_on date not null default current_date, ends_on date,
  foreign key (enrollment_id, institution_id) references public.enrollments(id, institution_id) on delete restrict,
  foreign key (class_id, institution_id) references public.classes(id, institution_id) on delete restrict
);

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  class_subject_id uuid not null,
  period_id uuid not null,
  name text not null, description text,
  maximum_grade numeric(6,3) not null default 10 check (maximum_grade > 0),
  weight numeric(6,3) not null default 1 check (weight > 0),
  assessment_date date,
  required boolean not null default true,
  status text not null default 'active' check (status in ('active','cancelled')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (class_subject_id, institution_id) references public.class_subjects(id, institution_id) on delete restrict,
  foreign key (period_id, institution_id) references public.academic_periods(id, institution_id) on delete restrict,
  unique (id, institution_id)
);

create table public.grades (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  assessment_id uuid not null,
  enrollment_id uuid not null,
  grade_value numeric(6,3) check (grade_value >= 0),
  status text not null default 'pending' check (status in ('pending','graded','excused')),
  entered_by uuid not null references public.profiles(id),
  version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((status = 'graded') = (grade_value is not null)),
  foreign key (assessment_id, institution_id) references public.assessments(id, institution_id) on delete restrict,
  foreign key (enrollment_id, institution_id) references public.enrollments(id, institution_id) on delete restrict,
  unique (assessment_id, enrollment_id)
);

create table public.recovery_grades (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  enrollment_id uuid not null,
  class_subject_id uuid not null,
  period_id uuid,
  recovery_type text not null check (recovery_type in ('semester','final')),
  grade_value numeric(6,3) not null check (grade_value >= 0),
  entered_by uuid not null references public.profiles(id),
  version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((recovery_type = 'semester') = (period_id is not null)),
  foreign key (enrollment_id, institution_id) references public.enrollments(id, institution_id) on delete restrict,
  foreign key (class_subject_id, institution_id) references public.class_subjects(id, institution_id) on delete restrict,
  foreign key (period_id, institution_id) references public.academic_periods(id, institution_id) on delete restrict,
  unique nulls not distinct (enrollment_id, class_subject_id, period_id, recovery_type)
);

create table public.period_results (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  enrollment_id uuid not null,
  class_subject_id uuid not null,
  period_id uuid not null,
  rule_id uuid not null,
  average numeric(6,3) not null,
  recovery_grade numeric(6,3),
  final_average numeric(6,3) not null,
  inputs jsonb not null,
  calculated_at timestamptz not null default now(),
  superseded_at timestamptz,
  foreign key (enrollment_id, institution_id) references public.enrollments(id, institution_id) on delete restrict,
  foreign key (class_subject_id, institution_id) references public.class_subjects(id, institution_id) on delete restrict,
  foreign key (period_id, institution_id) references public.academic_periods(id, institution_id) on delete restrict,
  foreign key (rule_id, institution_id) references public.academic_rules(id, institution_id) on delete restrict
);
create unique index period_results_current on public.period_results (enrollment_id, class_subject_id, period_id) where superseded_at is null;

create table public.academic_results (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  enrollment_id uuid not null,
  class_subject_id uuid not null,
  school_year_id uuid not null,
  rule_id uuid not null,
  annual_average numeric(6,3) not null,
  recovery_grade numeric(6,3),
  final_average numeric(6,3) not null,
  final_status text not null check (final_status in ('approved','recovery','failed')),
  inputs jsonb not null,
  calculated_at timestamptz not null default now(),
  superseded_at timestamptz,
  foreign key (enrollment_id, institution_id) references public.enrollments(id, institution_id) on delete restrict,
  foreign key (class_subject_id, institution_id) references public.class_subjects(id, institution_id) on delete restrict,
  foreign key (rule_id, institution_id) references public.academic_rules(id, institution_id) on delete restrict
);
create unique index academic_results_current on public.academic_results (enrollment_id, class_subject_id) where superseded_at is null;

create table public.academic_closures (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  period_id uuid not null,
  class_id uuid not null,
  closed_by uuid not null references public.profiles(id), closed_at timestamptz not null default now(),
  reopened_by uuid references public.profiles(id), reopened_at timestamptz, reopening_reason text,
  status text not null default 'closed' check (status in ('closed','reopened')),
  foreign key (period_id, institution_id) references public.academic_periods(id, institution_id) on delete restrict,
  foreign key (class_id, institution_id) references public.classes(id, institution_id) on delete restrict
);
create unique index academic_closures_closed on public.academic_closures (period_id, class_id) where status = 'closed';

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  title text not null, message text not null, notification_type text not null,
  read_at timestamptz, created_at timestamptz not null default now()
);
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  owner_id uuid not null references public.profiles(id),
  file_path text not null unique, file_type text not null, file_size bigint not null check (file_size > 0),
  created_at timestamptz not null default now()
);
create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  created_by uuid not null references public.profiles(id),
  file_path text not null,
  status text not null default 'uploaded' check (status in ('uploaded','validated','confirmed','processing','done','failed')),
  total_records int not null default 0, successful_records int not null default 0, failed_records int not null default 0,
  error_report_path text, created_at timestamptz not null default now(), completed_at timestamptz
);
create table public.password_reset_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  requested_at timestamptz not null default now(), completed_at timestamptz,
  status text not null default 'requested' check (status in ('requested','completed','failed'))
);
create table public.data_subject_requests (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  requester_id uuid not null references public.profiles(id),
  request_type text not null check (request_type in ('acesso','correcao','eliminacao','informacao')),
  details text, status text not null default 'aberta' check (status in ('aberta','em_analise','concluida','recusada')),
  created_at timestamptz not null default now(), closed_at timestamptz
);
create table private.login_attempts (
  id bigint generated always as identity primary key,
  attempt_key text not null, succeeded boolean not null default false,
  created_at timestamptz not null default now()
);
create index on private.login_attempts (attempt_key, created_at desc);

-- índices para chaves estrangeiras e consultas frequentes
create index on public.memberships (institution_id, role);
create index on public.students (profile_id);
create index on public.teachers (profile_id);
create index on public.classes (institution_id, school_year_id);
create index on public.class_subjects (subject_id);
create index on public.teacher_assignments (class_subject_id);
create index on public.enrollments (class_id, enrollment_status);
create index on public.enrollment_placements (enrollment_id);
create index on public.assessments (class_subject_id, period_id);
create index on public.assessments (period_id);
create index on public.grades (enrollment_id);
create index on public.recovery_grades (class_subject_id);
create index on public.period_results (class_subject_id, period_id);
create index on public.academic_results (class_subject_id);
create index on public.academic_periods (school_year_id);
create index on public.notifications (user_id, created_at desc);
