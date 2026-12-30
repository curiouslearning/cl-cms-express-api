# Data model: Roll back to the live revision after a later attempt

No stored field, table or migration changes.

| State of the revisions | Rollback to the live revision |
|---|---|
| No higher number | 409 `ROLLBACK_TARGET_LIVE`, no new revision |
| A higher number, `failed` | accepted, new revision with `rollbackOf` = the live one |
| A higher number, `running` for under 10 minutes | 409 `PUBLISH_RUNNING`, no new revision |
| A higher number, `running` for longer | it becomes `failed` (`PUBLISH_TIMED_OUT`); accepted |

A higher number that is `published` makes the target an earlier revision, which was always accepted.
