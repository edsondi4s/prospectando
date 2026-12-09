-- Todo protótipo novo exige assinatura por padrão: ao ser publicado, o site
-- só fica no ar com a assinatura em dia. A opção continua editável por site.
alter table public.prototypes alter column billing_required set default true;

-- Protótipos ainda não publicados passam a exigir também (sem efeito até a
-- publicação). Sites já no ar sem assinatura não mudam, para não tirá-los do ar.
update public.prototypes
   set billing_required = true
 where not billing_required
   and published_version_id is null
   and deleted_at is null;
