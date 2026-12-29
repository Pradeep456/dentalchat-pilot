alter table public.document_chunks
  add column metadata jsonb not null default '{"sourceType":"crawl"}';

create index document_chunks_upload_idx on public.document_chunks (practice_id, ((metadata->>'docId')))
  where metadata->>'sourceType' = 'upload';

create or replace function public.replace_document_chunks(
  p_practice_id uuid,
  p_chunks jsonb,
  p_crawled_at timestamptz
)
returns void
language plpgsql security invoker set search_path = public, extensions
as $$
begin
  update public.practices set last_crawled_at = p_crawled_at where id = p_practice_id;
  if not found then raise exception 'Practice not found'; end if;

  delete from public.document_chunks
  where practice_id = p_practice_id and metadata->>'sourceType' is distinct from 'upload';

  insert into public.document_chunks (practice_id, location_id, source_url, page_title, content, embedding, embedding_model, metadata)
  select p_practice_id, chunk.location_id, chunk.source_url, chunk.page_title, chunk.content,
         (chunk.embedding::text)::vector(1536), chunk.embedding_model, '{"sourceType":"crawl"}'::jsonb
  from jsonb_to_recordset(p_chunks) as chunk(
    location_id uuid, source_url text, page_title text, content text, embedding jsonb, embedding_model text
  );
end;
$$;
