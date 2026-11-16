import { z } from 'zod'
import {
  UiClick,
  type UiElement,
  type UiElementType,
  type UiScreen,
  type UiSizing,
} from '@shared/domain/ui'
import { readUiElement } from '@shared/domain/uiDocument'
import { isPlainRecord } from '@shared/guards'
import { patchedFields } from '@/model/edits'
import { moduleOfClick } from '@/model/kindModules'
import { flattened } from '@/runtime/ui/uiTree'

/**
 * What an edit from an agent or the Details panel does to one element: its patch laid over the
 * element as it stands, then read back through the format's own reader — so a patch can neither
 * leave a field the format does not hold nor change what the element IS (its id, type, children).
 */

type Json = Record<string, unknown>

/** Objects merged key by key, everything else replaced. */
export function mergedPatch(base: unknown, patch: unknown): unknown {
  if (!isPlainRecord(base) || !isPlainRecord(patch)) return patch === undefined ? base : patch
  const out: Json = { ...base }
  for (const [key, value] of Object.entries(patch)) out[key] = mergedPatch(base[key], value)
  return out
}

/** `320`, `'320px'`, `'50%'`, `'auto'`, `'stretch'`: how an agent writes a size. */
function sizingOf(value: unknown): unknown {
  if (typeof value === 'number') return { mode: 'fixed', length: { unit: 'px', value } }
  if (typeof value !== 'string') return value
  if (value === 'auto' || value === 'stretch') return { mode: value }
  const match = /^(-?\d+(?:\.\d+)?)\s*(px|%)?$/.exec(value.trim())
  if (!match) return value
  const unit = match[2] === '%' ? 'percent' : 'px'
  return { mode: 'fixed', length: { unit, value: Number(match[1]) } } satisfies UiSizing
}

const edgesOf = (value: unknown): unknown =>
  typeof value === 'number' ? { top: value, right: value, bottom: value, left: value } : value

const fillOf = (value: unknown): unknown => {
  if (value === 'none') return { kind: 'none' }
  if (typeof value === 'string') return { kind: 'color', color: value }
  return value
}

/** The shorthands spelled out, so the patch speaks the file's own shape. */
export function expandedPatch(patch: Json): Json {
  const out: Json = { ...patch }
  if (isPlainRecord(out.place)) {
    const place: Json = { ...out.place }
    if (isPlainRecord(place.size)) {
      const size: Json = { ...place.size }
      if ('width' in size) size.width = sizingOf(size.width)
      if ('height' in size) size.height = sizingOf(size.height)
      place.size = size
    }
    if ('margin' in place) place.margin = edgesOf(place.margin)
    out.place = place
  }
  if (isPlainRecord(out.style)) {
    const style: Json = { ...out.style }
    if ('padding' in style) style.padding = edgesOf(style.padding)
    if ('background' in style) style.background = fillOf(style.background)
    out.style = style
  }
  if (typeof out.text === 'string') out.text = { value: out.text }
  // Written whole, as `level.updateActor` writes a record the actor does not hold yet: a nested
  // null — `endScene: { scene, start: null }` — takes that field off rather than being refused.
  if (isPlainRecord(out.onClick)) out.onClick = patchedFields({}, out.onClick)
  return out
}

/**
 * The element as the patch leaves it, held to what it is: same id, same type, same children. A
 * button's `onClick` is one choice, replaced whole — merged, a scene opened would keep the settings
 * of the sequence it replaced —, null taking it off.
 */
export function patchedElement(element: UiElement, patch: Json, newId: () => string): UiElement {
  const { id: _id, type: _type, children: _children, ...fields } = expandedPatch(patch)
  // Merged over nothing, the patch's click stands as it is written.
  const base = 'onClick' in fields ? { ...element, onClick: undefined } : element
  const read = readUiElement(mergedPatch(base, fields), newId)
  if (!read || read.type !== element.type) return element
  return 'children' in element && 'children' in read
    ? { ...read, id: element.id, children: element.children }
    : { ...read, id: element.id }
}

/**
 * The module of the click a patch writes (`moduleOfClick`): a button playing a sequence, the
 * animation's — refused while the project switches it off, as every action of a module off is.
 */
export function modulesOfClick(patch: Json): (string | undefined)[] {
  const click = expandedPatch(patch).onClick
  return isPlainRecord(click) && typeof click.kind === 'string' ? [moduleOfClick(click.kind)] : []
}

/**
 * The modules of the clicks `elements` and all they hold write again once copied (`moduleOfClick`):
 * a copy is refused while one is off, as the click written by hand is.
 */
export const modulesOfCopies = (elements: readonly UiElement[]): (string | undefined)[] =>
  elements
    .flatMap(flattened)
    .flatMap(one => (one.type === 'button' && one.onClick ? [moduleOfClick(one.onClick.kind)] : []))

/**
 * Why a patch's `onClick` cannot stand on an element of `type`, or null: a button's alone, a whole
 * `UiClick` or null — a setting misspelt would be lost on read, and the click with it.
 */
export function clickRefused(type: UiElementType, patch: Json): string | null {
  if (!('onClick' in patch) || patch.onClick === null || patch.onClick === undefined) return null
  if (type !== 'button') return `onClick: only a button has one, not a ${type}`
  const read = UiClick.safeParse(expandedPatch(patch).onClick)
  return read.success ? null : `onClick: ${z.prettifyError(read.error)}`
}

/**
 * The fields a patch writes, as dotted paths: what names its step in the history, so two edits of
 * one field in a row are one ⌘Z and an edit of the next field is another.
 */
export function patchKey(patch: Json, prefix = ''): string {
  return Object.keys(patch)
    .sort()
    .map(key => {
      const value = patch[key]
      return isPlainRecord(value) ? patchKey(value, `${prefix}${key}.`) : `${prefix}${key}`
    })
    .join(',')
}

/** An element named by its id or, failing that, by its name (the first in paint order). */
export function elementNamed(root: UiScreen, ref: string): UiElement | null {
  const all = flattened(root)
  return (
    all.find(element => element.id === ref) ?? all.find(element => element.name === ref) ?? null
  )
}
