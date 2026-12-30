# Implementation Plan: Recording and upload worklist, slice 2 (API)

**Branch**: `41-worklist-slice2` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md) | **Issue**: #41

## Summary

No code. The API already accepts what browsers record (WebM and Ogg, with parameters), so the web page's recorder uses the
existing audio routes. The living documents say that recording in the browser is built and that placeholders wait for a
decision.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node 22. **Storage**: unchanged. **Testing**: the existing scenarios
(`phonics.api.feature`, `media-types.service.feature`); none added or removed.

## Constitution Check

- I, II, IV to VII: no source, schema or dependency changes. Pass.
- III: no new behaviour, so no new scenario; the rule relied on has its own. Pass.
- VIII: one commit per document. Pass.

## Project Structure

```text
specs/175-worklist-recording/          # this folder: the decisions for the product owner
docs/specs/PRD.md, docs/specs/DEVSPEC.md and their fragments
```
