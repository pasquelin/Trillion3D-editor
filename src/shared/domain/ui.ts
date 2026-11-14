import { z } from 'zod'
import { OpenScene, SceneTravel, SequencePlaySettings } from '@/model/level'
import { isMemberOf } from '../guards'
import { DEFAULT_FONT, type FontRef } from './font'

/**
 * What a game interface IS — the model a `.ui.json` holds, read by the studio, by the runtime
 * and by the MCP alike.
 *
 * 🛑 **Nothing here names HTML, CSS or a Tailwind class.** A `panel` is a component of this
 * engine, and what it looks like on a screen belongs to whatever draws it — the same rule
 * `RenderPort.veil` states for a fade. A style spelt in classes would tie the format to one
 * renderer and make a Pixi or a world-space one impossible without rewriting every document.
 */
export const UiMode = z.enum(['screen', 'world'])
export type UiMode = z.infer<typeof UiMode>

/**
 * The thirteen, and the list is closed like `ComponentType` and `SceneNode['type']`: the
 * compiler holds it, MCP publishes it, the inspector derives a form from it.
 *
 * How a container ARRANGES its children is said by its type rather than by a field on every
 * element — a `stack` stacks, a `grid` grids, everything else places its children freely. The
 * two ways of spelling one thing is how a format grows a second answer to the same question.
 */
export const UiElementType = z.enum([
  'screen',
  'panel',
  'stack',
  'grid',
  'scroll',
  'spacer',
  'text',
  'image',
  'button',
  'progress',
  'slider',
  'input',
  'checkbox',
])
export type UiElementType = z.infer<typeof UiElementType>

/** Everything but the screen: a document holds exactly one, and it is the document. */
export const UiChildType = UiElementType.exclude(['screen'])

/**
 * Which types hold children. A `Record` rather than a list of the ones that do: a fourteenth
 * type does not compile until it has answered, where a list would leave it silently childless
 * — `children` emptied on every read, with the type itself reading perfectly well.
 */
export const HOLDS_CHILDREN: Record<UiElementType, boolean> = {
  screen: true,
  panel: true,
  stack: true,
  grid: true,
  scroll: true,
  button: true,
  spacer: false,
  text: false,
  image: false,
  progress: false,
  slider: false,
  input: false,
  checkbox: false,
}

export type UiSize = { width: number; height: number }

/** Where one element landed, in the space the layout was solved against. Absolute, never nested. */
export type UiBox = { x: number; y: number; width: number; height: number }

/**
 * Every element of a document, by id — what a renderer paints and what a pick reads.
 *
 * 🛑 The ONLY geometry of an interface. A renderer poses these boxes; it computes none of its
 * own, which is what lets a second renderer draw the same document the same way.
 */
export type UiBoxes = ReadonlyMap<string, UiBox>

export type UiPoint = { x: number; y: number }

export type UiEdges = { top: number; right: number; bottom: number; left: number }

/**
 * Pixels of the space the layout is solved against, or a share of the parent.
 *
 * 🛑 NOT scaled by `design`: nothing divides by that resolution, and a second renderer that
 * believed otherwise would disagree with `layoutOf` on every fixed size.
 */
export const UiLengthUnit = z.enum(['px', 'percent'])
export type UiLengthUnit = z.infer<typeof UiLengthUnit>

type UiLength = { unit: UiLengthUnit; value: number }

/**
 * How far an element reaches along one axis.
 *
 * `auto` is what the content asks for — the words of a text, the pixels of an image, the
 * children of a stack. `stretch` fills what the parent leaves, which is what an anchor spread
 * across two sides means elsewhere; spelling it as a SIZE keeps anchoring to one idea.
 */
export type UiSizing = { mode: 'fixed'; length: UiLength } | { mode: 'auto' } | { mode: 'stretch' }

export type UiExtent = { width: UiSizing; height: UiSizing }

