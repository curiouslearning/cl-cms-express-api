# Data model: Tokens can't change app-facing content without Publish

No stored data changes. The change reads one existing field of the resolved caller, `CurrentUser.credential`
(`session` | `bearer`), through the existing session guard. No migration.
