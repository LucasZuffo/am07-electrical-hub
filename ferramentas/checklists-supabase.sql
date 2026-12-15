-- Execute no SQL Editor do mesmo Supabase configurado em inventario/cloud-config.js.
-- Modelo de acesso igual ao inventário existente: compartilhado por link, sem login.
-- A aplicação desta migração permite leitura e edição anônimas SOMENTE dos shakedowns
-- pelas quatro RPCs abaixo. Não publicar informações pessoais/sensíveis neste registro.
-- Para uma instalação com autenticação, remova anon dos GRANTs e adicione controle
-- de membros nas funções antes de disponibilizar a interface.
begin;
set local lock_timeout = '5s';
create schema if not exists checklist_private;
revoke all on schema checklist_private from public, anon, authenticated;

create table if not exists checklist_private.shakedowns (
  id uuid primary key,
  document jsonb not null,
  revision bigint not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
alter table checklist_private.shakedowns enable row level security;
revoke all on checklist_private.shakedowns from public, anon, authenticated;

-- Validação privada: o cliente só pode escrever os campos de conteúdo previstos.
create or replace function checklist_private.validate(p_doc jsonb)
returns void language plpgsql set search_path = '' as $$
declare entry record; k text;
begin
  if jsonb_typeof(p_doc) is distinct from 'object'
    or jsonb_typeof(p_doc->'items') is distinct from 'object'
    or jsonb_typeof(p_doc->'name') is distinct from 'string'
    or jsonb_typeof(p_doc->'responsible') is distinct from 'string'
    or jsonb_typeof(p_doc->'notes') is distinct from 'string'
    or coalesce(length(trim(p_doc->>'name')),0) not between 1 and 120
    or coalesce(length(trim(p_doc->>'responsible')),0) not between 1 and 120
    or coalesce(length(p_doc->>'notes'),0) > 4000
    or octet_length(p_doc::text) > 1500000 then
    raise exception 'Documento de shakedown inválido';
  end if;
  for entry in select key,value from jsonb_each(p_doc->'items') loop
    if entry.key !~ '^EV([1-9]|[1-9][0-9]|1[01][0-9]|120)$' or entry.key = 'EV66'
       or jsonb_typeof(entry.value) is distinct from 'object' then
      raise exception 'Item de inspeção inválido';
    end if;
    for k in select jsonb_object_keys(entry.value) loop
      if k not in ('status','note','action','owner','updatedAt')
         or jsonb_typeof(entry.value->k) is distinct from 'string' then
        raise exception 'Campo de inspeção inválido';
      end if;
    end loop;
    if entry.value ? 'status' and entry.value->>'status' not in ('pendente','conforme','recheck','na')
       or coalesce(length(entry.value->>'note'),0)>4000
       or coalesce(length(entry.value->>'action'),0)>4000
       or coalesce(length(entry.value->>'owner'),0)>120 then
      raise exception 'Conteúdo do item inválido';
    end if;
  end loop;
end;
$$;
revoke all on function checklist_private.validate(jsonb) from public, anon, authenticated;

create or replace function checklist_private.present(p_row checklist_private.shakedowns)
returns jsonb language sql stable set search_path = '' as $$
  select (p_row).document || jsonb_build_object('id',(p_row).id,'revision',(p_row).revision,
    'createdAt',(p_row).created_at,'updatedAt',(p_row).updated_at);
$$;
revoke all on function checklist_private.present(checklist_private.shakedowns) from public, anon, authenticated;

create or replace function public.am07_shakedown_list()
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(doc order by created_at desc),'[]'::jsonb)
  from (select checklist_private.present(s) as doc,s.created_at
    from checklist_private.shakedowns s order by s.created_at desc limit 100) recent;
$$;

create or replace function public.am07_shakedown_read(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s checklist_private.shakedowns;
begin
  select * into s from checklist_private.shakedowns where id=p_id;
  if not found then raise exception 'Shakedown não encontrado'; end if;
  return checklist_private.present(s);
end;
$$;

create or replace function public.am07_shakedown_create(p_document jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s checklist_private.shakedowns; new_id uuid; normalized_items jsonb;
begin
  perform checklist_private.validate(p_document);
  new_id := (p_document->>'id')::uuid;
  if new_id is null then raise exception 'ID obrigatório'; end if;
  select coalesce(jsonb_object_agg(key,(value-'updatedAt') || jsonb_build_object('updatedAt',clock_timestamp())),'{}'::jsonb)
    into normalized_items from jsonb_each(p_document->'items');
  insert into checklist_private.shakedowns (id,document,created_at)
    values (new_id,jsonb_build_object('name',p_document->>'name','responsible',p_document->>'responsible',
      'notes',p_document->>'notes','items',normalized_items),
      coalesce((p_document->>'createdAt')::timestamptz,clock_timestamp()))
    on conflict (id) do nothing;
  -- ID fornecido pelo cliente torna a criação idempotente em caso de perda da resposta.
  select * into s from checklist_private.shakedowns where id=new_id;
  return checklist_private.present(s);
end;
$$;

create or replace function public.am07_shakedown_write(p_id uuid,p_revision bigint,p_document jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s checklist_private.shakedowns; normalized_items jsonb; changed_at timestamptz;
begin
  perform checklist_private.validate(p_document);
  select * into s from checklist_private.shakedowns where id=p_id for update;
  if not found then raise exception 'Shakedown não encontrado'; end if;
  if p_revision is distinct from s.revision then
    raise sqlstate 'PGRST' using
      message='{"code":"40001","message":"O shakedown mudou em outro dispositivo"}',
      detail='{"status":409,"headers":{}}';
  end if;
  changed_at := clock_timestamp();
  select coalesce(jsonb_object_agg(key,(value-'updatedAt') || jsonb_build_object('updatedAt',
    case when (value-'updatedAt') is distinct from ((s.document->'items'->key)-'updatedAt')
      then to_jsonb(changed_at) else s.document->'items'->key->'updatedAt' end)),'{}'::jsonb)
    into normalized_items from jsonb_each(p_document->'items');
  update checklist_private.shakedowns
    set document=jsonb_build_object('name',p_document->>'name','responsible',p_document->>'responsible',
      'notes',p_document->>'notes','items',normalized_items),
      revision=revision+1,updated_at=changed_at
    where id=p_id returning * into s;
  return checklist_private.present(s);
end;
$$;

revoke all on function public.am07_shakedown_list(),public.am07_shakedown_read(uuid),
  public.am07_shakedown_create(jsonb),public.am07_shakedown_write(uuid,bigint,jsonb)
  from public, anon, authenticated;
grant execute on function public.am07_shakedown_list(),public.am07_shakedown_read(uuid),
  public.am07_shakedown_create(jsonb),public.am07_shakedown_write(uuid,bigint,jsonb)
  to anon, authenticated;
commit;
