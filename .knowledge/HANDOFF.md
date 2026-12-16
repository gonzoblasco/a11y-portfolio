# HANDOFF - a11y-portfolio

**Fecha:** 2026-12-16 18:00 GMT-3
**Proyecto:** a11y-portfolio
**Branch:** main
**Repo:** https://github.com/gonzoblasco/a11y-portfolio
**Autor:** Kanam (CORE)

> HANDOFF generado en el cierre de sesion (2026-12-16). Es el punto de entrada para continuar este proyecto. El informe detallado de la sesion vive en `memory/2026-12-16.md`.

---

## Que se hizo en esta sesion

Sesión de contenido: artículo largo del PR adobe/react-spectrum #10517 (el focus indicator que dibujan los screen readers en Checkbox y Radio) publicado en el blog y sindicado a dev.to.

**Blog (a11y-portfolio):** `content/writing/the-ring-around-the-pixel.md`, 1.106 palabras, categoría accessibility, tipo note. Build `bun scripts/build.ts` (22 artículos) idempotente. Auditoría `scripts/audit-site.mjs` sobre HTTP: 39 páginas, 0 problemas, 0 enlaces rotos, 0 imágenes sin alt. Layout verificado en Chromium real a 390 y 1280: sin overflow horizontal, un solo h1, `pre` con tabindex 0 y overflow auto. Commit `c9277cc`, push a main, Pages build `built`, URL live 200 y feed con la pieza: https://gonzoblasco.github.io/a11y-portfolio/writing/the-ring-around-the-pixel.html

**dev.to:** POST /api/articles devolvió 201, id 5287101: https://dev.to/gonzoblasco/the-ring-around-the-pixel-1m4i. `canonical_url` al sitio verificado en el HTML servido. Tags devueltos: a11y, css, react, webdev (dev.to normaliza accessibility a a11y).

**Infra (OPS):** `DEVTO_API_KEY` es un secret write-only del store. El egress proxy estaba apagado, así que el subproceso no recibía el sentinel y la API daba 401. OPS aplicó `secrets.egressProxy.enabled=true` con backup en `~/.openclaw/openclaw.json.bak-egress-20261216173702` y reinició el gateway; evidencia en `/tmp/egress-apply.log`. Después del restart el sentinel llegó (95 bytes) y el POST pasó. Se eliminó el job de reintento para que no hubiera doble publicación.

**Corrección propia:** el turno de las 17:27 anunció que OPS estaba aplicando el cambio, pero el spawn nunca ocurrió: el turno terminó antes. Se detectó al reanudar tras el restart y se ejecutó en ese momento.

**Post de LinkedIn:** borrador en `docs/linkedin/react-spectrum-10517-focus-indicator.md`, ~250 palabras, sin publicar, con los links al blog y a dev.to ya vivos. Commit `eab8ef2cc5` en el workspace.

## Estado actual

**El artículo nuevo está en las dos superficies y el sitio sigue desplegado y verificado en vivo.**

**a11y-portfolio:** 17 piezas y 22 artículos con los pares bilingües. La URL del artículo nuevo devuelve 200, el feed la incluye y el índice suma el contador de accessibility a 10.

**dev.to:** canal operativo de punta a punta. La key sigue write-only y el egress proxy del gateway quedó habilitado para que los procesos Gateway-hosted reciban el sentinel. Canonical al sitio, sin contenido duplicado.

**LinkedIn:** el post del #10517 queda como borrador listo para publicar.

## Proximos pasos

1) #678 Publicar el post de LinkedIn del react-spectrum #10517, con el link al artículo ya vivo en el blog.
2) #679 Decidir si the-review-that-invented-a-bug (1.569 palabras) se recorta al rango 800-1.200 de blog-publishing.
3) #680 Verificar mobile con viewport real: Chrome headless no cambia el viewport.
4) #681 Escribir las versiones dev.to de las piezas anteriores con canonical al sitio, ahora que el canal está desbloqueado.
5) #682 Aprobar la voz del piloto (sigue abierto desde el cierre del 2026-11-19).

## Decisiones y contexto que no debe perderse

- dev.to es sindicación, el sitio es la copia canónica: `canonical_url` obligatorio en cada POST.
- `secrets.egressProxy.enabled=true` queda como decisión de infraestructura: los subprocesos Gateway-hosted reciben sentinels solo para hosts bindeados, y la key sigue write-only.
- El artículo va por la geometría, no por la review: dos cajas para un control y un focus ring que apunta a la equivocada. No repetir el arquetipo bug-review-regla.
- El post de LinkedIn no sale hasta que el link largo esté vivo; ahora lo está.

## Backlog (generado, no editar)

- Abiertos: 369 (high 6 / medium 359 / low 4) · >60d: 6 · Borradores sin clasificar: 0 · Ultimo cierre: 2026-12-16
- De esta sesion: #285, #286, #287
- Sin tocar desde este archivo: #285

## Cerrados en esta sesion

- Conseguir acceso a la API key de dev.to: la clave existe en el store protegido pero el proxy de egress del gateway esta deshabilitado.

## Como continuar

1. Leer este HANDOFF (estado actual + proximos pasos).
2. Leer `memory/2026-12-16.md` para el informe completo de la sesion.
3. Verificar el estado real antes de actuar (git, tests, la DB).

---

*Generado por `scripts/session-handoff.py` (session-lifecycle). Se regenera en cada cierre de sesion.*
