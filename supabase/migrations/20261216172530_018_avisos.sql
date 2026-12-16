-- Avisos da administração para alunos, professores ou ambos, com confirmação de "Visualizado".
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  audience text not null check (audience in ('students','teachers','both')),
  message text not null check (char_length(btrim(message)) between 1 and 1000),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index on public.announcements (institution_id, created_at desc);
create table public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);
create index on public.announcement_reads (user_id);

alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;
revoke all on public.announcements, public.announcement_reads from public, anon, authenticated;
grant select, insert, update, delete on public.announcements, public.announcement_reads to service_role;
grant select on public.announcements, public.announcement_reads to authenticated;
grant insert (institution_id, audience, message) on public.announcements to authenticated;
grant update (ended_at) on public.announcements to authenticated;
grant insert (announcement_id) on public.announcement_reads to authenticated;

create policy sel on public.announcements for select to authenticated using (
  private.is_staff(institution_id)
  or (ended_at is null and (
       (audience in ('students','both') and private.role_in(institution_id) = 'student')
    or (audience in ('teachers','both') and private.role_in(institution_id) = 'teacher'))));
create policy ins on public.announcements for insert to authenticated with check (private.is_staff(institution_id) and created_by = (select auth.uid()));
create policy upd on public.announcements for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id));

create policy sel on public.announcement_reads for select to authenticated using (
  user_id = (select auth.uid()) or exists (select 1 from public.announcements a where a.id = announcement_id and private.is_staff(a.institution_id)));
-- só confirma quem recebeu: a consulta abaixo já passa pelas regras de leitura do aviso
create policy ins on public.announcement_reads for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (select 1 from public.announcements a
    where a.id = announcement_id and a.ended_at is null and private.role_in(a.institution_id) in ('student','teacher')));

create trigger audit_capture after insert or update or delete on public.announcements for each row execute function audit.capture();