/** The nine points of a box. What an element hangs FROM, and the point of itself it hangs BY. */
export const UiAnchor = z.enum([
  'topLeft',
  'top',
  'topRight',
  'left',
  'center',
  'right',
  'bottomLeft',
  'bottom',
  'bottomRight',
])
export type UiAnchor = z.infer<typeof UiAnchor>

export const UiAlign = z.enum(['start', 'center', 'end', 'stretch'])
export type UiAlign = z.infer<typeof UiAlign>

export const UiJustify = z.enum(['start', 'center', 'end', 'between', 'around'])
export type UiJustify = z.infer<typeof UiJustify>

/**
 * Where an element sits inside its parent. Distinct from what the PARENT does with its
 * children, which its own type says: confusing the two is how a layout gains two owners.
 */
export type UiPlacement = {
  anchor: UiAnchor
  pivot: UiAnchor
  /** From the anchor, in design pixels. Ignored by a parent that arranges its children. */
  offset: UiPoint
  size: UiExtent
  min: UiSize
  /** Zero means unbounded — a max of nothing is not a max of zero. */
  max: UiSize
  /** Width over height, held whatever the rest asks for. Zero means unheld. */
  aspect: number
  margin: UiEdges
  /** Share of what a stack has left over. Zero takes none. */
  grow: number
}

export type UiFill =
  | { kind: 'none' }
  | { kind: 'color'; color: string }
  | { kind: 'image'; assetId: string; fit: UiFit }

export const UiFit = z.enum(['contain', 'cover', 'fill', 'none'])
export type UiFit = z.infer<typeof UiFit>

type UiBorder = { width: number; color: string; radius: number }

export type UiStyle = {
  background: UiFill
  border: UiBorder
  opacity: number
  padding: UiEdges
}

export const UiTextAlign = z.enum(['left', 'center', 'right'])
export type UiTextAlign = z.infer<typeof UiTextAlign>

/** `font` is the studio's own reference, so an interface reads the faces a scene already does. */
export type UiText = {
  value: string
  font: FontRef
  size: number
  weight: number
  align: UiTextAlign
  color: string
  wrap: boolean
}

export type UiImage = { assetId: string; fit: UiFit; tint: string }

export const UiStackDirection = z.enum(['row', 'column'])
export type UiStackDirection = z.infer<typeof UiStackDirection>

export type UiStack = {
  direction: UiStackDirection
  gap: number
  align: UiAlign
  justify: UiJustify
  wrap: boolean
}

/** Rows follow from the children: a grid one names both ways over-constrains an inventory. */
export type UiGrid = { columns: number; gap: number; align: UiAlign }

export const UiScrollAxis = z.enum(['vertical', 'horizontal', 'both'])
export type UiScrollAxis = z.infer<typeof UiScrollAxis>

export type UiScroll = { axis: UiScrollAxis }

export type UiProgress = { value: number; min: number; max: number; fill: string; track: string }

export type UiSlider = { value: number; min: number; max: number; step: number }

export type UiInput = { value: string; placeholder: string; maxLength: number; secret: boolean }

export type UiCheckbox = { checked: boolean }

export const UiCursor = z.enum(['default', 'pointer', 'text', 'notAllowed'])
export type UiCursor = z.infer<typeof UiCursor>

/**
 * What a gesture on this element MEANS. `action` is the name `UiAction` carries, so a script
 * answers a word its author chose rather than an identifier the editor generated.
 */
export type UiInteraction = { action: string; focusable: boolean; cursor: UiCursor }

/** A change of scene as a click names it: a start misspelt is refused, not dropped. */
const ClickTravel = SceneTravel.strict()

/** Whether the interface the button belongs to closes once its click has run. */
const CloseInterface = z
  .boolean()
  .optional()
  .describe(
    'Closes the interface the button belongs to once its click has run, as game.ui.close does — a menu leaving the screen to the intro it plays or the scene it opens; off by default',
  )

