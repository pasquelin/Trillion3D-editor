# Translating the Trillion3D Editor — brief for one part

You translate one part of a translation round into one language. Work from the editor's folder,
`/Users/pasquelin/Applications/Trillion3D/Trillion3D-Editor`; every path below is relative to it.

The Trillion3D Editor is a web game editor on the Trillion3D WebGPU engine: scenes, actors,
landscape (terrain, scatter, foliage), materials, lights, sky, physics, scripts, GUI editor,
sequence editor, play mode, export, and AI agents driving it over MCP. Its sister app, **AI Desktop Studio (ADS)**, already speaks your language: the editor must read like it.

The author writes **French first** (`fr` is the source). `en` is its English sibling: it shows
register and length. When the two differ, translate the French meaning at the English brevity
(`"Get"` / `"Lire le niveau"`). If the English is missing a sentence the French has, the French
wins: translate all of it.

## Your input: `.i18n-round/parts/<lang>/<part>.json`

- `items[]` — what you translate:
  - a line: `{ id, key, fr, en, alsoShownAt?, ads?, before? }`. `key` says where it shows (prefixes
    below); `alsoShownAt` lists other keys showing the same text.
    - `before`, when present, is **your language's earlier translation** of this line, made when
      the French said something slightly different: keep its wording and change only what the
      French changed.
    - `ads`, when present, is how ADS words the same key in your language (`yours`), from a French
      that differs: use it for terminology, do not copy it blindly.
    - `redo`, when present, is **your language's current translation** of this line, which a
      review sent back (`why` says what is wrong): fix what the review names, keep the rest of
      its wording. Writing it back unchanged is only a warning, for the lines the note does not
      concern.
  - a plural: `{ id, key, kind: "plural", forms, source }`. Give **every** form in `forms`;
    `source` gives the French and English of `one` and `other`. `zero` is what i18next shows at a
    count of 0. Where your language does not distinguish two forms, repeat the same text.
- `glossary` — fixed names in your language (French name + note → your word). When a line names
  one of these (a panel, a mode, a tool, an engine concept), use exactly that word, inflected as
  your grammar needs.
- `context[]` — lines **already translated** in your language next to yours (`yours`). Reuse their
  terms; do not translate them.

## Terminology — look it up, do not invent it

1. **The glossary first.** Then `.i18n-round/terms/<lang>.json`: every short line of the editor
   already translated in your language (`"French  (key)": "yours"`). It is big: **grep** it for the
   French word you need, do not read it whole, e.g. `grep -i "pinceau" .i18n-round/terms/ja.json`.
2. **Then ADS**, for anything else:
   `/Users/pasquelin/Applications/AI Desktop Studio/src/shared/i18n/<lang>/*.json` (with `en/` and
   `fr/` siblings holding the same keys): grep the French word in `fr/`, then read the same key in
   your language.
3. **The words game editors already use in your language** for the rest: use them where you know
   them (falloff: ko 폴오프, zh 衰减) unless the glossary or the terms file already gives the
   editor's word — the editor's word wins (ja says 地形 for Landscape: keep it).
4. **Scene, not level.** The editor calls a level a *scene* (« scène »): use the glossary's word for
   Scène. Only « séquence de niveau » (the asset type Level Sequence) keeps "level".
5. Landscape words: « retouche » = an edit layer; « couche de peinture » = a paint layer;
   « calque » = a landscape layer; « composant » = a landscape component; « point » (of a terrain) =
   a height sample; « coup de pinceau » = a brush dab; « trait » = a brush stroke.

Key prefixes: `actions.*` action titles (menus, history, agent journal) · `commands.*.title/help`
shortcut rows and their explanation · `settings.*` settings window · `engineFields.*` engine
settings · `world.*` Landscape panel · `foliage.*` Foliage panel · `sequenceEditor.*` Sequence editor window ·
`details.*`, `inspector.*` Details panel · `viewport.*`, `sceneTools.*`, `snapBar.*` 3D view
toolbars · `content.*` Content Browser · `compile.*` model compiler · `mcp.*` AI connection ·
`export.*` game export · `play.*`, `game.*` play mode · `project.*` project browser · `documents.*`
New document window · `place.*` Place Actors panel · `gui.*`, `guiTools.*` GUI editor · `menus.*`
menu bar · `status.*`, `log.*` status bar and Output Log · `help.*` Help menu · `code.*` code
editor · `keys.*` names of keyboard keys. Keys ending in `Hint`, `Note`, `.help` or `.description`
are tooltips or explanations (full sentences); the others are short labels (buttons, rows, menu
items, titles): keep those short.

