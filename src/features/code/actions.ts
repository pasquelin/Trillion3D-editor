import { z } from 'zod'
import { templateStem, UNNAMED } from '@/features/library/templateWords'
import { defineAction, runPart, type ActionDef } from '@/core/actions/registry'
import { openDocument } from '@/features/shell/documents'
import { isScriptPath, safeFileName } from '@/model/project'
import { making, newDocumentPath } from '@/project/documentPaths'
import { movedHint } from '@/project/layoutMigration'
import { writeFolderFor } from '@/project/roleFolders'
import { formatCompileErrors } from '@/runtime/compileErrors'
import { writeLog } from '@/stores/editor'
import { noProject, projectFs, useProjectStore } from '@/stores/project'
import { SCRIPT_TEMPLATE_IDS, SCRIPT_TEMPLATES } from '@/templates/scripts'
import { normalizePath } from '@/vfs/types'
import { revealInCode } from './codeReveal'
import { MAP_CHECK_ACTIONS } from './mapCheckActions'
import { checkScript, projectScriptPaths, type ScriptCheck } from './projectScripts'

/** The scripts of the project and the code editor, as agents and menus drive them. */

const API_HINT =
  "A script is TypeScript: `import { defineScript } from '@game'` then `export default defineScript({ props: { speed: 90 }, onStart(self, game) {}, onUpdate(self, game, dt) {}, onTriggerEnter(self, game, player) {}, onTriggerLeave, onCollision(self, game, other) {}, onDestroy })`. self: getPosition/setPosition/move/rotate/setRotation/setScale/lookAt/setColor/visible/distanceTo/impulse/getVelocity/setVelocity/hasTag/destroy/props. game: time, input.down/pressed/released/axis/mouseDown/mousePressed, ui.text(id, text, anchor)/message(text, seconds)/clear, ui.open(gui)/close(gui?)/isOpen/set(element, value, gui?)/get/setVisible/setEnabled for the .ui.json interfaces (gui.* actions), onUiAction(self, game, { gui, element, name, action, value }), player.exists/getPosition/setPosition/respawn, state, data.table(name)?.rows()/row(key)/keys() and data.json(name) for the .table.json tables (dataTable.* actions) and the JSON files of the data folder, read-only, find(name), findAll(tag), spawn(shape, { position, size, color, physics, tags }), log, emit/on, after(seconds, fn), restart(). Nothing else can be imported."

async function scriptFile(path: string): Promise<string> {
  const clean = normalizePath(path)
  const entry = await projectFs().stat(clean)
  if (entry?.kind !== 'file')
    throw new Error(`No file at ${clean}.${movedHint(path, useProjectStore.getState().roles)}`)
  return clean
}

function report(checks: readonly ScriptCheck[]): void {
  for (const check of checks)
    if (!check.ok) writeLog('error', 'script', formatCompileErrors(check.path, check.errors))
  const failed = checks.filter(check => !check.ok).length
  writeLog(
    failed ? 'warning' : 'info',
    'script',
    `${checks.length} script(s) compiled, ${failed} with errors`,
  )
}

export const CODE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'script.create',
    title: 'actions.script.create',
    description: `Creates <name>.ts in the folder of the code role (Scripts by default, found by its role marker, laid down if missing) or in folder, from a template (${SCRIPT_TEMPLATE_IDS.join(', ')}: player, car and plane read a control map's actions for the actor the game already walks, drives or flies; path, patrol, orbit, follow, lookAt and shot are set by their props) and opens it in the code editor. Refuses an existing file. Returns its path; attach it to an actor with script.attach. ${API_HINT}`,
    input: z.object({
      name: z
        .string()
        .min(1)
        .optional()
        .describe(`File name without folder, e.g. "Spinner" (".ts" is added). ${UNNAMED}`),
      template: z.enum(SCRIPT_TEMPLATE_IDS).default('empty'),
      folder: z.string().optional().describe('Project folder; default the code role\'s, "Scripts"'),
      open: z.boolean().default(true).describe('Open it in a code tab'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ name, template, folder, open }) => {
      const files = projectFs()
      const path = await newDocumentPath({
        name: name && safeFileName(name).replace(/\.(ts|js)$/i, ''),
        stem: templateStem('script', template),
        folder: await writeFolderFor('code', folder),
        extension: '.ts',
        files,
      })
      await making(path, () => files.write(path, SCRIPT_TEMPLATES[template]))
      if (open) openDocument('code', path)
      return { path }
    },
  }),
  defineAction({
    name: 'script.write',
    title: 'actions.script.write',
    description: `Writes a script's source (creating or replacing the file) and compiles it at once. Returns { path, ok, errors: [{ line, column, message }] }; the file is written even when it does not compile. ${API_HINT}`,
    input: z.object({
      path: z.string().min(1).describe('A .ts project path, e.g. "Scripts/Spinner.ts"'),
      source: z.string(),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, source }) => {
      const clean = normalizePath(path)
      if (!isScriptPath(clean)) throw new Error('A script path ends in .ts or .js')
      await projectFs().write(clean, source)
      return checkScript(clean)
    },
  }),
  defineAction({
    name: 'script.check',
    title: 'actions.script.check',
    description:
      'Compiles one script (path) or every script of the project, the way Play does, and returns { ok, scripts: [{ path, ok, errors: [{ line, column, message }] }] }. Errors are syntax errors, imports other than @game and a missing default export (type errors show only in the code editor). Also written to the Output Log.',
    input: z.object({ path: z.string().optional() }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => {
      const paths = path ? [await scriptFile(path)] : await projectScriptPaths()
      const scripts = await Promise.all(paths.map(checkScript))
      report(scripts)
      return { ok: scripts.every(script => script.ok), scripts }
    },
  }),
  defineAction({
    name: 'script.attach',
    title: 'actions.script.attach',
    description:
      'Attaches a script to an actor (a script component, undoable), with optional prop values overriding the script defaults. Returns the component. Same as level.addComponent with type "script" and props.source.',
    input: z.object({
      actorId: z.string(),
      path: z.string().describe('The script, e.g. "Scripts/Coin.ts"'),
      props: z.record(z.string(), z.unknown()).optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ actorId, path, props }, asked) => {
      const source = await scriptFile(path)
      const added = { id: actorId, type: 'script', props: { ...props, source } }
      return runPart('level.addComponent', added, asked)
    },
  }),
  defineAction({
    name: 'code.open',
    title: 'actions.code.open',
    description:
      'Opens a text file of the project (script, JSON, Markdown…) in a code editor tab, at a line if given.',
    input: z.object({
      path: z.string(),
      line: z.number().int().min(1).optional(),
      column: z.number().int().min(1).optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, line, column }) => {
      const clean = await scriptFile(path)
      if (line) revealInCode(clean, { line, column: column ?? 1 })
      openDocument('code', clean)
      return { path: clean }
    },
  }),
  ...MAP_CHECK_ACTIONS,
]