/**
 * What a button does itself when clicked, no script needed, after the scripts heard its action:
 * take the player to a scene, as a trigger's door does, or play a sequence anew with a Sequence
 * Player's settings, as `game.playSequence` does — and close its interface, where it asks. What it
 * names may be left to choose: it then does nothing. Strict down to its scenes' starts, where a
 * sequence event's is not: a field an agent misspells is refused rather than lost.
 */
export const UiClick = z.discriminatedUnion('kind', [
  OpenScene.extend({
    travel: ClickTravel.optional().describe(OpenScene.shape.travel.description ?? ''),
    closeInterface: CloseInterface,
  }).strict(),
  SequencePlaySettings.extend({
    endScene: ClickTravel.optional().describe(
      SequencePlaySettings.shape.endScene.description ?? '',
    ),
    kind: z.literal('playSequence'),
    sequence: z
      .string()
      .optional()
      .describe(
        'The sequence played, as game.playSequence finds it — its .seq.json project path, its file name (Intro), or the name of a sequence player of the scene —, anew with the settings given here, each left out at its default — a play of it game.playSequence or an earlier click began is stopped first; absent, nothing plays',
      ),
    closeInterface: CloseInterface,
  }),
])
export type UiClick = z.infer<typeof UiClick>
/** What a button may do on click, by kind: its « On click » offers these, and nothing. */
export const UI_CLICK_KINDS = UiClick.options.map(option => option.shape.kind.value)

type UiElementBase = {
  id: string
  name: string
  visible: boolean
  enabled: boolean
  /** Editing only: a locked element is neither picked nor dragged. The runtime ignores it. */
  locked: boolean
  place: UiPlacement
  style: UiStyle
  interaction: UiInteraction
}

type UiChildren = { children: readonly UiElement[] }

export type UiScreen = UiElementBase & { type: 'screen' } & UiChildren

export type UiElement =
  | UiScreen
  | (UiElementBase & { type: 'panel' } & UiChildren)
  | (UiElementBase & { type: 'stack'; stack: UiStack } & UiChildren)
  | (UiElementBase & { type: 'grid'; grid: UiGrid } & UiChildren)
  | (UiElementBase & { type: 'scroll'; scroll: UiScroll } & UiChildren)
  | (UiElementBase & { type: 'spacer' })
  | (UiElementBase & { type: 'text'; text: UiText })
  | (UiElementBase & { type: 'image'; image: UiImage })
  /**
   * Children as well as words: a button wearing an icon is the ordinary case, not an exception.
   * `onClick`, what it does itself when clicked; absent, only what the scripts make of its action.
   */
  | (UiElementBase & { type: 'button'; text: UiText; onClick?: UiClick } & UiChildren)
  | (UiElementBase & { type: 'progress'; progress: UiProgress })
  | (UiElementBase & { type: 'slider'; slider: UiSlider })
  | (UiElementBase & { type: 'input'; input: UiInput })
  | (UiElementBase & { type: 'checkbox'; checkbox: UiCheckbox })

/**
 * Where a bound value comes FROM. Discriminated so a family can be added without touching a
 * document already on somebody's disk.
 *
 * 🛑 Two families, and both work. A `kind` the schema accepts and the runtime refuses is a
 * promise written into user files. Nothing here computes: a source NAMES a value, and a
 * calculation belongs to a script.
 */
export type UiBindingSource =
  | { kind: 'component'; entity: string; component: string; field: string }
  /** A value the running game holds — what `game.scene.keep(key, value)` writes. */
  | { kind: 'game'; path: string }

export type UiBinding = {
  element: string
  property: string
  source: UiBindingSource
  fallback: string | number | boolean | null
}

/**
 * 1. Bounded high when read: a file written by a later build answers `too-new` rather than
 * opening as if it were this one, since the next save would then flatten what it did not know.
 */
export const UI_VERSION = 1