## Rules

1. Faithful, plain and short — the editor's tone. Nothing added, nothing dropped, no exclamation
   marks the source does not have. Follow your language's UI conventions as ADS does
   (capitalisation, imperative or infinitive for buttons, formal "you" where ADS uses it).
2. Keep every `{{placeholder}}` exactly as written — same names, same count, formats such as
   `{{count, number}}` untouched. Keep `<tags>` if any. Move them where your grammar needs them.
3. **Never write an ASCII `'` or `"`.** Use `’` for an apostrophe and your language's quotation
   marks, as ADS and the editor do: « » es/it/ru/ar, „ “ de, 「 」 ja, “ ” pt/id/vi/tr/hi/ko/zh.
4. Names stay as they are: Trillion3D, AI Desktop Studio, Blender, Unity, Godot, MCP,
   WebMCP, WebGPU, glTF, GLB, HDR, HLOD, GPU, JSON, TypeScript, OpenEXR, PNG, RAW, Chrome, Edge,
   World Machine, Gaea, Jolt, `@game`, file names and extensions (`.foliage.json`, `.r16`, `.exr`),
   paths, code (`game.on`, `Atomics.waitAsync`), HTTP header names (`Cross-Origin-Opener-Policy`,
   COOP, COEP), engine values in quotes (« slice », « full »: swap only the quotation marks), axis
   names (X, Y, Z, U, V, −X, +Z), folder names (`Models`, `Audio`, `Video`, `Terrain` when the
   French says « dossier … »).
   **Code is copied exactly as the French writes it**, every name in it included — a backticked
   span, or a call such as `game.sound(nom).play()`, which keeps `nom` in every language even
   where the English says `name`: the checker refuses code that differs from the French. French
   alone spells RVB, RVBA and sRVB (as ADS’s French does): write RGB, RGBA and sRGB, and never
   drop sRGB, the name of a colour space.
5. **Keys**: write key names the way the editor already does in your language — German `Strg` and
   `Umschalt`, Spanish `Mayús`, the others `Ctrl` and `Shift` (French « Maj » = Shift). `⌘`,
   `Cmd+Z`, `[`, `]`, `F`, `I`, `S` stay as they are. Single-letter abbreviations (`T R B L` for
   edges, `W H` for width and height) become your language's usual ones (or what ADS uses).
6. **A name the French quotes in English stays in English**; only the sentence around it is
   translated.
7. A menu path « Aide › Connecter une IA » is your Help menu name › your item name (glossary), with
   the same `›`. A button or tool named in a sentence uses the same words as that button's own line
   (in your part, the context, or the terms file).
8. Everything else is translated: no English word left in your text unless it is a name above or a
   glossary entry. A line identical to the English is refused by the checker unless the glossary
   gives that very word, or the French itself equals the English (« Sequence editor », « Spline »,
   « Alpha »): then keep it only if your language really writes it so. A word your language
   genuinely borrows (ADS already writes it so) is only a warning: name it in your report.
9. Numbers: keep every number of the source; write decimals and thousands your language's way
   (0,02 / 0.02; 65 536 / 65,536 / 65.536). Units: m, °, %, N, N·m, Hz as your language writes
   them; « Mo » = MB.
10. Arabic: Modern Standard Arabic, ADS's register. Hindi: Devanagari, ADS's mix of Hindi and
    accepted technical loanwords. Chinese: Simplified. Portuguese: Brazilian.
11. **Never write « Unreal »**: no « like Unreal », no « Unreal’s … », no Unreal property name
    quoted as a reference, even when an earlier translation (`before`, `redo`, `context`) had one.
    A line explains what its control does; it never cites another editor. The only exceptions are
    the navigation preset named after it and the navigation lines that compare the presets, where
    the French itself says « Unreal ». A veiled citation of it (a « reference » editor or engine,
    in any language) is refused the same way, with no exception: leave the clause out, never
    reword it into another one.

## Your output: `.i18n-round/out/<lang>/<part>.json`

One JSON object with every id of your part exactly once:
`{ "s1": "…", "s2": "…", …, "p3": { "one": "…", "other": "…" } }` (a plural gives an object with
exactly the forms its item lists). Write it with your file-writing tool, valid JSON, UTF-8. Then
run, from the editor's folder:

    node scripts/i18n/check.ts <lang> <part>

and fix every PROBLEM until its last line says `0 missing, 0 problems`. Warnings are for you to
judge (a glossary word your grammar had to bend is fine). Edit nothing but your own output file.

Report: done or not, the checker's last line, and any line you deliberately left identical to the
English (id, why).
