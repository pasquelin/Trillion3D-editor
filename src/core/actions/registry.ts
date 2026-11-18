import { z } from 'zod'
import { messageOf } from '@shared/guards'
import { currentActionName, currentNames } from '@shared/legacyNames'
import {
  currentEditGesture,
  heldEditGesture,
  heldGestureEnded,
  holdsAgents,
  inEditGesture,
  isCancelled,
  type EditGesture,
} from '@/core/gesture'
import { GestureCancelled } from '@/core/historySteps'
import { listeners } from '@/helpers/listeners'
import type { ModuleTag } from '@/engine/projectModules'
import { moduleOffRefusal, type ModuleRefusal } from '@/features/modules/moduleOff'
import type { WireTool } from '@/mcp/protocol'
import { writeLog } from '@/stores/editor'

/**
 * THE door. Every capability of the editor is an action: the menus, the shortcuts, the panels'
 * buttons, the MCP bridge, WebMCP and the scripts all run the same `runAction`. A feature that
 * exists only as a click handler is invisible to an AI agent, and that is a defect here.
 */

/** Who asked. The log and the confirmation rules read it; an action never behaves differently. */
export type ActionSource = 'ui' | 'menu' | 'shortcut' | 'mcp' | 'webmcp'

/**
 * What running it leaves behind:
 * - `read`: nothing; safe to call any number of times.
 * - `edit`: an undoable change to the open documents (⌘Z reaches it).
 * - `files`: writes project files (creating, saving, importing). Nothing is lost.
 * - `destructive`: removes or overwrites project files. Removed files go to `.trash/`.
 * - `credits`: spends on a cloud account (a generation) — AI Desktop Studio's `credits`
 *   commitment. Its result lands in project files; what it cost is not given back.
 */
type ActionRisk = 'read' | 'edit' | 'files' | 'destructive' | 'credits'

export type ActionDef<I extends z.ZodType = z.ZodType> = {
  /** Dotted English name, `domain.verb`: `level.addActor`. MCP sees `level_addActor`. */
  name: string
  /** i18n key of the label shown in menus and the command palette. */
  title: string
  /** English, for agents: what it does, what it returns, when to use it. */
  description: string
  input: I
  risk: ActionRisk
  /** `null` when the action can run now, else the reason in English (`'no project is open'`). */
  unavailable?: () => string | null
  /**
   * The engine module it belongs to (`projectModules.ts`), or the modules what its input asks for
   * belongs to (an actor of a kind): while the project switches one off, the action is refused,
   * saying which and where it is switched back on — still listed, for an agent to find it. One
   * naming several (`ModuleTag`) is refused once each of them is off.
   */
  module?: ModuleTag | ((input: z.infer<I>) => readonly (ModuleTag | undefined)[])
  run: (input: z.infer<I>, source: ActionSource) => unknown
}

/**
 * What an action answered. A refusal's `error` is the agent's sentence; `toPerson`, when its run
 * threw a `RefusalForPerson`, the lines a person is told instead, in their language.
 */
export type ActionResult =
  { ok: true; data: unknown } | { ok: false; error: string; toPerson?: readonly string[] }

type Refused = Extract<ActionResult, { ok: false }>

/**
 * A refusal with its own words for a person: `message` is the English an agent reads, `toPerson`
 * the Output Log's lines, in the person's language, said as errors in its place — none when what
 * failed has said itself already.
 */
export class RefusalForPerson extends Error {
  constructor(
    message: string,
    readonly toPerson: readonly string[],
  ) {
    super(message)
  }
}

export type ActionEvent = {
  name: string
  source: ActionSource
  result: ActionResult
  at: number
}

/** A definition with its input type kept, for `register`. */
export function defineAction<I extends z.ZodType>(def: ActionDef<I>): ActionDef<I> {
  return def
}

const ACTIONS = new Map<string, ActionDef>()
const events = listeners<ActionEvent>()

/**
 * Built once per catalogue: every input schema goes through `z.toJSONSchema`, some 150 of them,
 * and the bridge, WebMCP and `listActions` all ask for the whole list.
 */
let descriptors: WireTool[] | null = null

/**
 * `defs`, every one of the engine module `name` (`ActionDef.module`): refused while the project
 * switches it off, said so with where it comes back — beside the modules its own input asks for
 * (a Layer Info's friction and restitution, the physics').
 */
export const ofModule = (name: string, defs: readonly ActionDef[]): ActionDef[] =>
  defs.map(def => {
    const own = def.module
    return {
      ...def,
      module: (input: unknown) => [name, ...(typeof own === 'function' ? own(input) : [own])],
    }
  })

export function registerActions(defs: readonly ActionDef[]): void {
  for (const def of defs) {
    if (ACTIONS.has(def.name)) throw new Error(`action ${def.name} is declared twice`)
    ACTIONS.set(def.name, def)
  }
  descriptors = null
}

