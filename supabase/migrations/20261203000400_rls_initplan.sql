-- auth.uid() dentro de `(select ...)` é avaliado uma vez por consulta (InitPlan),
-- e não uma vez por linha. Mesma semântica; recomendação do Supabase Advisor.

alter policy profiles_select on public.profiles
  using (id = (select auth.uid()) or app.shares_org_with(id));

alter policy profiles_update on public.profiles
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

alter policy audit_logs_select on public.audit_logs
  using (
    (organization_id is not null and app.can_act(organization_id, '{admin}'))
    or (organization_id is null and actor_id = (select auth.uid()))
  );

alter policy lead_notes_insert on public.lead_notes
  with check (app.can_act(organization_id, '{admin,manager,sales}') and author_id = (select auth.uid()));

alter policy lead_notes_update on public.lead_notes
  using (author_id = (select auth.uid()) and app.can_access(organization_id))
  with check (author_id = (select auth.uid()));

alter policy lead_notes_delete on public.lead_notes
  using ((author_id = (select auth.uid()) and app.can_access(organization_id)) or app.can_act(organization_id, '{admin,manager}'));

alter policy reminders_update on public.reminders
  using (app.can_access(organization_id) and (user_id = (select auth.uid()) or created_by = (select auth.uid()) or app.has_role(organization_id, '{admin,manager}')))
  with check (app.can_access(organization_id));

alter policy reminders_delete on public.reminders
  using (app.can_access(organization_id) and (created_by = (select auth.uid()) or app.has_role(organization_id, '{admin,manager}')));
