import {
  actionNamed,
  allActions,
  runAction,
  toolDescriptors,
  toolName,
} from '@/core/actions/registry'
import { englishReady, i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { agentStarted } from './activity'
import type { WireResult, WireTool } from './protocol'

/**
 * The actions for agents inside the browser. WebMCP (`document.modelContext.registerTool`, the
 * W3C draft; `navigator.modelContext` in earlier builds) when the browser has it, and always
 * `window.trillion3d` for automation agents that run page scripts.
 */

type WebMcpTool = {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint: boolean; consequentialHint: boolean }
  execute(input: unknown): Promise<WireResult>
}

type ModelContext = {
  registerTool(tool: WebMcpTool, options?: { signal?: AbortSignal }): unknown
}

const isModelContext = (value: unknown): value is ModelContext =>
  typeof value === 'object' &&
  value !== null &&
  'registerTool' in value &&
  typeof value.registerTool === 'function'

function modelContext(): ModelContext | null {
  // The draft adds `modelContext` to Document (and once to Navigator); lib.dom knows neither.
  const fromDocument = (document as Document & { modelContext?: unknown }).modelContext
  const fromNavigator = (navigator as Navigator & { modelContext?: unknown }).modelContext
  if (isModelContext(fromDocument)) return fromDocument
  return isModelContext(fromNavigator) ? fromNavigator : null
}

/** A tool name (`level_addActor`) or an action name (`level.addActor`), as the action's name. */
function actionOf(name: string): string {
  if (actionNamed(name)) return name
  return allActions().find(def => toolName(def.name) === name)?.name ?? name
}

/** An action run for an agent: its answer as the bridge sends it — a person's lines left out. */
async function run(name: string, input: unknown): Promise<WireResult> {
  const action = actionOf(name)
  const done = agentStarted(action)
  try {
    const result = await runAction(action, input ?? {}, 'webmcp')
    return result.ok ? result : { ok: false, error: result.error }
  } finally {
    done()
  }
}

const listActions = () =>
  toolDescriptors().map(({ action, name, description, inputSchema, annotations }) => ({
    name: action,
    tool: name,
    description,
    inputSchema,
    readOnly: annotations.readOnlyHint,
    destructive: annotations.destructiveHint,
  }))

const webMcpTool = (tool: WireTool): WebMcpTool => {
  const def = actionNamed(tool.action)
  return {
    name: tool.name,
    title: def ? i18n.t(def.title, { lng: 'en' }) : tool.action,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      readOnlyHint: tool.annotations.readOnlyHint,
      // Spending on a cloud account is a consequence too, even when no file is lost.
      consequentialHint: tool.annotations.destructiveHint || tool.annotations.openWorldHint,
    },
    execute: input => run(tool.action, input),
  }
}

let registration: AbortController | null = null

export function registerWebMcp(): void {
  Object.assign(window, {
    trillion3d: {
      /** Every action: name, MCP tool name, description, JSON Schema of its input. */
      listActions,
      /** Runs one action (by action or tool name); resolves `{ok, data}` or `{ok: false, error}`. */
      runAction: run,
    },
  })

  const context = modelContext()
  if (!context) return
  registration?.abort()
  const controller = new AbortController()
  registration = controller
  void offer(context, controller.signal)
}

async function offer(context: ModelContext, signal: AbortSignal) {
  // The tools' titles are English, which is fetched on demand.
  await englishReady()
  const tools = toolDescriptors()
  let offered = 0
  for (const tool of tools) {
    try {
      await context.registerTool(webMcpTool(tool), { signal })
      offered++
    } catch (error) {
      writeLog('warning', 'webmcp', `${tool.name}: ${String(error)}`)
    }
  }
  writeLog('info', 'webmcp', i18n.t('mcp.webmcp', { count: offered }))
}
