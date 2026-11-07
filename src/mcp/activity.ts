import { i18n } from '@/i18n/i18n'
import { useEditorStore } from '@/stores/editor'

/**
 * The status bar's "AI: level.addActor": shown while an agent's call runs and a few seconds
 * after. The Output Log line is written by `main.tsx`'s `onAction` listener, for every source.
 */

const LINGER_MS = 4000

let running = 0
let timer: ReturnType<typeof setTimeout> | undefined

/** Shows the action now; the returned function marks it done. */
export function agentStarted(action: string): () => void {
  running++
  clearTimeout(timer)
  useEditorStore.setState({ agentActivity: i18n.t('mcp.activity', { action }) })
  let done = false
  return () => {
    if (done) return
    done = true
    running--
    if (running > 0) return
    timer = setTimeout(() => useEditorStore.setState({ agentActivity: null }), LINGER_MS)
  }
}
