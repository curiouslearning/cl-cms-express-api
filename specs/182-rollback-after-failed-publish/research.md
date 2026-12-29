# Research: Roll back to the live revision after a later attempt

## R1. How to know that a later attempt exists

- **Decision**: read the newest revision with `findPage({ limit: 1, offset: 0 })` and refuse when its number is the
  target's.
- **Rationale**: the target was just read as `published`. If it is also the highest number of all, it is the live
  revision and nothing was attempted after it. If a higher number exists, the target is either an earlier revision
  (accepted today) or the live one with a later attempt (accepted now). So `findLive` is not needed. The rows come
  without files.
- **Alternatives considered**: `findLive` and a second read (two reads for the same answer); a new repository method
  (more interface, two implementations, no gain); looking at the failed revision's error to tell whether it wrote files
  (the decision counts any later attempt, and a timed-out revision does not say what it wrote).

## R2. Two actions at once

- **Decision**: no new lock.
- **Rationale**: revision numbers only grow and rows are never deleted, so a later attempt seen by the read stays. A
  later attempt that starts after the read makes the refusal at most a moment old. `start` still lets one attempt run at
  a time and answers `PUBLISH_RUNNING`, and it fails one past the 10-minute limit first.

## R3. What follows from a rollback to the live revision

- **Decision**: nothing else changes.
- **Rationale**: the steps after the check use only the target's stored files and manifests. The new row has
  `rollbackOf` = the target, so the preview compares with it and warns as after any rollback.