/**
 * What a `.ui.json` names in its `$schema`, so an editor validates and completes one without
 * knowing this studio. Here rather than beside the Zod schema that generates the file: the file
 * layer stamps this on every write, and it must not pull a validator in to do so.
 */
export const UI_SCHEMA_URL = `https://www.aidesktopstudio.com/schema/ui-${UI_VERSION}.schema.json`

/**
 * Why a file did not open, told apart because the two need different words on screen: one says
 * « update the studio », the other « this file is damaged ». The same pair `game.json` keeps.
 */
export type UiTrouble = 'unreadable' | 'too-new'

/** What a read answers with. A troubled read still carries a document — an empty one. */
export type UiState = { document: UiDocument; trouble: UiTrouble | null }

/**
 * An interface, whole. The document's own id and title live in the studio envelope the file
 * layer stamps — carrying them here too would be a second answer free to disagree with the
 * folder, which is the defect `DocumentDescriptor` was moved out of the file name to close.
 */
export type UiDocument = {
  version: number
  mode: UiMode
  /**
   * The resolution the author draws at. A layout is solved against whatever viewport it is
   * handed and the anchors absorb the difference, so this is the editor's canvas and what a
   * preset names — never a factor anything divides by.
   */
  design: UiSize
  root: UiScreen
  bindings: readonly UiBinding[]
}

export const DESIGN_RESOLUTION: UiSize = { width: 1920, height: 1080 }

export const NO_EDGES: UiEdges = { top: 0, right: 0, bottom: 0, left: 0 }

export const AUTO_EXTENT: UiExtent = { width: { mode: 'auto' }, height: { mode: 'auto' } }

export const DEFAULT_PLACEMENT: UiPlacement = {
  anchor: 'topLeft',
  pivot: 'topLeft',
  offset: { x: 0, y: 0 },
  size: AUTO_EXTENT,
  min: { width: 0, height: 0 },
  max: { width: 0, height: 0 },
  aspect: 0,
  margin: NO_EDGES,
  grow: 0,
}

export const DEFAULT_STYLE: UiStyle = {
  background: { kind: 'none' },
  border: { width: 0, color: '#000000', radius: 0 },
  opacity: 1,
  padding: NO_EDGES,
}

export const DEFAULT_INTERACTION: UiInteraction = {
  action: '',
  focusable: false,
  cursor: 'default',
}

export const DEFAULT_TEXT: UiText = {
  value: '',
  font: DEFAULT_FONT,
  size: 16,
  weight: 400,
  align: 'left',
  color: '#ffffff',
  wrap: true,
}

export const DEFAULT_IMAGE: UiImage = { assetId: '', fit: 'contain', tint: '#ffffff' }

export const DEFAULT_STACK: UiStack = {
  direction: 'column',
  gap: 8,
  align: 'start',
  justify: 'start',
  wrap: false,
}

export const DEFAULT_GRID: UiGrid = { columns: 4, gap: 8, align: 'start' }

export const DEFAULT_SCROLL: UiScroll = { axis: 'vertical' }

export const DEFAULT_PROGRESS: UiProgress = {
  value: 1,
  min: 0,
  max: 1,
  fill: '#4aa3ff',
  track: '#2a2a2a',
}

export const DEFAULT_SLIDER: UiSlider = { value: 0, min: 0, max: 1, step: 0.01 }

export const DEFAULT_INPUT: UiInput = {
  value: '',
  placeholder: '',
  maxLength: 0,
  secret: false,
}

export const DEFAULT_CHECKBOX: UiCheckbox = { checked: false }

/** A screen fills whatever it is shown on, which is what makes the design resolution a REFERENCE. */
export const SCREEN_PLACEMENT: UiPlacement = {
  ...DEFAULT_PLACEMENT,
  size: { width: { mode: 'stretch' }, height: { mode: 'stretch' } },
}

export const isUiElementType = isMemberOf(UiElementType.options)

export function holdsChildren(type: UiElementType): boolean {
  return HOLDS_CHILDREN[type]
}
