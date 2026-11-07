import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import type { Logger, Plugin } from 'vite'
import { PLAYER_DIR } from '../src/features/export/layout.ts'
import { PLAYER_STAMP, changedInputs } from './player-stamp.ts'

/**
 * Makes a stale `public/player` impossible to ship. A web export copies whatever that folder
 * holds, and a runtime change used to reach games only once someone ran `pnpm player:build`.
 * Here the dev server answers every `player/` request (the export reads `player/files.json`
 * first) only after checking the folder's stamp against the sources, and `vite build` does the
 * same before it copies `public/`: a stale player is rebuilt (half a second), a build that fails
 * answers the export with its error. Checked when asked rather than rebuilt at every save, so
 * the sources other agents leave half-edited never break anything until a game is exported.
 */

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
}

const bytesOrNull = (file: string): Uint8Array | null => {
  try {
    return readFileSync(file)
  } catch {
    return null
  }
}

const stampIn = (folder: string): unknown => {
  try {
    return JSON.parse(readFileSync(resolve(folder, PLAYER_STAMP), 'utf8'))
  } catch {
    return null
  }
}

/** `pnpm player:build` in its own process: esbuild and the engine checkout stay out of Vite's. */
function buildPlayer(root: string): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [resolve(root, 'scripts/build-player.ts')], {
      cwd: root,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let errors = ''
    child.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()))
    child.on('error', fail)
    child.on('close', code =>
      code === 0 ? done() : fail(new Error(errors.trim() || `exit code ${code}`)),
    )
  })
}

async function refresh(root: string, folder: string, logger: Logger): Promise<void> {
  const changed = changedInputs(stampIn(folder), path => bytesOrNull(resolve(root, path)))
  if (changed.length === 0) return
  const named =
    changed.slice(0, 3).join(', ') + (changed.length > 3 ? ` +${changed.length - 3}` : '')
  logger.info(`public/${PLAYER_DIR} is older than ${named}: rebuilding it`, { timestamp: true })
  try {
    await buildPlayer(root)
  } catch (error) {
    throw new Error(
      `The game runtime (public/${PLAYER_DIR}) is older than its sources and could not be rebuilt:\n${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

export function freshPlayer(): Plugin {
  let root = ''
  let folder = ''
  let building = false
  let logger: Logger | null = null
  let pending: Promise<void> | null = null
  // One check at a time: requests arriving during a rebuild wait for that rebuild.
  const ensure = (log: Logger) =>
    (pending ??= refresh(root, folder, log).finally(() => (pending = null)))

  return {
    name: 'trillion3d:fresh-player',
    configResolved(config) {
      root = config.root
      folder = resolve(config.publicDir, PLAYER_DIR)
      building = config.command === 'build'
      logger = config.logger
    },
    async buildStart() {
      if (building && logger) await ensure(logger)
    },
    configureServer(server) {
      const prefix = `${server.config.base}${PLAYER_DIR}/`
      server.middlewares.use(async (request, response, next) => {
        const path = request.url?.split('?')[0] ?? ''
        if (!path.startsWith(prefix)) return next()
        let file = ''
        try {
          file = resolve(folder, decodeURIComponent(path.slice(prefix.length)))
        } catch {
          return next()
        }
        if (!file.startsWith(folder + sep)) return next()
        try {
          await ensure(server.config.logger)
        } catch (error) {
          response.statusCode = 500
          response.setHeader('Content-Type', 'text/plain; charset=utf-8')
          return response.end(error instanceof Error ? error.message : String(error))
        }
        // Read here, not left to Vite: its list of public files lags a rebuild by a watcher event.
        const body = await readFile(file).catch(() => null)
        for (const [name, value] of Object.entries(server.config.server.headers ?? {}))
          if (value !== undefined) response.setHeader(name, value)
        if (!body) {
          response.statusCode = 404
          return response.end()
        }
        response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
        response.setHeader('Cache-Control', 'no-cache')
        response.end(body)
      })
    },
  }
}
