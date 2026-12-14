# Quickstart

```bash
npx jest src/features/session src/features/mcp-tokens src/features/library/__tests__/library.snapshots src/shared/db
npm run test:db   # needs Postgres: repository contracts and the 0034 up→down→up round trip
```

Expected: the session scenarios show the 14-day end, the hourly renewal with `Max-Age=1209600` and an ended session
treated as none; the token scenarios show `expiresAt` 90 days after creation and an ended token refused on REST and MCP;
the snapshot scenarios show `createdBy` by token permission; the migration scenario finds the 0034 down file.

If `npm run db:migrate` fails on the unique index (two stored tokens share a hash, practically impossible), revoke one of
them (`DELETE /api/mcp-tokens/:id`) and run it again.
