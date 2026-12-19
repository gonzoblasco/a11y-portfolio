#!/usr/bin/env bun
/**
 * Kanam design system -> a11y-portfolio snapshot.
 *
 * The site is published on GitHub Pages, which cannot read design/tokens/dist.
 * This script copies the three stylesheets the site consumes into
 * assets/kanam/, rewrites the font URLs from the dist layout to the site's
 * assets/fonts/, and copies the binaries those @font-face rules point at.
 *
 * The snapshot is committed. `assets/kanam/SOURCE.json` records the sha256 of
 * every snapshot file, so the published clone can prove its own integrity even
 * when design/ is absent. `--check` (and every build) verifies that manifest
 * always; when design/tokens/dist exists it also compares the snapshot against
 * dist, so a token change cannot ship half-applied.
 *
 * Source defaults to <repo>/../../design (the workspace layout: both
 * projects/a11y-portfolio and .worktrees/<name> sit two levels below the
 * workspace root). Override with KANAM_DESIGN_DIR for a standalone checkout;
 * when the directory is absent, the committed snapshot and SOURCE.json are
 * used as-is.
 *
 * Run: bun scripts/sync-design-tokens.mjs [--check]
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DESIGN = process.env.KANAM_DESIGN_DIR
  ? process.env.KANAM_DESIGN_DIR
  : join(ROOT, "..", "..", "design");
const DIST = join(DESIGN, "tokens", "dist");
const FONTS = join(DESIGN, "assets", "fonts");

/** Stylesheets consumed by the site, in cascade order. */
const SHEETS = ["fonts.css", "kanam.css", "gonzo.root.css"];
/** fonts.css is generated for design/tokens/dist; the site lives one level up. */
const FONT_URL_FROM = "../../assets/fonts/";
const FONT_URL_TO = "../fonts/";
/** Provenance line prepended to every snapshot file. */
const NOTE =
  "/* Snapshot versionado: design/tokens/dist -> assets/kanam. Regenerar con `bun scripts/sync-design-tokens.mjs`; no editar a mano. */\n";
/** Licence texts travel with the binaries, next to them (OFL 1.1). */
const LICENSES = ["LICENSE.md", "OFL-Fraunces.txt", "OFL-IBM-Plex.txt", "OFL-Newsreader.txt"];
/** Integrity manifest: every snapshot file, by sha256. */
const SOURCE = join(ROOT, "assets", "kanam", "SOURCE.json");

const rel = (path) => relative(ROOT, path);

