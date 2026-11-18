# POC golden files for the pack rewrites (spec 028, T006)

`input/` is a small pack. `expected/` is what the POC (`Curious-Learning-Deploy`, read only, never imported by this
repository) produces from it: its `rewriteHtmlRootPaths` (`lib/htmlPatch.ts`) on the entry `index.html`, and its
`findIndexHtml` and `patchWebpackPublicPathOnDisk` (`server/packStore.ts` :86-119, copied verbatim below) on the JS
bundles. `content-items.pack-rewrites.service.feature` checks that the port in `content-items.pack-rewrites.ts` gives
the same bytes.

`expected/` was produced once, by hand, with the generator below (kept as text so typecheck and lint never see an
import from outside the repository). To regenerate, save it as `generate.mts` outside the repository and run, from the
workspace root, in the gates container:

```sh
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/ws -v <folder with generate.mts>:/g \
  -w /ws/cl-cms-express-api node:22-bookworm-slim \
  npx tsx /g/generate.mts /ws/Curious-Learning-Deploy /ws/cl-cms-express-api/src/features/content-items/__tests__/fixtures/pack-rewrites
```

```ts
// Produces expected/ from input/ with the POC's own code (Curious-Learning-Deploy is only read, never edited).
// Usage (from the workspace root): npx tsx generate.mts <Curious-Learning-Deploy folder> <pack-rewrites folder>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [pocRoot, folder] = process.argv.slice(2) as [string, string];
const { rewriteHtmlRootPaths } = (await import(pathToFileURL(path.join(pocRoot, 'lib/htmlPatch.ts')).href)) as {
  rewriteHtmlRootPaths: (html: string) => string;
};
const input = path.join(folder, 'input');
const expected = path.join(folder, 'expected');
const relPaths = (fs.readdirSync(input, { recursive: true }) as string[])
  .map((p) => p.split(path.sep).join('/'))
  .filter((p) => fs.statSync(path.join(input, p)).isFile());
fs.rmSync(expected, { recursive: true, force: true });
for (const rel of relPaths) {
  fs.mkdirSync(path.dirname(path.join(expected, rel)), { recursive: true });
  fs.copyFileSync(path.join(input, rel), path.join(expected, rel));
}
const dir = expected;

// ── Verbatim from Curious-Learning-Deploy/server/packStore.ts (findIndexHtml :112-119) ──
function findIndexHtml(relPaths: string[]): string | null {
  const indexes = relPaths.filter((p) => /(^|\/)index\.html$/i.test(p));
  if (indexes.length === 0) return null;
  indexes.sort(
    (a, b) => a.split("/").length - b.split("/").length || a.length - b.length,
  );
  return indexes[0];
}

// ── Verbatim from packStore.ts (patchWebpackPublicPathOnDisk :86-110) ──
function patchWebpackPublicPathOnDisk(dir: string, relPaths: string[]): void {
  const jsFiles = [...new Set(relPaths)].filter((p) => {
    if (!p.endsWith(".js") || p.endsWith(".map")) return false;
    if (p.startsWith("static/js/")) return true; // CRA-style builds
    if (!p.includes("/")) return true; // root-level bundle (feedTheMonster.js)
    return false;
  });
  for (const rel of jsFiles) {
    const jsPath = path.join(dir, rel);
    try {
      const jsText = fs.readFileSync(jsPath, "utf-8");
      if (!jsText.includes("__webpack_require__") && !jsText.includes(".publicPath")) {
        continue;
      }
      const patched = jsText
        .replace(/(\.(p|publicPath)\s*=\s*)"\/"/g, '$1"./"')
        .replace(/(\.(p|publicPath)\s*=\s*)'\/'/g, "$1'./'");
      if (patched !== jsText) {
        fs.writeFileSync(jsPath, patched, "utf-8");
      }
    } catch {
      // Non-fatal — an unreadable JS file just ships as-is.
    }
  }
}

// ── Static transforms, as in packStore.ts :215-221 ──
const indexRel = findIndexHtml(relPaths);
if (indexRel) {
  const indexPath = path.join(dir, indexRel);
  const html = fs.readFileSync(indexPath, "utf-8");
  fs.writeFileSync(indexPath, rewriteHtmlRootPaths(html), "utf-8");
}
patchWebpackPublicPathOnDisk(dir, relPaths);
console.log(`indexRel=${String(indexRel)}; wrote ${String(relPaths.length)} files to ${expected}`);
```
