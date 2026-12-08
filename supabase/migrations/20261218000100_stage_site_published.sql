-- Nova fase do pipeline: site do cliente publicado ("Site no ar").
-- Em migration própria: o Postgres só deixa usar um valor novo de enum depois
-- que a transação que o criou termina.
alter type public.stage_kind add value if not exists 'site_published' before 'lost';
