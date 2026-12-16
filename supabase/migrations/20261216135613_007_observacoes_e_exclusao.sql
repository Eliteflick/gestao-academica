-- Observações internas e exclusão de aluno/professor (a conta é desativada; o histórico fica)
alter table public.profiles add column deleted_at timestamptz;

create table public.staff_notes (
  user_id uuid primary key references public.profiles(id) on delete restrict,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  note text not null default '' check (length(note) <= 2000),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index on public.staff_notes (institution_id);
alter table public.staff_notes enable row level security;
revoke all on public.staff_notes from anon, authenticated;
grant select, insert, update on public.staff_notes to authenticated;
grant select, insert, update, delete on public.staff_notes to service_role;

create policy sel on public.staff_notes for select to authenticated using (private.is_staff(institution_id));
create policy ins on public.staff_notes for insert to authenticated with check (private.is_staff(institution_id)
  and exists (select 1 from public.memberships m where m.user_id = staff_notes.user_id and m.institution_id = staff_notes.institution_id and m.role in ('student','teacher')));
create policy upd on public.staff_notes for update to authenticated using (private.is_staff(institution_id)) with check (private.is_staff(institution_id)
  and exists (select 1 from public.memberships m where m.user_id = staff_notes.user_id and m.institution_id = staff_notes.institution_id and m.role in ('student','teacher')));

create function private.stamp_note() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
revoke all on function private.stamp_note() from public;
create trigger stamp before insert or update on public.staff_notes for each row execute function private.stamp_note();
create trigger audit_capture after insert or update or delete on public.staff_notes for each row execute function audit.capture();

-- conta excluída não pode ser reativada nem receber nova senha
create function private.keep_deleted() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.deleted_at is not null and (new.deleted_at is null or new.account_status <> 'blocked') then
    raise exception 'conta excluída' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.keep_deleted() from public;
create trigger keep_deleted before update on public.profiles for each row execute function private.keep_deleted();

create function public.account_remove(p_actor uuid, p_aal text, p_institution uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  select role into v_role from public.memberships where user_id = p_user and institution_id = p_institution;
  if v_role is null or v_role not in ('student','teacher') or p_user = p_actor then
    raise exception 'conta inválida' using errcode = '42501';
  end if;
  perform private.assert_account_manager(p_actor, p_aal, p_institution, v_role);
  if exists (select 1 from public.memberships where user_id = p_actor and institution_id = p_institution and role = 'admin')
     and not exists (select 1 from public.admin_permissions where user_id = p_actor and institution_id = p_institution and permission = 'block_users') then
    raise exception 'sem permissão para excluir usuários' using errcode = '42501';
  end if;
  perform set_config('app.actor_id', p_actor::text, true);
  update public.profiles set account_status = 'blocked', deleted_at = now() where id = p_user and deleted_at is null;
  update public.enrollments set enrollment_status = 'cancelled' where enrollment_status = 'active'
    and student_id in (select id from public.students where profile_id = p_user and institution_id = p_institution);
  update public.students set status = 'inactive' where profile_id = p_user and institution_id = p_institution;
  update public.teacher_assignments set status = 'inactive', ends_on = greatest(current_date, starts_on) where status = 'active'
    and teacher_id in (select id from public.teachers where profile_id = p_user and institution_id = p_institution);
  update public.teachers set status = 'inactive' where profile_id = p_user and institution_id = p_institution;
end $$;
revoke all on function public.account_remove(uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.account_remove(uuid,text,uuid,uuid) to service_role;
