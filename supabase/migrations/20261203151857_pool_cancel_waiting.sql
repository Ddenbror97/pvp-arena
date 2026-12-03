-- Like FPS 1v1, the creator may cancel an unjoined cash room for a full refund.
-- The match row lock serializes this with pool_join and the expiry worker.
create or replace function public.pool_cancel(p_match bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g public.pool_matches;
begin
  if uid is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public._assert_live_session();
  select * into g from public.pool_matches where id = p_match for update;
  if not found or g.creator_id <> uid then raise exception 'MATCH_NOT_FOUND'; end if;
  if g.status = 'CANCELLED' and g.cancel_reason = 'CREATOR_CANCELLED' then
    return jsonb_build_object('cancelled', true, 'match_id', g.id, 'duplicate', true);
  end if;
  if g.status <> 'WAITING' or g.opponent_id is not null then
    raise exception 'MATCH_NOT_CANCELLABLE';
  end if;
  perform public._pool_refund(g.id, 'CREATOR_CANCELLED');
  return jsonb_build_object('cancelled', true, 'match_id', g.id, 'duplicate', false);
end $$;

revoke all on function public.pool_cancel(bigint) from public, anon;
grant execute on function public.pool_cancel(bigint) to authenticated;
