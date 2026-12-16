# Research: Rollback that cannot be recorded says to roll back again

## Does rolling back again work after the record failed?

- **Decision**: yes; the message advises it.
- **Rationale**: `rollback(N)` refuses only when N is missing, not published, or live (`findLive`). After the failed
  record, the row is `failed` (or still `running`, then timed out by the 10-minute rule), so the live revision in the
  database is still the one before the rollback, not N. Rolling back again writes N's stored files again (the same
  files app users already have, restamped) and records them.
- **Alternatives considered**: "Publish again" (today): rebuilds from the CMS content and replaces the rolled-back
  files, undoing the rollback. A message with no advice: leaves the editor without a safe next step.

## Where does the error learn it is a rollback?

- **Decision**: a required `rollbackOf: number | null` constructor parameter, passed from `run` through `notRecorded`.
- **Rationale**: `run` already has `rollbackOf` for `repository.start`; one call site builds the error.
- **Alternatives considered**: a second error class (`RollbackNotRecordedError`): the same code and status, so the
  Error enum and the contract test would gain nothing; more surface for one message.

## Do the details gain `rollbackOf`?

- **Decision**: no.
- **Rationale**: the brief keeps the documented details; the caller already knows the revision it asked for, and the
  recorded failed revision keeps `rollbackOf` on its row.
