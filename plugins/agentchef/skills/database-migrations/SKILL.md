---
name: database-migrations
description: Safe schema and data migration patterns with expand-contract, concurrent indexes, Prisma create-only, and Postgres performance checks. Use when writing, reviewing, or sequencing database migrations or fixing slow Postgres queries.
disable-model-invocation: true
---

# Database Migrations

Invoke as `$database-migrations` or `$agentchef:database-migrations`. Review
and draft only: never run a migration against a shared or production database
without the user naming the target and approving.

## Rules

1. Expand, then contract. Add the new shape first (nullable column, new
   table), deploy code that writes both, backfill, switch reads, and only then
   drop the old shape in a later release.
2. Schema and data migrations are separate files and separate deploys. A long
   backfill never shares a transaction with DDL.
3. Every migration has a rollback story: a down script, or an explicit "not
   reversible, restore from backup" note.
4. Backfill in batches with a stop switch; avoid one giant UPDATE.
5. Indexes on live tables use `CREATE INDEX CONCURRENTLY`, outside a
   transaction block. Check for INVALID leftovers after a failed build.
6. New FK constraints on big tables: add NOT VALID, then VALIDATE separately.
   For NOT NULL (Postgres), add a CHECK (col IS NOT NULL) NOT VALID, validate
   it, then SET NOT NULL, which then skips the full scan.
7. Test the migration on a copy with realistic row counts and time it.

## Prisma

`prisma migrate dev` is for development databases only (shadow database, may
offer a reset). Use `--create-only` to author SQL, edit it, then apply.
`migrate deploy` applies pending migrations in CI and production. `db push`
has no history: prototypes only. Verify flags against the installed version.

## Postgres performance

Unindexed foreign keys, `pg_stat_statements` for slow-query evidence, row
level security expressions, and queue claiming with `SKIP LOCKED`:
[postgres-patterns.md](references/postgres-patterns.md).
