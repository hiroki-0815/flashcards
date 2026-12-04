-- Rate limits (Task 6.3), run against the real local database: `supabase test db`.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- Two users, as Supabase Auth would create them.
insert into auth.users (id, aud, role, is_anonymous)
values
  ('11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', true),
  ('22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', true);

-- Act as user 1 (what auth.uid() reads).
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

select ok(public.consume_rate_limit('ping', 3, 60), '1st call within the limit');
select ok(public.consume_rate_limit('ping', 3, 60), '2nd call within the limit');
select ok(public.consume_rate_limit('ping', 3, 60), '3rd call: exactly at the limit is allowed');
select ok(not public.consume_rate_limit('ping', 3, 60), '4th call in the same window is refused');
select ok(public.consume_rate_limit('generate-card', 3, 60), 'another function has its own budget');

select throws_ok(
  $$ select count(*) from public.rate_limits $$,
  '42501', null, 'signed-in users cannot read the table directly'
);
select throws_ok(
  $$ delete from public.rate_limits $$,
  '42501', null, 'signed-in users cannot reset their counters directly'
);

-- User 2 has a separate budget.
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select ok(public.consume_rate_limit('ping', 3, 60), 'another user is not affected');

-- Without a signed-in user nothing is allowed.
set local request.jwt.claims = '{"role":"authenticated"}';
select ok(not public.consume_rate_limit('ping', 3, 60), 'no user id: refused');

-- Back to user 1 for the argument check.
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select throws_ok(
  $$ select public.consume_rate_limit('ping', 0, 60) $$,
  'P0001', 'consume_rate_limit: invalid arguments', 'a limit below 1 is rejected'
);

reset role;
set local role anon;
select throws_ok(
  $$ select public.consume_rate_limit('ping', 3, 60) $$,
  '42501', null, 'anonymous API-key callers (no sign-in) cannot call it at all'
);

select * from finish();
rollback;
