# Contract: review assignments (slice 1)

Mount `/api/review-assignments`, `signed-in`, closed to the reviewer roles. Names (the reviewer and `createdBy`) are null
for a contributor and for an `upload` token.

| Method | Path | Who | Success | Errors |
|---|---|---|---|---|
| GET | `/?language=&reviewer=&state=&limit=&offset=` | staff | 200 `{ items: Assignment[], total, limit, offset }` | 400 |
| GET | `/reviewers` | editors, session only | 200 `[{ id, email }]`, who can be assigned | 403 |
| POST | `/` | editors | 201 `{ assignment, leftOut }`, `Location` | 400, 403, 404 language |
| GET | `/{id}` | staff | 200 `Assignment` with `items` | 404 |
| PATCH | `/{id}` | editors, session only | 200 `Assignment`; body `{ title?, dueOn?, reviewerId?, cancelled?: true }` | 400, 403, 404, 409 cancelled |
| GET | `/{id}/items/{assetId}` | staff | 200 `ItemDetail` | 404 |
| PUT | `/{id}/checks/{checkId}/answer` | the reviewer, session only | 200 `Assignment` without `items` | 400, 403, 404, 409 |

- `reviewer`: a user id or `me`. `state`: `open`, `overdue`, `done`, `cancelled`. `limit` 1 to 200 (default 50).
- Order: overdue, open, done, cancelled; in the first two by due date, in the others newest first.
- 409 on an answer: `REVIEW_CONTENT_CHANGED` (the content or the recording is another one now), or `CONFLICT` (cancelled,
  or `skipped` on a check already answered `ok` or `problem`).

```jsonc
// POST /
{
  "language": "sw",
  "selection": { "type": "word", "review": "notReviewed", "from": 1, "to": 200 }, // review: optional; the range is of the filtered list
  "checklist": "text-audio",
  "reviewerId": "…",
  "dueOn": "2027-01-15",
  "title": "Swahili words 1–200" // optional
}

// Assignment
{
  "id": "…", "kind": "asset", "language": "sw", "title": "Swahili words 1–200", "checklist": "text-audio",
  "reviewer": { "id": "…", "email": "…", "canReview": true }, // false: removed, or no longer an editor
  "dueOn": "2027-01-15", "state": "open",
  "progress": { "items": 200, "done": 64, "problems": 3 },
  "createdAt": "…", "createdBy": "…",
  "items": [ // GET /{id} only, in order; at most 500, not paged
    { "assetId": "…", "type": "word", "text": "samaki", "deleted": false,
      "checks": [{ "id": "…", "subject": "text", "soundId": null, "verdict": null, "comment": null, "answeredAt": null }] }
  ]
}

// ItemDetail: what the reviewer looks at now
{
  "assetId": "…", "type": "word", "text": "samaki", "gloss": "fish", "imageUrl": null, "deleted": false,
  "contentMarker": "…", // null when deleted
  "recordings": [{ "soundId": null, "label": null, "audioVersionId": "…", "fileUrl": "…" }],
  "checks": [ /* as above */ ]
}

// PUT …/answer
{ "verdict": "problem", "comment": "It says samak", "contentMarker": "…", "audioVersionId": "…" }
```

- `contentMarker` is required unless the verdict is `skipped`; `audioVersionId` too, for a `recording` check.
- `leftOut`: how many assets of the selection had nothing to ask about (audio only, no recording).

## MCP

| Tool | Requires | Answers |
|---|---|---|
| `review_assignments_create` | `edit` | as `POST /`, with `reviewerEmail` in place of `reviewerId` |
| `review_assignments_list` | `read` | as `GET /`, at most 100 a page |
| `review_assignments_get` | `read` | as `GET /{id}`: progress, verdicts and comments |

No tool lists who can be assigned (Q12): the person names the reviewer by email, and an email that is not an active admin
or editor is refused like any other bad reviewer. Changing, cancelling and answering have no tool in slice 1.