/** `name` — an action's name or its tool name (`toolName`) — as the action it names now: an earlier
 *  name, sent by an agent or kept by a page, run under the one it took (`currentActionName`). */
export function actionNameNow(name: string): string {
  const now = currentActionName(name, known => ACTIONS.has(known))
  if (ACTIONS.has(now)) return now
  return [...ACTIONS.keys()].find(action => toolName(action) === name) ?? now
}

export const actionNamed = (name: string): ActionDef | undefined => ACTIONS.get(actionNameNow(name))
export const allActions = (): ActionDef[] => [...ACTIONS.values()]

export const onAction = events.on

/** Who a person is behind: they can answer a window, and are told a refusal in the Output Log. */
const PERSON: ReadonlySet<ActionSource> = new Set(['ui', 'menu', 'shortcut'])

export const isPersonSource = (source: ActionSource): boolean => PERSON.has(source)

/**
 * Validates, runs and reports one action. Never throws: a refusal is a result. Asked by a person,
 * the refusal is said in the Output Log as well, on every press, as ADS reports a gesture's
 * failure: a control that does nothing must say why. An agent's is its answer's alone.
 *
 * Its edits are steps of `gesture` (`core/gesture.ts`): by default the edit under way's, else the
 * one a person's field holds; an agent's call none. A call made while another action's `run` is
 * on the stack is a part of it: asked by the same source, and its refusal left to the caller,
 * which hands it back — said twice otherwise. One made after the caller's first await goes
 * through `runPart`.
 */
export async function runAction(
  called: string,
  input: unknown = {},
  source?: ActionSource,
  gesture?: EditGesture | null,
): Promise<ActionResult> {
  const name = actionNameNow(called)
  const part = running !== null
  const asked = source ?? running?.source ?? 'ui'
  const step = gesture === undefined ? defaultGesture(asked) : gesture
  // An agent's edit asked in the middle of a drag comes after it: its own step, the drag one.
  const waits = !part && step === null && !PERSON.has(asked) && holdsAgents()
  if (waits && (ACTIONS.get(name)?.risk ?? 'read') !== 'read') await heldGestureEnded()
  const result = await answer(name, input, asked, step)
  if (!result.ok && !part && PERSON.has(asked)) sayRefusal(name, result, step)
  return result
}

/**
 * Runs another action as a part of the one whose `run` awaits it: asked by the same `source`, its
 * answer returned and its refusal thrown, so the caller's answer says it once.
 */
export async function runPart(
  name: string,
  input: unknown,
  source: ActionSource,
): Promise<unknown> {
  const result = await answer(actionNameNow(name), input, source, currentEditGesture())
  if (!result.ok)
    throw result.toPerson
      ? new RefusalForPerson(result.error, result.toPerson)
      : new Error(result.error)
  return result.data
}

/**
 * A run whose caller shows the refusal itself — a panel's empty state at every refresh, a compile
 * job's own log —: never a line of the Output Log.
 */
export const runQuietly = (name: string, input: unknown = {}): Promise<ActionResult> =>
  answer(actionNameNow(name), input, 'ui', null)

/** `runAction` for a handler that does not wait for the answer. */
export function act(name: string, input: unknown = {}, source: ActionSource = 'ui'): void {
  void runAction(name, input, source)
}

const defaultGesture = (source: ActionSource): EditGesture | null =>
  currentEditGesture() ?? (source === 'ui' ? heldEditGesture() : null)

/** `name` is the action's name now: each entry above reads it once (`actionNameNow`). */
async function answer(
  name: string,
  input: unknown,
  source: ActionSource,
  gesture: EditGesture | null,
): Promise<ActionResult> {
  const result = await settle(name, input, source, gesture)
  events.emit({ name, source, result, at: Date.now() })
  return result
}

async function settle(
  name: string,
  input: unknown,
  source: ActionSource,
  gesture: EditGesture | null,
): Promise<ActionResult> {
  const def = ACTIONS.get(name)
  // An MCP client calls an action by its tool name (`domain_verb`): both names are given.
  if (!def)
    return {
      ok: false,
      error: `No action named ${name}. Call editor.listActions (tool ${toolName('editor.listActions')}).`,
    }
  const unavailable = def.unavailable?.()
  if (unavailable) return { ok: false, error: unavailable }
  // The rest of a drag a ⌘Z took back: what it writes not run at all, it lands nowhere
  // (`cancelHeldGesture`) — no file written for a level step that would be refused; a read
  // answers as ever.
  if (def.risk !== 'read' && isCancelled(gesture)) return { ok: true, data: { done: true } }
  // An agent's input under the names it holds now, as a file is read (`currentNames`): a key
  // renamed only to one its object names, a word of one of its lists (an enum, a literal, a
  // union's discriminator) to the one that list takes, and only what its schema marks as the
  // engine's (`engineFields`, `engineKey`: an actor patch's engine fields, the compiler's options,
  // a track's field…) through the engine's tables. Free keys and free text stay as sent.
  const parsed = def.input.safeParse(currentNames(def.input, input ?? {}))
  if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) }
  const off = refusalOfModules(
    typeof def.module === 'function' ? def.module(parsed.data) : [def.module],
  )
  if (off) return off
  const asked: RunningAction = {
    name,
    title: def.title,
    input: parsed.data,
    source,
    risk: def.risk,
  }
  inFlight.push(asked)
  try {
    const data = await inEditGesture(gesture, () =>
      asRunning(running ?? asked, () => def.run(parsed.data, source)),
    )
    // `null` is an answer (no price, nothing armed); only an action returning nothing is done.
    return { ok: true, data: data === undefined ? { done: true } : data }
  } catch (error) {
    // The rest of a drag a ⌘Z took back, refused where it was written: done, as asked.
    if (error instanceof GestureCancelled) return { ok: true, data: { done: true } }
    return refusalOf(error)
  } finally {
    inFlight.splice(inFlight.indexOf(asked), 1)
  }
}

