# Requirements checklist: Claude custom connector

- [x] Every user story has independent acceptance scenarios (spec.md)
- [x] Every FR maps to a task (tasks.md: FR-001..FR-013)
- [x] Confirmed vs assumed facts from Anthropic and MCP docs are recorded (research.md)
- [x] Decisions carry their reasons (research.md R1..R11, spec Clarifications)
- [x] Data model has a migration with a down, expand-only (data-model.md)
- [x] Constitution deviations are in Complexity Tracking (plan.md)
- [x] Out-of-repo needs are named: reverse-proxy routes for `/.well-known/...`, Tokens-page hint (frontend)

Analyze pass (2026-11-13): no CRITICAL findings. Spec, contract and tasks agree on paths, prefixes, lifetimes, error
codes and limits.