function sha256(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

/**
 * Builds the expected snapshot in memory.
 * @returns {Map<string, Buffer> | null} absolute path -> contents, or null when
 *   the design source is not available in this checkout.
 */
export function expectedSnapshot() {
  if (!existsSync(DIST)) return null;

  const files = new Map();

  for (const sheet of SHEETS) {
    const source = join(DIST, sheet);
    if (!existsSync(source)) {
      throw new Error(`falta ${join(DESIGN, "tokens", "dist", sheet)}: el design system no está construido`);
    }
    let css = readFileSync(source, "utf8");
    if (sheet === "fonts.css") {
      const before = css;
      css = css.replaceAll(FONT_URL_FROM, FONT_URL_TO);
      if (css === before && css.includes("url(")) {
        throw new Error("fonts.css no usa el prefijo de fuentes esperado; revisá FONT_URL_FROM");
      }
    }
    files.set(join(ROOT, "assets", "kanam", sheet), Buffer.from(NOTE + css));
  }

  // Every binary the snapshot points at must exist in design/assets/fonts and
  // travel with the site under the rewritten path.
  const fontsCss = files.get(join(ROOT, "assets", "kanam", "fonts.css")).toString("utf8");
  const faces = [...fontsCss.matchAll(/url\("([^"]+\.woff2)"\)/g)].map((match) => match[1]);
  if (faces.length === 0) throw new Error("fonts.css no declara ninguna cara; el snapshot quedaría sin fuentes");

  const seen = new Set();
  for (const url of faces) {
    const name = url.slice(url.lastIndexOf("/") + 1);
    if (seen.has(name)) continue;
    seen.add(name);
    const source = join(FONTS, name);
    if (!existsSync(source)) throw new Error(`fonts.css referencia ${name}, que no existe en design/assets/fonts`);
    files.set(join(ROOT, "assets", "fonts", name), readFileSync(source));
  }

  for (const license of LICENSES) {
    const source = join(FONTS, license);
    if (existsSync(source)) files.set(join(ROOT, "assets", "fonts", license), readFileSync(source));
  }

  return files;
}

/** Deterministic SOURCE.json for a snapshot. */
export function sourceManifest(snapshot) {
  const entries = [...snapshot]
    .map(([path, contents]) => [rel(path), sha256(contents)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return (
    JSON.stringify(
      {
        version: 1,
        generator: "scripts/sync-design-tokens.mjs",
        designDist: "design/tokens/dist",
        files: Object.fromEntries(entries),
      },
      null,
      2,
    ) + "\n"
  );
}

/**
 * Files in the snapshot directories that the manifest does not manage.
 * Only known snapshot kinds are considered, so unrelated docs are never deleted.
 */
function extraFiles(expectedPaths) {
  const extras = [];
  const scan = (dir, accept) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (!statSync(path).isFile() || !accept(name)) continue;
      const pathRel = rel(path);
      if (!expectedPaths.has(pathRel)) extras.push(pathRel);
    }
  };
  scan(join(ROOT, "assets", "kanam"), (name) => name.endsWith(".css"));
  scan(
    join(ROOT, "assets", "fonts"),
    (name) => name.endsWith(".woff2") || LICENSES.includes(name),
  );
  return extras.sort();
}

/**
 * Verifies SOURCE.json against the snapshot. Without design/tokens/dist the
 * manifest is the only anchor, which is the point: the published clone has no
 * dist. With dist present, the manifest and the files must also match it.
 */
export function sourceProblems() {
  if (!existsSync(SOURCE)) {
    return [`falta ${rel(SOURCE)}: regenerá el snapshot con bun scripts/sync-design-tokens.mjs`];
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(SOURCE, "utf8"));
  } catch (error) {
    return [`${rel(SOURCE)} ilegible: ${error.message}`];
  }
  const files = manifest?.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) {
    return [`${rel(SOURCE)} no tiene un objeto 'files' con sha256 por archivo`];
  }

  const problems = [];
  const expected = expectedSnapshot();

  if (expected) {
    const expectedHashes = new Map();
    for (const [path, contents] of expected) expectedHashes.set(rel(path), sha256(contents));

    for (const [path, hash] of expectedHashes) {
      if (files[path] !== hash) {
        problems.push(`${rel(SOURCE)} no coincide con design/tokens/dist para ${path}`);
      }
    }
    for (const path of Object.keys(files)) {
      if (!path.startsWith("assets/")) {
        problems.push(`${rel(SOURCE)} declara una ruta fuera del snapshot: ${path}`);
      } else if (!expectedHashes.has(path)) {
        problems.push(`${rel(SOURCE)} declara ${path}, que no pertenece al snapshot de dist`);
      }
    }
    for (const [path, contents] of expected) {
      if (!existsSync(path) || !readFileSync(path).equals(contents)) {
        problems.push(`${rel(path)} no coincide con design/tokens/dist`);
      }
    }
    for (const extra of extraFiles(new Set(expectedHashes.keys()))) {
      problems.push(`${extra} sobra en el snapshot: ningún archivo de dist lo referencia`);
    }
  } else {
    for (const [path, hash] of Object.entries(files)) {
      if (!path.startsWith("assets/")) {
        problems.push(`${rel(SOURCE)} declara una ruta fuera del snapshot: ${path}`);
        continue;
      }
      const absolute = join(ROOT, path);
      if (!existsSync(absolute)) {
        problems.push(`falta ${path}, declarado en ${rel(SOURCE)}`);
      } else if (sha256(readFileSync(absolute)) !== hash) {
        problems.push(`${path} no coincide con ${rel(SOURCE)}`);
      }
    }
    for (const extra of extraFiles(new Set(Object.keys(files)))) {
      problems.push(`${extra} sobra en el snapshot: no está declarado en ${rel(SOURCE)}`);
    }
  }

  return problems;
}

