# Contract: engines API changes (`docs/openapi.yaml`)

For cl-cms-app: one new field on `Engine`, one new optional field on the PATCH body.

## `Engine` schema

```yaml
Engine:
  required: [slug, title, urlTemplate, userType, hasCoreLevel, orientation, cacheable, createdAt]
  properties:
    # ... unchanged ...
    cacheable: { type: boolean, description: 'Whether devices may cache this engine''s packs (default true).' }
```

Returned by `GET /api/engines`, `GET /api/engines/{slug}`, `PATCH /api/engines/{slug}`, and inside `ReservedEngine.engine`
(`GET /api/engine-slugs`, `/api/engine-slugs/{slug}`).

## `PATCH /api/engines/{slug}` (operationId `updateEngine`, `x-roles: [admin, user]`, unchanged)

Summary becomes "Set orientation and/or cacheable (schedules a rebuild)".

```yaml
requestBody:
  required: true
  content:
    application/json:
      schema:
        type: object
        additionalProperties: false
        minProperties: 1
        properties:
          orientation: { $ref: '#/components/schemas/Orientation' }
          cacheable: { type: boolean }
```

| Request | Answer |
| --- | --- |
| editor, `{ "cacheable": false }` | 200, engine with `cacheable: false`, orientation unchanged |
| editor, `{ "orientation": "auto", "cacheable": false }` | 200, both changed |
| editor, `{ "orientation": "portrait" }` | 200 (unchanged behaviour) |
| editor, `{}` | 400 (`At least one of orientation or cacheable`) |
| editor, `{ "cacheable": "no" }` | 400 |
| contributor, any body | 403 |
| unknown slug | 404 |

Backward compatible: the old body (`{ orientation }`) still works.
