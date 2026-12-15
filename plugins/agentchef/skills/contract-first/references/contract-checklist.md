# Contract Checklist

- Single source named and linked from the README.
- Every response code has a schema, including errors.
- Enumerations list all values; unknown-value handling is documented.
- Nullable versus optional is deliberate for each field.
- IDs, timestamps, and money have explicit formats (for example RFC 3339,
  integer minor units).
- Pagination, sorting, and filtering parameters documented.
- Examples validate against the schema in CI.

## Compatibility table

| Change | Compatible? |
| --- | --- |
| Add optional response field | yes |
| Add required request field | no |
| Remove or rename a field | no |
| Widen an enum | consumers must tolerate unknowns |
| Narrow a type | no |

## Drift check

Run a generator or linter in CI and fail if regenerated output differs from
the committed output. Validate real traffic samples against the schema in a
staging environment.
