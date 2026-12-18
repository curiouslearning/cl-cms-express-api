# Quickstart: check the contract's error codes

From the repository root (in the gate container, as `env.README.md` describes):

```bash
npx jest --maxWorkers=2 src/shared/http/__tests__/contract.steps.ts
```

All scenarios pass, among them "Every error code the API sends is in the Error schema's code enum" and "Every code in
the Error schema's code enum is one the API sends".

To see the check work:

- Add `'NOT_SENT_BY_THE_API'` to the `Error` schema's `code` enum in `docs/openapi.yaml` and run the command again:
  the second scenario fails naming it. Put the file back.
- Throw a new code somewhere under `src/` (outside `__tests__`), for example
  `throw new CodedConflictError('SOMETHING_NEW', '...')`, and run it again: the first scenario fails naming it. Put
  the file back.

When adding a real code to the API, add it to the enum in the same commit.
