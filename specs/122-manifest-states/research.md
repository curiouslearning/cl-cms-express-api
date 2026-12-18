# Research: Manifest states (#122)

Decisions taken from the code and the living documents; each choice and its reason is in [spec.md](spec.md)
("Clarifications").

- **Where Publish chooses**: `isPublishableLanguage` (v2-publish) already decides which languages get a file, for
  Publish, the preview and the language assets' `published` flag alike. Putting the state rule there keeps one rule
  for all three. `publishedManifests` (#121's seam) keeps answering the language manifest whatever its state, because
  the Apps tab and Home read the same lists and must still show a Development manifest's games.
- **Session only for promote and move back**: `requireSession()` as on Publish (DEVSPEC 6.3); the contract test
  checks that `cookieAuth` matches.
- **The QA files**: made with the same generator as Publish (`generateV2Files`) from a one-language snapshot, so a QA
  build reads the format it will read in production; the language is forced `active` because a language under test
  is often still a draft.
- **State on Publish**: set after the revision is recorded, from the revision's own `manifests` refs (#121 FR-019),
  so exactly the manifests whose files went live become Production.
- **Old model**: the old `manifests` feature's promote and demote (`/api/manifests`, channels) are unrelated and stay
  until #45.
