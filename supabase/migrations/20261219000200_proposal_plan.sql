-- A proposta enviada com um plano passa a oferecer esse plano no link do
-- protótipo (botão "Quero este site"), mesmo quando quem envia é do comercial.
create or replace function public.record_proposal(
  p_lead uuid, p_prototype uuid, p_template uuid, p_plan uuid, p_share_link uuid,
  p_channel public.proposal_channel, p_recipient text, p_subject text, p_body text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  lead public.leads;
  row_id uuid;
begin
  select * into lead from public.leads l where l.id = p_lead and l.deleted_at is null;
  if not found then
    raise exception 'lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform app.require_role(lead.organization_id, '{admin,manager,sales}');
  if lead.do_not_contact then
    raise exception 'lead opted out' using errcode = '22023', hint = 'do_not_contact';
  end if;
  if p_prototype is not null and not exists (
    select 1 from public.prototypes p where p.id = p_prototype and p.organization_id = lead.organization_id and p.deleted_at is null
  ) then
    raise exception 'prototype not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_plan is not null then
    if not exists (select 1 from public.billing_plans b where b.id = p_plan and b.organization_id = lead.organization_id and b.active) then
      raise exception 'plan not found' using errcode = 'P0002', hint = 'not_found';
    end if;
    if p_prototype is not null then
      update public.prototypes set billing_plan_id = p_plan where id = p_prototype;
    end if;
  end if;
  insert into public.proposals (organization_id, lead_id, prototype_id, template_id, plan_id, share_link_id, channel, recipient, subject, body, sent_by)
  values (lead.organization_id, p_lead, p_prototype, p_template, p_plan, p_share_link, p_channel, btrim(p_recipient), p_subject, p_body, auth.uid())
  returning id into row_id;
  insert into public.lead_activities (organization_id, lead_id, actor_id, type, payload)
  values (lead.organization_id, p_lead, auth.uid(), 'proposal_sent',
          jsonb_build_object('channel', p_channel, 'proposal_id', row_id, 'prototype_id', p_prototype));
  perform app.auto_move_lead(p_lead, 'proposal_sent', 'proposal_sent');
  return row_id;
end;
$$;
revoke all on function public.record_proposal(uuid, uuid, uuid, uuid, uuid, public.proposal_channel, text, text, text) from public, anon;
grant execute on function public.record_proposal(uuid, uuid, uuid, uuid, uuid, public.proposal_channel, text, text, text) to authenticated;
