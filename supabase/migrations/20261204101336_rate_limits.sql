-- Per-user call counters for Edge Function rate limits (fixed time windows).
-- Nobody reads or writes the table directly: only consume_rate_limit() below, which always
-- counts for the caller (auth.uid()), so a user can only ever use up their own budget.

create table public.rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  bucket text not null,
  window_start timestamptz not null,
  count integer not null,
  primary key (user_id, bucket, window_start)
);

alter table public.rate_limits enable row level security;
-- RLS on and no policies: no direct access for anon or signed-in users.
revoke all on public.rate_limits from anon, authenticated;

-- Counts one call by the caller in `p_bucket` (e.g. a function name) and says whether it is
-- within `p_max_calls` per `p_window_seconds`. Atomic: concurrent calls never both slip under
-- the limit. Old windows of the caller are cleared on the way.
create function public.consume_rate_limit(
  p_bucket text,
  p_max_calls integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  current_window timestamptz;
  used integer;
begin
  if caller is null then
    return false;
  end if;
  if p_max_calls < 1 or p_window_seconds < 1 or coalesce(p_bucket, '') = '' then
    raise exception 'consume_rate_limit: invalid arguments';
  end if;

  current_window := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );

  insert into public.rate_limits as r (user_id, bucket, window_start, count)
  values (caller, p_bucket, current_window, 1)
  on conflict (user_id, bucket, window_start)
  do update set count = r.count + 1
  returning r.count into used;

  delete from public.rate_limits
  where user_id = caller and window_start < now() - interval '1 day';

  return used <= p_max_calls;
end;
$$;

revoke execute on function public.consume_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.consume_rate_limit(text, integer, integer) to authenticated;
