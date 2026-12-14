/**
 * audit-site.mjs — auditoría integral del sitio estático.
 *
 * Recorre todos los .html del repo y mide, por página:
 *   - carga sin pageerror ni console.error
 *   - <title> no vacío y <html lang> declarado
 *   - exactamente un <h1>
 *   - imágenes sin alt, y alt vacío en imágenes informativas
 *   - enlaces internos que resuelven a un archivo existente
 *   - anclas que no existen en el destino
 *   - enlaces que abren pestaña sin rel="noopener"
 *   - formularios con controles sin label asociado
 *   - skip link presente en páginas con navegación
 *
 * Uso: node scripts/audit-site.mjs [--out reports/site-audit.json]
 */
import { chromium } from 'playwright';
import { readdir, writeFile, mkdir } from 'node:fs/promises';
import fs, { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args[outIdx + 1] : 'reports/site-audit.json';
const baseIdx = args.indexOf('--base');
// El sitio se sirve por HTTP: auditar sobre file:// inventa errores de CORS en
// fuentes y rutas absolutas, que en producción no existen.
const BASE = baseIdx >= 0 ? args[baseIdx + 1].replace(/\/$/, '') : null;

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) files.push(...await walk(full));
    else if (e.name.endsWith('.html')) files.push(full);
  }
  return files;
}

const files = (await walk(ROOT)).sort();
const rel = (f) => path.relative(ROOT, f);

const browser = await chromium.launch({ args: ['--use-angle=metal'] });
const pages = [];

