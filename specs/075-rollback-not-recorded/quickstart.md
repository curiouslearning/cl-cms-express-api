# Quickstart: check the change

1. `npx jest src/features/revisions/__tests__/revisions.service.steps.ts --maxWorkers=2`
   - "A rollback whose revision cannot be recorded says to roll back to that revision again": 503
     `PUBLISH_NOT_RECORDED`, the message "The files of revision 1 were put back, but the rollback could not be
     recorded. Roll back to revision 1 again to record it.", no "Publish again", revision 3 `failed` with the same
     message; rolling back to revision 1 again answers revision 4, a rollback of 1.
   - "A written publish whose revision cannot be recorded…": the message still says "Publish again to record it."
2. `npx jest src/shared/http/__tests__ --maxWorkers=2`: the contract test passes (openapi vs routes, the Error enum).
