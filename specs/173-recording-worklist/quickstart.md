# Quickstart: the recording worklist

1. `npm run dev` with `DATA_SOURCE=mock`; sign in as a contributor.
2. `GET /api/languages/en/worklist`: the 26 letters of the mock data, none recorded.
3. As an editor, `PUT` an MP3 (`file`) to a listed word's or sound's audio route; read the worklist again: the item is gone.

Automated: `npx jest src/features/recording-worklist`.