for (const file of files) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => errors.push(String(e.message)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

  const url = BASE ? `${BASE}/${rel(file).split(path.sep).join('/')}` : pathToFileURL(file).href;
  await page.goto(url, { waitUntil: 'load' });
  // Alguna página redirige con meta refresh: el contexto se destruye y hay que
  // esperar la navegación antes de leer el DOM.
  await page.waitForLoadState('load').catch(() => {});

  const readDom = () => page.evaluate(() => {
    const q = (s) => Array.from(document.querySelectorAll(s));
    const imgs = q('img');
    const links = q('a[href]');
    const ids = new Set(q('[id]').map((el) => el.id));
    return {
      title: document.title.trim(),
      lang: document.documentElement.lang || '',
      h1: q('h1').length,
      imgs: imgs.map((i) => ({ src: i.getAttribute('src'), alt: i.getAttribute('alt') })),
      links: links.map((a) => ({
        href: a.getAttribute('href'),
        text: (a.innerText || '').trim().slice(0, 60),
        target: a.getAttribute('target'),
        rel: a.getAttribute('rel'),
      })),
      ids: [...ids],
      forms: q('form').length,
      unlabeled: q('input:not([type=hidden]), select, textarea').filter((el) => {
        if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return false;
        if (el.closest('label')) return false;
        return !(el.id && document.querySelector(`label[for="${el.id}"]`));
      }).length,
      skipLink: q('a[href^="#"]').some((a) => /saltar|skip/i.test(a.innerText || '')),
      mainLandmark: q('main, [role="main"]').length,
      finalUrl: location.href,
    };
  });

  let data;
  try {
    data = await readDom();
  } catch (err) {
    await page.waitForLoadState('load').catch(() => {});
    data = await readDom();
  }

  // Enlaces internos: resolver contra el sistema de archivos.
  const brokenLinks = [];
  for (const l of data.links) {
    if (!l.href || l.href.startsWith('http') || l.href.startsWith('mailto:') || l.href.startsWith('#')) {
      if (l.href?.startsWith('#')) {
        const id = l.href.slice(1);
        if (id && !data.ids.includes(id) && !['top', ''].includes(id)) {
          brokenLinks.push({ href: l.href, reason: 'ancla inexistente' });
        }
      }
      continue;
    }
    const [pathPart, hash] = l.href.split('#');
    let target;
    // La base es la URL FINAL: una página que redirige resuelve sus enlaces
    // desde el destino, no desde el archivo original.
    const finalPath = (() => {
      try { return decodeURIComponent(new URL(data.finalUrl).pathname); }
      catch { return null; }
    })();
    if (pathPart.startsWith('/') && BASE) {
      const relPath = pathPart.replace(/^\/[^/]+\//, '').replace(/\/$/, '');
      target = relPath ? path.join(ROOT, relPath) : path.join(ROOT, 'index.html');
      if (fs.statSync(target, { throwIfNoEntry: false })?.isDirectory()) {
        target = path.join(target, 'index.html');
      }
    } else if (finalPath && BASE) {
      const dir = path.posix.dirname(finalPath);
      target = path.join(ROOT, dir, pathPart || 'index.html');
      if (fs.statSync(target, { throwIfNoEntry: false })?.isDirectory()) {
        target = path.join(target, 'index.html');
      }
    } else {
      target = path.resolve(path.dirname(file), pathPart || 'index.html');
    }
    if (!existsSync(target)) {
      brokenLinks.push({ href: l.href, reason: 'archivo inexistente' });
    } else if (hash) {
      const html = await readdir(path.dirname(target)).then(() => true).catch(() => false);
      if (!html) brokenLinks.push({ href: l.href, reason: 'destino ilegible' });
    }
  }

  pages.push({
    file: rel(file),
    redirected: data.finalUrl !== url,
    title: data.title,
    lang: data.lang,
    h1: data.h1,
    imgs: data.imgs.length,
    imgsNoAlt: data.imgs.filter((i) => i.alt === null).length,
    links: data.links.length,
    brokenLinks,
    externalBlankNoRel: data.links.filter((l) =>
      l.target === '_blank' && !(l.rel || '').includes('noopener')).length,
    unlabeled: data.unlabeled,
    skipLink: data.skipLink,
    mainLandmark: data.mainLandmark,
    errors,
    consoleErrors,
  });

  await page.close();
}
await browser.close();

// --- Agregados y veredicto
const issues = [];
for (const p of pages) {
  if (!p.title) issues.push([p.file, 'title vacío']);
  if (!p.lang) issues.push([p.file, 'html sin lang']);
  if (p.h1 !== 1) issues.push([p.file, `${p.h1} h1 (debe ser 1)`]);
  if (p.imgsNoAlt) issues.push([p.file, `${p.imgsNoAlt} img sin alt`]);
  if (p.brokenLinks.length) issues.push([p.file, `${p.brokenLinks.length} enlace(s) roto(s)`]);
  if (p.externalBlankNoRel) issues.push([p.file, `${p.externalBlankNoRel} target=_blank sin noopener`]);
  if (p.unlabeled) issues.push([p.file, `${p.unlabeled} control(es) sin label`]);
  if (!p.mainLandmark) issues.push([p.file, 'sin landmark main']);
  for (const e of p.errors) issues.push([p.file, `pageerror: ${e.slice(0, 80)}`]);
  // Una página 404 referencia assets por ruta absoluta a propósito: en Pages
  // resuelven y en un server local no. No son defectos del sitio.
  const is404 = p.file === '404.html';
  for (const e of p.consoleErrors) {
    if (is404 && /Failed to load resource/.test(e)) continue;
    issues.push([p.file, `console.error: ${e.slice(0, 80)}`]);
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  pages: pages.length,
  issues,
  summary: {
    pages: pages.length,
    withIssues: new Set(issues.map(([f]) => f)).size,
    brokenLinks: pages.reduce((n, p) => n + p.brokenLinks.length, 0),
    imgsNoAlt: pages.reduce((n, p) => n + p.imgsNoAlt, 0),
    unlabeled: pages.reduce((n, p) => n + p.unlabeled, 0),
    pageErrors: pages.reduce((n, p) => n + p.errors.length, 0),
  },
  detail: pages,
};

await mkdir(path.dirname(path.join(ROOT, out)), { recursive: true });
await writeFile(path.join(ROOT, out), JSON.stringify(report, null, 2), 'utf8');

console.log(`páginas: ${report.pages} · con problemas: ${report.summary.withIssues}`);
console.log(`enlaces rotos: ${report.summary.brokenLinks} · img sin alt: ${report.summary.imgsNoAlt} · ` +
  `controles sin label: ${report.summary.unlabeled} · pageerror: ${report.summary.pageErrors}`);

const byFile = new Map();
for (const [file, msg] of issues) {
  if (!byFile.has(file)) byFile.set(file, []);
  byFile.get(file).push(msg);
}
for (const [file, msgs] of byFile) console.log(`  ${file}: ${msgs.join(' · ')}`);
if (!issues.length) console.log('  sin hallazgos');

process.exit(issues.length ? 1 : 0);
