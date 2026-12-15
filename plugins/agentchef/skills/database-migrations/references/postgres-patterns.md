# Postgres Patterns

Source notes: PostgreSQL docs for `CREATE INDEX CONCURRENTLY`, `DROP INDEX
CONCURRENTLY`, and `SELECT ... FOR UPDATE SKIP LOCKED`; Supabase docs for RLS
performance; Prisma docs for migrate commands. Checked 2026-12-15 through
Context7. Items marked "verify before use" were not re-checked.

## Concurrent index

```sql
-- must run outside a transaction block
CREATE INDEX CONCURRENTLY idx_orders_customer_id ON orders (customer_id);
-- failed build leaves an INVALID index; find and rebuild it
SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;
REINDEX INDEX CONCURRENTLY idx_orders_customer_id;
```

Only one concurrent build per table at a time. `DROP INDEX CONCURRENTLY` also
cannot run in a transaction and cannot drop indexes that back constraints.
Many migration tools wrap files in a transaction: disable it for this file.

## Batched backfill

```sql
WITH batch AS (
  SELECT ctid FROM orders WHERE status_v2 IS NULL LIMIT 5000
)
UPDATE orders o SET status_v2 = o.status
FROM batch WHERE o.ctid = batch.ctid;
```

Loop from application code until zero rows are updated; sleep between
batches; commit each batch.

## Unindexed foreign keys

Foreign keys do not create an index on the referencing column. Find them via
`pg_constraint` joined to `pg_index` and add concurrent indexes where joins or
cascading deletes hit the table. Check the query against your Postgres
version (verify before use).

## Slow queries

Enable `pg_stat_statements` (server preload setting plus `CREATE EXTENSION`),
then sort by total execution time and mean time. Column names changed across
major versions: verify before use. Then `EXPLAIN (ANALYZE, BUFFERS)` the top
offenders on a copy.

## Row level security

Wrap function calls in policies as a scalar subquery so the planner evaluates
them once per statement, for example `(select auth.uid()) = user_id`, instead
of `auth.uid() = user_id`. This helps only when the value does not depend on
the row. Index the column used by the policy.

## Queue claiming

```sql
SELECT id FROM jobs WHERE state = 'ready'
ORDER BY id LIMIT 10
FOR UPDATE SKIP LOCKED;
```

Right for queue tables with several consumers; it returns an inconsistent
view, so do not use it for general reads. `NOWAIT` is the alternative when
failing fast is better.

## Checklist

- Lock level of the DDL known (ALTER TABLE variants differ).
- `lock_timeout` set so a blocked migration fails rather than queues traffic.
- Migration timed on production-sized data.
- Rollback or restore path written down.
