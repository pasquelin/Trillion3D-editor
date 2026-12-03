import { isSupportedLanguage, LANGUAGES } from '@shared/i18n/languages'
import { PAGE, PLAYER_DIR } from './layout'

/** The files an exported game carries beside its content: its page, its read-me, its headers. */

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)

/**
 * The game's page: a full-window canvas, the HUD over it, a loader until the level is ready. A
 * project has no icon of its own, and the page says so (`data:,`): a page that names no icon sends
 * every browser to ask the game's host for `/favicon.ico`.
 */
export function indexHtml(title: string, language: string): string {
  // The player re-declares both for its visitor; these hold until it has loaded.
  const spoken = isSupportedLanguage(language) ? language : 'en'
  const direction = LANGUAGES.find(one => one.code === spoken)?.direction ?? 'ltr'
  return `<!doctype html>
<html lang="${spoken}" dir="${direction}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="generator" content="Trillion3D Editor" />
    <link rel="icon" href="data:," />
    <title>${escapeHtml(title)}</title>
    <style>
      html, body { margin: 0; height: 100%; overflow: hidden; background: #0e0f11; color: #e8e9eb;
        font: 15px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; }
      #${PAGE.canvas} { display: block; width: 100vw; height: 100vh; outline: none; touch-action: none; }
      #${PAGE.overlay} { position: fixed; inset: 0; pointer-events: none; }
      #${PAGE.loader} { position: fixed; inset: 0; display: grid; place-items: center; background: #0e0f11;
        transition: opacity 0.4s; }
      #${PAGE.loader}.done { opacity: 0; pointer-events: none; }
      #${PAGE.loader} .box { max-width: 30rem; padding: 1.5rem; text-align: center; }
      #${PAGE.loader} h1 { margin: 0 0 0.75rem; font-size: 1.25rem; font-weight: 600; }
      #${PAGE.loader} p { margin: 0; color: #a3a7ad; }
      #${PAGE.loader} .spinner { width: 2rem; height: 2rem; margin: 0 auto 1rem; border-radius: 50%;
        border: 3px solid #2b2e33; border-top-color: #346ef2; animation: spin 0.9s linear infinite; }
      #${PAGE.loader}.error .spinner { display: none; }
      @keyframes spin { to { transform: rotate(1turn); } }
    </style>
  </head>
  <body>
    <canvas id="${PAGE.canvas}" tabindex="0"></canvas>
    <div id="${PAGE.overlay}"></div>
    <div id="${PAGE.loader}">
      <div class="box">
        <div class="spinner"></div>
        <h1>${escapeHtml(title)}</h1>
        <p id="${PAGE.message}">…</p>
      </div>
    </div>
    <script type="module" src="./${PLAYER_DIR}/player.js"></script>
  </body>
</html>
`
}

export function readme(title: string, exported: Date): string {
  return `${title}
${'='.repeat(Math.max(title.length, 3))}

Exporté par / exported by Trillion3D Editor — ${exported.toISOString().slice(0, 10)}

FRANÇAIS
--------
Ce dossier est un jeu web complet. Un navigateur ne l'ouvre pas depuis le disque
(file://) : servez le dossier en HTTP, par exemple :

    npx serve .

puis ouvrez l'adresse affichée (http://localhost:3000). N'importe quel hébergement
de fichiers statiques convient (GitHub Pages, Netlify, Cloudflare Pages, itch.io en
« HTML »).

Le jeu dessine avec WebGPU : Chrome ou Edge récents, ou Safari 26 et plus.
La physique utilise plusieurs cœurs quand la page est « isolée » (en-têtes
Cross-Origin-Opener-Policy et Cross-Origin-Embedder-Policy) : serve.json (pour
« npx serve ») et _headers (Netlify, Cloudflare Pages) les fournissent déjà.

ENGLISH
-------
This folder is a complete web game. Browsers do not run it from the disk
(file://): serve the folder over HTTP, for example:

    npx serve .

then open the address it prints (http://localhost:3000). Any static file host
works (GitHub Pages, Netlify, Cloudflare Pages, itch.io as "HTML").

The game draws with WebGPU: a recent Chrome or Edge, or Safari 26 and later.
Physics uses several cores when the page is cross-origin isolated
(Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy headers): serve.json
(for "npx serve") and _headers (Netlify, Cloudflare Pages) already set them.

Contents: index.html (the page), engine/ (Trillion3D engine, see
engine/THIRD_PARTY_NOTICES.md), player/ (the game runtime), game/ (the project).
`
}

const ISOLATION = [
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Embedder-Policy', 'credentialless'],
]

/** `npx serve` reads its headers from here. */
export const SERVE_JSON = `${JSON.stringify(
  {
    headers: [
      { source: '**/*', headers: ISOLATION.map(([key, value]) => ({ key, value })) },
      { source: '**/*.wasm', headers: [{ key: 'Content-Type', value: 'application/wasm' }] },
    ],
  },
  null,
  2,
)}\n`

/** Netlify and Cloudflare Pages read theirs from here. */
export const HEADERS_FILE = `/*\n${ISOLATION.map(([key, value]) => `  ${key}: ${value}`).join('\n')}\n`
