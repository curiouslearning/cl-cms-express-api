# Research: Recording and upload worklist, slice 1

## R1. Where "missing a recording" comes from

- **Decision**: the library's own `audioState` (`phonics.library-source.ts`, `library.sources.ts`): a letter is complete when
  every sound is recorded, the others when their own recording is. The opened library (`services.read.open`) gains
  `toRecord()`, which lists those items with a letter's unrecorded sounds.
- **Rationale**: Home, the library page, the summary and the `audioRequired` check all use this state, so the numbers agree.
- **Alternatives**: `list({ audio: 'missing' })` once per type: it has no sounds, so each letter would need a second read.

## R2. How a game's need is computed

- **Decision**: `languageAssets.checkMany(apps, code)` for the apps of the language's list with state `on`; an item fails
  `audioRequired` in one of its rules. `checkMany` takes an optional already opened library, so one call reads it once.
- **Rationale**: it is the check behind "assets delivered" (DEVSPEC 22), the manifests and Home; an app whose check cannot
  run is reported, not thrown.
- **Alternatives**: `forList` (visible apps only): a game that cannot be published yet is the one that still needs
  recordings.

## R3. Items a game asks for that do not exist

- **Decision**: the sum over a game's rules of `needed - matching`, never below 0. Rules that overlap make it an upper bound.
- **Alternatives**: `short`: it also counts existing items that only lack a recording, which the list already names.

## R4. Where the route lives

- **Decision**: `GET /api/languages/{code}/worklist`, next to `/assets` and `/apps`.
- **Alternatives**: `/api/library/worklist?language=`: the library may not know games (Principle I).
