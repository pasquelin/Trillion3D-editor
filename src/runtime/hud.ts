import type { Anchor, Ui } from '@game'

/**
 * The game's texts and messages, as plain DOM over the canvas: no React, no stylesheet, since it
 * ships in exported games. The studio tokens are read when the editor defines them, with the
 * same values as fallbacks, so a game looks the same in the editor and on its own.
 */
export type Hud = Pick<Ui, 'text' | 'message' | 'clear'> & {
  /** Counts the message's seconds down; once a frame, with the game's clock. */
  update(dt: number): void
  /** Its texts and message shown, or hidden — a sequence player's « Hide HUD » —, still kept and
   *  written; the interfaces beside it in the overlay stay. */
  show(shown: boolean): void
  dispose(): void
}

const ANCHORS: Record<Anchor, string> = {
  'top-left': 'top:16px;left:16px;align-items:flex-start',
  top: 'top:16px;left:50%;transform:translateX(-50%);align-items:center',
  'top-right': 'top:16px;right:16px;align-items:flex-end',
  left: 'top:50%;left:16px;transform:translateY(-50%);align-items:flex-start',
  center: 'top:50%;left:50%;transform:translate(-50%,-50%);align-items:center',
  right: 'top:50%;right:16px;transform:translateY(-50%);align-items:flex-end',
  'bottom-left': 'bottom:16px;left:16px;align-items:flex-start',
  bottom: 'bottom:16px;left:50%;transform:translateX(-50%);align-items:center',
  'bottom-right': 'bottom:16px;right:16px;align-items:flex-end',
}

const ROOT =
  'position:absolute;inset:0;overflow:hidden;pointer-events:none;user-select:none;' +
  'font-family:var(--font-sans,system-ui,-apple-system,sans-serif);color:var(--color-text,#dfe1e5)'
const COLUMN = 'position:absolute;display:flex;flex-direction:column;gap:6px;max-width:45%'
const LINE =
  'padding:5px 10px;border-radius:var(--radius-sc-md,6px);background:var(--color-scrim-deep,#191a1ccc);' +
  'font-size:15px;line-height:1.35;white-space:pre-wrap'
const MESSAGE =
  'position:absolute;top:38%;left:50%;transform:translate(-50%,-50%);max-width:80%;text-align:center;' +
  'padding:14px 26px;border-radius:var(--radius-sc-lg,10px);background:var(--color-scrim-deep,#191a1ccc);' +
  'font-size:28px;font-weight:600;line-height:1.3;transition:opacity 0.3s;white-space:pre-wrap'

const isAnchor = (value: unknown): value is Anchor => typeof value === 'string' && value in ANCHORS

export function createHud(host: HTMLElement): Hud {
  const owner = host.ownerDocument
  const root = owner.createElement('div')
  root.dataset.gameHud = ''
  root.style.cssText = ROOT
  host.append(root)

  const columns = new Map<Anchor, HTMLElement>()
  const texts = new Map<string, { node: HTMLElement; anchor: Anchor }>()
  let message: { node: HTMLElement; left: number } | null = null

  const column = (anchor: Anchor) => {
    let node = columns.get(anchor)
    if (!node) {
      node = owner.createElement('div')
      node.style.cssText = `${COLUMN};${ANCHORS[anchor]}`
      root.append(node)
      columns.set(anchor, node)
    }
    return node
  }

  const dropMessage = () => {
    message?.node.remove()
    message = null
  }

  return {
    text(id, text, anchor = 'top-left') {
      const where = isAnchor(anchor) ? anchor : 'top-left'
      let held = texts.get(String(id))
      if (!held || held.anchor !== where) {
        held?.node.remove()
        const node = owner.createElement('div')
        node.style.cssText = LINE
        held = { node, anchor: where }
        texts.set(String(id), held)
      }
      if (held.node.parentElement !== column(where)) column(where).append(held.node)
      held.node.textContent = String(text)
    },
    message(text, seconds = 2) {
      dropMessage()
      const node = owner.createElement('div')
      node.style.cssText = MESSAGE
      node.textContent = String(text)
      root.append(node)
      message = { node, left: Number.isFinite(seconds) ? Math.max(0.1, seconds) : 2 }
    },
    clear(id) {
      if (id !== undefined) {
        texts.get(String(id))?.node.remove()
        texts.delete(String(id))
        return
      }
      for (const held of texts.values()) held.node.remove()
      texts.clear()
      dropMessage()
    },
    show(shown) {
      root.style.visibility = shown ? '' : 'hidden'
    },
    update(dt) {
      if (!message) return
      message.left -= dt
      if (message.left < 0.3) message.node.style.opacity = '0'
      if (message.left <= 0) dropMessage()
    },
    dispose() {
      root.remove()
      texts.clear()
      columns.clear()
      message = null
    },
  }
}
