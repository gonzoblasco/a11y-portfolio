#!/usr/bin/env bun
/**
 * Kanam design system -> a11y-portfolio snapshot.
 *
 * The site is published on GitHub Pages, which cannot read design/tokens/dist.
 * This script copies the three stylesheets the site consumes into
 * assets/kanam/, rewrites the font URLs from the dist layout to the site's
 * assets/fonts/, and copies the binaries those @font-face rules point at.
 *
 * The snapshot is committed. `--check` (and every build) compares the working
 * tree against design/tokens/dist and fails when the snapshot is stale, so a
 * token change cannot ship half-applied.
 *
 * Source defaults to <repo>/../../design (the workspace layout: both
 * projects/a11y-portfolio and .worktrees/<name> sit two levels below the
 * workspace root). Override with KANAM_DESIGN_DIR for a standalone checkout;
 * when the directory is absent, the committed snapshot is used as-is.
 *
 * Run: bun scripts/sync-design-tokens.mjs [--check]
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

const rel = (path) => relative(ROOT, path);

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
 * warning: the published CSS would silently disagree with the tokens.
 */
export function assertFreshSnapshot() {
  if (!existsSync(DIST)) return; // standalone checkout / Pages build: no design source
  const stale = staleFiles();
  if (stale.length > 0) {
    throw new Error(
      [
        "assets/kanam está desactualizado respecto de design/tokens/dist:",
        ...stale.map((file) => `  ${file}`),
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
    console.log(`sync: no hay design system en ${relative(ROOT, DIST)}; se usa el snapshot versionado.`);
    return 0;
  }

  const pending = [];
  for (const [path, contents] of snapshot) {
    if (existsSync(path) && readFileSync(path).equals(contents)) continue;
    pending.push({ path, contents });
  }

  if (check) {
    if (pending.length === 0) {
      console.log(`sync: snapshot al día (${snapshot.size} archivos).`);
      return 0;
    }
    console.error(`sync: snapshot desactualizado (${pending.length} archivos):`);
    for (const { path } of pending) console.error(`  ${rel(path)}`);
    console.error("regenerá: bun scripts/sync-design-tokens.mjs");
    return 1;
  }

  for (const { path, contents } of pending) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
    console.log(`sync: escrito ${rel(path)}`);
  }
  console.log(
    pending.length === 0
      ? `sync: sin cambios (${snapshot.size} archivos).`
      : `sync: ${pending.length} archivos actualizados de ${snapshot.size}.`,
  );
  return 0;
}

if (import.meta.main) process.exit(main());
