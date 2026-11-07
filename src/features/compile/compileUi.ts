import type { PageBlock } from './compileRoute'

/** What a window's banner says for each reason the page cannot compile, no bridge in its place. */
export const BLOCKED: Record<PageBlock, string> = {
  noModule: 'compile.ui.blocked.noModule',
  notIsolated: 'compile.ui.blocked.notIsolated',
  noWaitAsync: 'compile.ui.blocked.noWaitAsync',
}
