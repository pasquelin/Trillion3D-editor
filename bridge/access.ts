import { timingSafeEqual } from 'node:crypto'
import { EDITOR_PORT, editorUrlAt } from '../src/mcp/protocol.ts'

/**
 * Who may reach the bridge. It listens on the loopback interface only; on top of that a request
 * must name this machine as its Host (DNS rebinding), come from no web page or a loopback one,
 * and carry the token when `T3D_BRIDGE_TOKEN` sets one. Functions of headers, for tests.
 */

export type Headers = Record<string, string | string[] | undefined>

export type Verdict = 'granted' | 'badHost' | 'badOrigin' | 'badToken'

const header = (headers: Headers, name: string): string | null => {
  const value = headers[name]
  return typeof value === 'string' ? value : null
}

const LOOPBACK_ORIGIN = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/

export function hostAllowed(headers: Headers, port: number): boolean {
  const host = header(headers, 'host')
  return host !== null && [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host)
}

/**
 * The editor page's own origins: the Vite dev server on `port` (`T3D_PORT`) under both loopback
 * spellings, then the sites the editor is published on, as the person names them (`--origin`,
 * `T3D_EDITOR_ORIGINS`). Only those pages are let in: any other site open in the browser could
 * otherwise take the agent.
 */
export function editorOrigins(
  extra: string | undefined,
  named: readonly string[] = [],
  port: number = EDITOR_PORT,
): string[] {
  const listed = [...(extra ?? '').split(','), ...named]
    .map(siteOrigin)
    .filter(origin => origin !== null)
  return [...new Set([editorUrlAt(port), `http://127.0.0.1:${port}`, ...listed])]
}

/** `https://example.com/editor/` → `https://example.com`, what a browser sends as Origin; null for
 *  anything that is not an http(s) address. */
export function siteOrigin(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null
  } catch {
    // Not a URL: the caller reports it.
    return null
  }
}

export function tokenMatches(headers: Headers, token: string): boolean {
  const offered = header(headers, 'authorization')?.match(/^Bearer (.+)$/)?.[1]
  if (!offered) return false
  const guess = Buffer.from(offered, 'utf8')
  const secret = Buffer.from(token, 'utf8')
  return guess.length === secret.length && timingSafeEqual(guess, secret)
}

/** An MCP or status request. An absent Origin is a command-line client, not a page. */
export function admitsHttp(headers: Headers, port: number, token: string | null): Verdict {
  if (!hostAllowed(headers, port)) return 'badHost'
  const origin = header(headers, 'origin')
  if (origin !== null && !LOOPBACK_ORIGIN.test(origin)) return 'badOrigin'
  if (token !== null && !tokenMatches(headers, token)) return 'badToken'
  return 'granted'
}

/** The editor's WebSocket: a browser always sends its Origin, and only the editor's is let in. */
export function admitsEditor(headers: Headers, port: number, origins: readonly string[]): Verdict {
  if (!hostAllowed(headers, port)) return 'badHost'
  const origin = header(headers, 'origin')
  return origin !== null && origins.includes(origin) ? 'granted' : 'badOrigin'
}

/** The editor page's `/compile` uploads and downloads: its Origin, and its session's token. */
export function admitsCompile(
  headers: Headers,
  port: number,
  origins: readonly string[],
  session: string | null,
): Verdict {
  if (!hostAllowed(headers, port)) return 'badHost'
  const origin = header(headers, 'origin')
  if (origin !== null && !origins.includes(origin)) return 'badOrigin'
  return session !== null && tokenMatches(headers, session) ? 'granted' : 'badToken'
}

/** CORS for the editor page: its own origin echoed, nothing for any other. */
export function corsHeaders(headers: Headers, origins: readonly string[]): Record<string, string> {
  const origin = header(headers, 'origin')
  if (origin === null || !origins.includes(origin)) return {}
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '600',
    vary: 'origin',
  }
}