/** The action a person or an agent asked for, while it runs. */
type RunningAction = {
  name: string
  title: string
  input: unknown
  source: ActionSource
  risk: ActionRisk
}

let running: RunningAction | null = null
/** Every action between its start and its answer, an awaited one included, oldest first. */
const inFlight: RunningAction[] = []

/**
 * What an edit landing now was asked by — what the Undo History names its step after. The action
 * whose `run` is on the stack, the outermost (one another runs is a part of what was asked for);
 * else, for an edit written after an await (a document read first), the latest editing action
 * still waiting for its answer. Null for an edit no action asked for: a drag of the handles.
 */
export const actionInProgress = (): RunningAction | null =>
  running ?? inFlight.findLast(one => one.risk === 'edit') ?? null

/** Runs `run` as `action` asked it: what `actionInProgress` says meanwhile. */
function asRunning<T>(action: RunningAction | null, run: () => T): T {
  const outer = running
  running = action
  try {
    return run()
  } finally {
    running = outer
  }
}

/**
 * What an action that awaits before it writes takes first, before its first await: the gesture its
 * edit carries and the action the Undo History names its step after, as they are now — after the
 * await, another action may be running, or the call came through `runPart`. The edit given to the
 * answer runs inside both again.
 */
export function editContext(): <T>(edit: () => T) => T {
  const gesture = currentEditGesture()
  const asked = actionInProgress()
  return edit => inEditGesture(gesture, () => asRunning(asked, edit))
}

/**
 * A person's refusal, said once per held gesture: a scrub refused at every pointer move is one
 * thing going wrong, and the next gesture says it again.
 */
function sayRefusal(name: string, refused: Refused, gesture: EditGesture | null): void {
  const said = `${gesture}\u0000${name}\u0000${refused.error}`
  if (gesture === null || said !== saidInGesture) sayToPerson(name, refused)
  saidInGesture = gesture === null ? null : said
}

/**
 * The refusal of what touches `modules` — an action's, or a gesture's that makes what an action
 * would (Alt+drag's copies) —: the first the project switched off, said with where it comes back;
 * null while every one is on.
 */
export function refusalOfModules(
  modules: readonly (ModuleTag | undefined)[],
): (Refused & ModuleRefusal) | null {
  const off = modules.map(moduleOffRefusal).find(refusal => refusal !== null)
  return off ? { ok: false, ...off } : null
}

/** What was thrown, as a refusal: a `RefusalForPerson` keeps the person's own lines. */
export const refusalOf = (error: unknown): Refused =>
  error instanceof RefusalForPerson
    ? { ok: false, error: error.message, toPerson: error.toPerson }
    : { ok: false, error: messageOf(error) }

/**
 * A refusal told to a person in the Output Log, by `writer`: its lines in their language, as
 * errors, when it carries them; else its own sentence, as a warning.
 */
export function sayToPerson(writer: string, { error, toPerson }: Refused): void {
  if (toPerson) for (const line of toPerson) writeLog('error', writer, line)
  else writeLog('warning', writer, error)
}

/** The refusal said last inside a held gesture, kept so the gesture's next steps stay quiet. */
let saidInGesture: string | null = null

/** MCP tool names allow `[a-zA-Z0-9_-]`: the dots become underscores. */
export const toolName = (action: string) => action.replaceAll('.', '_')

/** The catalogue as MCP and WebMCP publish it. */
export function toolDescriptors(): WireTool[] {
  descriptors ??= allActions().map(def => ({
    name: toolName(def.name),
    action: def.name,
    description: `${def.description} [risk: ${def.risk}]`,
    inputSchema: z.toJSONSchema(def.input, { io: 'input', unrepresentable: 'any' }),
    annotations: {
      readOnlyHint: def.risk === 'read',
      destructiveHint: def.risk === 'destructive',
      idempotentHint: def.risk === 'read',
      openWorldHint: def.risk === 'credits',
    },
  }))
  return descriptors
}
