-- Chaves estrangeiras para public.profiles, permitindo embedding pela API
-- (ex.: membros com nome/e-mail, autor de eventos de auditoria).
alter table public.organization_members
  add constraint organization_members_user_id_profiles_fkey
  foreign key (user_id) references public.profiles (id) on delete cascade;

alter table public.audit_logs
  add constraint audit_logs_actor_id_profiles_fkey
  foreign key (actor_id) references public.profiles (id) on delete set null;
