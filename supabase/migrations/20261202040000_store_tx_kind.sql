-- Premium Skin Store (20261202040100_store_locker.sql): the ledger kind for a store purchase.
-- Its own migration, because a new enum value cannot be used in the transaction that adds it.
alter type public.tx_kind add value if not exists 'store_purchase';