/** Snapshot paths whose contents differ from (or are missing in) the repo. */
export function staleFiles() {
  const snapshot = expectedSnapshot();
  if (!snapshot) return [];
  const stale = [];
  for (const [path, contents] of snapshot) {
    if (!existsSync(path) || !readFileSync(path).equals(contents)) stale.push(rel(path));
  }
  return stale.sort();
}

/**
 * Called from scripts/build.ts. A stale snapshot is a build failure, not a
 * warning: the published CSS would silently disagree with the tokens. SOURCE.json
 * is verified even without design/, so the published clone checks itself.
 */
export function assertFreshSnapshot() {
  const problems = sourceProblems();
  if (problems.length > 0) {
    throw new Error(
      [
        "assets/kanam está desactualizado o no coincide con SOURCE.json:",
        ...problems.map((problem) => `  ${problem}`),
        "regenerá el snapshot con: bun scripts/sync-design-tokens.mjs",
      ].join("\n"),
    );
  }
}

/** Digest of the snapshot as consumed, used for cache-busting the <link> tags. */
export function snapshotVersion() {
  const hash = createHash("sha1");
  for (const sheet of SHEETS) {
    const path = join(ROOT, "assets", "kanam", sheet);
    hash.update(existsSync(path) ? readFileSync(path) : Buffer.alloc(0));
  }
  return hash.digest("hex").slice(0, 10);
}

function main() {
  const check = process.argv.includes("--check");
  const snapshot = expectedSnapshot();

  if (!snapshot) {
    const problems = sourceProblems();
    if (problems.length > 0) {
      console.error(`sync: ${problems.length} problema(s) con el snapshot versionado:`);
      for (const problem of problems) console.error(`  ${problem}`);
      console.error("regenerá: bun scripts/sync-design-tokens.mjs (requiere design/tokens/dist)");
      return 1;
    }
    const manifest = JSON.parse(readFileSync(SOURCE, "utf8"));
    console.log(
      `sync: sin design/; ${rel(SOURCE)} verificado (${Object.keys(manifest.files).length} archivos).`,
    );
    return 0;
  }

  const pending = [];
  for (const [path, contents] of snapshot) {
    if (existsSync(path) && readFileSync(path).equals(contents)) continue;
    pending.push({ path, contents });
  }
  const manifest = sourceManifest(snapshot);
  if (!existsSync(SOURCE) || readFileSync(SOURCE, "utf8") !== manifest) {
    pending.push({ path: SOURCE, contents: Buffer.from(manifest) });
  }
  const extras = extraFiles(new Set([...snapshot.keys()].map(rel)));

  if (check) {
    if (pending.length === 0 && extras.length === 0) {
      console.log(`sync: snapshot al día (${snapshot.size} archivos + ${rel(SOURCE)}).`);
      return 0;
    }
    console.error(
      `sync: snapshot desactualizado (${pending.length} archivo(s), ${extras.length} sobrante(s)):`,
    );
    for (const { path } of pending) console.error(`  ${rel(path)}`);
    for (const extra of extras) console.error(`  ${extra} (sobra)`);
    console.error("regenerá: bun scripts/sync-design-tokens.mjs");
    return 1;
  }

  for (const { path, contents } of pending) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
    console.log(`sync: escrito ${rel(path)}`);
  }
  for (const extra of extras) {
    unlinkSync(join(ROOT, extra));
    console.log(`sync: eliminado ${extra}`);
  }
  console.log(
    pending.length === 0 && extras.length === 0
      ? `sync: sin cambios (${snapshot.size} archivos + ${rel(SOURCE)}).`
      : `sync: ${pending.length} archivo(s) actualizado(s), ${extras.length} eliminado(s) de ${snapshot.size}.`,
  );
  return 0;
}

if (import.meta.main) process.exit(main());
