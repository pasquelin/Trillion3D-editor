import { cn } from '@/helpers/cn'

export const PANEL_INSET = 'p-2'

/**
 * What stays at the foot of a panel's scrolling body, its main button above all. Opaque: the rows
 * scroll under it. Under `PANEL_SCROLL`, never out of it: it belongs to the form it submits.
 */
export const PANEL_FOOT = 'bg-panel sticky bottom-0 z-10 p-2'

/** What a choice nobody made reads, in a list that can stand empty. */
export const UNCHOSEN = '—'

/**
 * A panel's scrolling body. The right padding is the point: on macOS the scrollbar is drawn
 * OVER the content rather than beside it, and with no room reserved it lands on the last column
 * of every row — which in an inspector is the value one is trying to read.
 */
export const PANEL_SCROLL = 'flex min-h-0 flex-1 flex-col overflow-y-auto pe-2'

/**
 * What a row of a list opens onto, drawn UNDER it and inside the list. Indented past the column
 * the chevron stands in, so what a row says lines up with its own name rather than with the edge
 * of the panel — the reading a tree gives its children.
 */
export const ROW_DETAIL = 'flex flex-col pb-1 ps-4'

/**
 * The stacked box a panel puts ABOVE what it acts on — a bar of filters, a message being written.
 * Ruled off rather than spaced: the body scrolls under a boundary, and a gap would let the first
 * row of a list read as part of the controls.
 */
export const PANEL_HEAD = 'border-border flex flex-col gap-2 border-b p-2'

/**
 * The rule under a titled section of a column — the library's families, the empty centre's recent
 * documents —, so a heading reads as starting a run. The last of a run draws none: the column's
 * own edge closes it.
 */
export const SECTION_RULE = 'border-border border-b last:border-b-0'

/**
 * A section that gives way to what follows it in its column: it shrinks down to its heading rather
 * than pushing its neighbours out of sight, and its list (`WindowNav`) scrolls on its own inside.
 *
 * 🛑 The floor is the heading's height (`PropertySectionHead`, one control high), written out:
 * `min-h-0` let the section reach 0 px and its heading slide under the next block, and no
 * automatic minimum can stand in — a browser sizes a flex or grid item's content-based minimum by
 * laying it out whole, list included (`minmax(0, 1fr)` rows too), so it would never shrink at all.
 * `box-content` keeps its rule (`SECTION_RULE`) outside that floor rather than over the heading.
 */
export const SECTION_YIELDS = 'box-content flex min-h-(--sc-control) flex-col'

/** A block set off from the one above it — the same boundary as `PANEL_HEAD`, drawn on top. */
export const PANEL_SECTION = 'border-border flex flex-col gap-2 border-t pt-2'

/**
 * The same boundary as `PANEL_HEAD`, drawn across ONE line. The room around it stays with the
 * caller: no two that wear it pad alike.
 */
export const PANEL_BAR = 'border-border flex items-center gap-2 border-b'

/**
 * The body of a titled run of properties, under the heading `PropertySection` folds.
 *
 * No zebra fill, and the reason is the PARITY, not the colour: `nth-child` counts DOM children
 * rather than property lines, so a button row takes a band and unfolding a vector flips everything
 * below it. The contrast half is measured in `tokens.test.ts`.
 */
export const PROPERTY_BODY = 'flex flex-col gap-2 px-2 pt-1 pb-2'

/**
 * One repeated sub-item of a property section — a binding, a transition, a parameter, a
 * condition: a block one can see the edges of, with its own name and its own bin.
 *
 * 🛑 It sits INSIDE the body's inset rather than cancelling it: pulled back to the plate's own
 * edge, the block touched it on three sides and read as a band cut out of the section instead of
 * a thing standing in it. What its labels then owe the fields above them is one indent, which is
 * what a block one can see the edges of is allowed to cost.
 */
export const FIELD_BLOCK =
  'border-border bg-surface flex flex-col gap-2.5 rounded-(--radius-sc-md) border p-2.5'

/**
 * The same block, one step further in — a condition inside a transition.
 *
 * 🛑 Written out in FULL rather than derived from the one above: Tailwind scans the SOURCE for
 * class names, and a fill composed at runtime generates nothing of its own.
 */
export const FIELD_BLOCK_NESTED =
  'border-border bg-panel flex flex-col gap-2.5 rounded-(--radius-sc-md) border p-2.5'

/**
 * One item READ rather than edited — a state of an animation graph, an action of an input map, as
 * the simple view of a script document lists them.
 *
 * 🛑 Tighter than `FIELD_BLOCK` on purpose: a block one reads carries a line and a badge, not a
 * column of controls, and the field block's breathing left it floating. Written out in full for
 * the same reason as the block above — Tailwind scans the source.
 */
export const READING_BLOCK =
  'border-border bg-surface flex flex-col gap-1.5 rounded-(--radius-sc-md) border p-2'

/**
 * A picture standing in a property FIELD — the texture a slot holds, the map a model carries.
 * A picture standing in a ROW is not this: `Row` sizes its own, see `ROW_MEDIA_CONTROL`.
 */
export const FIELD_THUMBNAIL = 'size-(--sc-control)'

/**
 * The space between a chooser field's columns, and between its tools: `--sc-field-gap`, which
 * `--sc-field-tools` counts too, so the room kept for the tools is the room they take.
 */
export const FIELD_GAP = 'gap-(--sc-field-gap)'

/**
 * The columns a chooser field lays out after its name — its glyph, its control, its tools when it
 * has some — so a plain select standing among asset fields starts where they do (`FieldColumns`).
 */
export const FIELD_COLUMNS = cn('flex min-w-0 flex-1 items-center', FIELD_GAP)

/** The box a field keeps for the glyph of what it holds: the picture's box, drawn with a glyph. */
export const FIELD_GLYPH = cn(
  FIELD_THUMBNAIL,
  'grid shrink-0 place-items-center rounded-(--radius-sc-sm)',
)

/** The glyph itself, at the size a header's tool draws its own (`--sc-icon-header`). */
export const FIELD_GLYPH_DRAWN = 'flex size-(--sc-icon-header)'

/**
 * The ink of a glyph that says what a field would hold rather than what it holds: an empty
 * field's kinds, a list on « none ». Drawn all the same, so no row of a group shows a hole.
 */
export const FIELD_GLYPH_QUIET = 'text-muted'

/**
 * The room a chooser field keeps for its tools — ← 🔍 ↗ of an asset field, `--sc-field-tool-count`
 * of them, one in a narrow section (`FIELD_SECTION`) —, drawn on a row that has tools alone: a
 * list has none and spans to the end of the control zone, where the tools end and the number
 * fields too. `field-tools` counts the room where it stands (`index-components.css`).
 */
export const FIELD_TOOLS = cn(
  'field-tools flex w-(--sc-field-tools) shrink-0 items-center justify-end',
  FIELD_GAP,
)

/**
 * A section's body, the width its rows' tools are counted by: narrow, a file field keeps one tool's
 * room and folds its tools into « ⋯ » (`index-components.css`, `@container`).
 */
export const FIELD_SECTION = 'field-section'

/**
 * A file field's tools as buttons, shown while its section is wide enough for them: a `contents`
 * box, so they stand in the room's own flex and gap; the narrow section hides it.
 */
export const FIELD_TOOLS_SPREAD = 'field-tools-spread contents'

/** The same tools folded into one « ⋯ », shown in their place while the section is narrow. */
export const FIELD_TOOLS_FOLDED = 'field-tools-folded'

/**
 * What a plain list gives way of in a section too narrow for it to read beside the glyph's column —
 * its default glyph —, so it spans the control as without it: reading the choice wins over lining
 * up (`index-components.css`, `@container`).
 */
export const FIELD_COLUMNS_YIELD = 'field-columns-yield'

/** A glyph that points along the reading, an arrow, turned over right to left: button and row. */
export const RTL_MIRRORED = 'rtl:-scale-x-100'

/** The tools greyed together while the field waits (`GreyedGroup`): spaced as when they act. */
export const FIELD_TOOLS_GREYED = cn('flex items-center', FIELD_GAP)

/**
 * The box a row keeps for its picture, and the height the line itself measures — paired, because
 * one is the other less `--sc-row-pad`. `Row` picks the pair from what it carries; no caller
 * sizes a row's picture, which is how four sizes and four paddings became one of each.
 */
export const ROW_CONTROL = 'min-h-(--sc-control)'
export const ROW_STACKED = 'min-h-(--sc-row-stacked)'
export const ROW_PICTURE = 'min-h-(--sc-row-media)'

const ROW_MEDIA_BOX = 'flex shrink-0 items-center justify-center'

/**
 * The box a row keeps for its picture: the line it stands in, less `--sc-row-pad` top and bottom.
 *
 * 🛑 Written out in FULL three times rather than built by a helper: Tailwind scans the SOURCE for
 * class names, so a string assembled at runtime generates nothing and the picture blows up to its
 * natural width. The `_` around the minus is the space `calc` requires, as Tailwind spells it.
 *
 * The fallback is the line's own shape, for a host that publishes no `--sc-row-height`: getting
 * THAT wrong is what left the model picker at 20px.
 */
export const ROW_MEDIA_CONTROL = `${ROW_MEDIA_BOX} size-[calc(var(--sc-row-height,var(--sc-control))_-_2*var(--sc-row-pad))]`
export const ROW_MEDIA_STACKED = `${ROW_MEDIA_BOX} size-[calc(var(--sc-row-height,var(--sc-row-stacked))_-_2*var(--sc-row-pad))]`
export const ROW_MEDIA_PICTURE = `${ROW_MEDIA_BOX} size-[calc(var(--sc-row-height,var(--sc-row-media))_-_2*var(--sc-row-pad))]`

/**
 * One property row of an inspector: a label of fixed width, then the control it names.
 *
 * The gap is two, never one: at one the label, the track and the number read as a single
 * run-on string rather than as three things. It is the studio's spacing, applied throughout.
 */
export const FIELD_ROW = 'flex min-h-(--sc-control) min-w-0 items-center gap-2 text-tiny'

/**
 * The room every property line keeps at its end — two controls wide, which is the most any of them
 * asks for. It leans into the panel's own padding so the GLYPHS land on the column the fields end
 * on: a button's box already ends there, but its 14px icon sits centred in a wider square.
 */
export const ROW_ACTIONS =
  'flex w-(--sc-row-actions) shrink-0 items-center justify-end -me-(--sc-row-action-bleed)'

/**
 * One empty place at the END of that room. Only ever needed there: `justify-end` already puts a
 * lone button on the last place, so a spacer BEFORE one moves nothing.
 */
export const ROW_ACTION_SPACER = 'size-(--sc-control) shrink-0'

/** The hexadecimal a colour swatch is read out as. Published so its guard can import it. */
export const COLOR_READOUT = 'text-muted text-mini min-w-0 flex-1 truncate font-mono uppercase'

/**
 * What a form field explains about itself, under its control.
 *
 * 🛑 Its own voice, and that is the whole point: written as `text-muted` like the NAME above it,
 * measured at the same colour and the same weight one pixel apart, a description read as a second
 * label — `SettingLine` separates the two on both axes, and this is the dock's way of saying it.
 */
export const FIELD_HELP = 'text-muted text-tiny'

/**
 * The NAME of a form field, which is not muted: it is what the field IS, where the help under it
 * is an aside. The settings say it with weight and full colour; a dock says it the same way.
 */
export const FIELD_NAME = 'text-text text-xs font-medium'

/**
 * One width for a whole section, shared with `PropertyRow` so both families of line start on one
 * column. A SHARE of the row, capped and NOT floored: a fixed width truncated in a wide panel, and
 * a floor of eighty overflowed a side zone dragged to its 140px minimum by 21px, measured.
 *
 * The edge is what makes it read as a column rather than a word standing before a control;
 * `PropertyLabel` wears it and stretches, so the rule runs the row's whole height.
 */
export const FIELD_LABEL =
  'text-muted border-border w-(--sc-label-share) max-w-(--sc-label-max) shrink-0 border-e pe-2'

/**
 * The box a value is written in — border, fill, corners, height and focus ring — worn by every
 * text field (`Input`) and by a slider row's box (`SliderBox`), so the two read as one kind.
 *
 * `w-full min-w-0` over the plugin's `clamp(3rem, 20rem, 100%)`: a field here sits in a row that
 * has already decided its width, the clamp cut it at 20rem inside wide panels, and a flex child
 * sized to its content pushes the row wider than the panel holding it.
 */
export const FIELD_BOX = 'input input-sm w-full min-w-0'

/**
 * The rail of a bar's slider (`Slider`), not a row's: the rail sits absolute inside it, the
 * input covers it whole.
 */
export const SLIDER_TRACK = 'relative h-(--sc-control) min-w-0'

/**
 * That input, stripped of the track the browser would draw with it. The thumb comes from
 * `slider-handle` in `index.css`, a pseudo-element being out of reach of a class written here.
 */
export const SLIDER_HANDLE = 'slider-handle absolute inset-0 m-0 size-full'

/**
 * Both ends of one gesture. Everything a field emits between them is one thing the user did,
 * and whoever owns the value is expected to keep exactly one history entry for it.
 */
export type GestureProps = {
  onGestureStart?: () => void
  onGestureEnd?: () => void
}

/**
 * The name a script drives a control by — never a translated word, and never a DOM id. A composed
 * one extends its parent's: `${scId}.min`, `${scId}.x`. `pilotable.test.ts` holds the rule.
 */
export type FieldHandle = {
  scId?: string
}

/**
 * Puts a property back where it started. Absent means it already stands there — the button is
 * still drawn, and inert: drawn only when it acts, it narrowed the field under the pointer.
 */
export type FieldReset = {
  onReset?: () => void
}

/**
 * A value the user types into: the generation form's fields and the inspector's. Its own shape
 * — bordered, tighter corners — because a field is something to fill in, not a bar control.
 */
export const FIELD =
  'bg-surface border-border text-text h-(--sc-control) rounded-(--radius-sc-sm) border px-2'

/**
 * The surface a menu wears. The SKIN only — never where it sits, and never whether it is raised:
 * a menu that sits IN a form is one of its fields, and a shadow there says it left the page.
 *
 * Its width is left to the caller: a flyout is as wide as its anchor suggests, a menu in a form
 * as wide as the form.
 */
export const MENU_SURFACE = cn(
  'border-border bg-surface flex flex-col gap-0.5',
  'rounded-(--radius-sc-lg) border p-1',
)

/** The same, off the page — for a surface its host places but that reads as floating. */
export const MENU_RAISED = cn(MENU_SURFACE, 'shadow-(--sc-shadow-floating)')

/**
 * The same again, placed by itself, for a menu that HANGS. Above the MODALS (`z-60`), not merely
 * above the panels: measured on the new-document dialog, whose tree came out cut in half behind
 * its own scrim.
 */
export const MENU_FLOATING = cn(MENU_RAISED, 'fixed z-70')

/**
 * The list a status-line flyout raises — the tasks, the generations: a ceiling and a width, as AI
 * Desktop Studio sizes them, and the room its scrollbar is drawn in on macOS.
 */
export const STATUS_FLYOUT_LIST = 'max-h-80 w-80 overflow-auto pe-2'

/**
 * Where a workspace's own bar floats over its pane. The image and the 3D space put it in the
 * same corner with the same inset, and a bar that moves has to move in both.
 *
 * The inset only, never the skin: the shared bar wears that.
 */
export const PANE_TOOLBAR = 'absolute top-2 start-2'

/**
 * A workspace's bar laid along the foot of its pane rather than its head — the transport of a
 * model's motions: over the view, so the view keeps its size while the bar comes and goes. Narrower
 * than the pane, it wraps rather than run past the far edge.
 */
export const PANE_TOOLBAR_FOOT = 'absolute bottom-2 start-2 max-w-[calc(100%-1rem)] flex-wrap'

/**
 * A canvas the engine draws on. The engine resizes its image a frame or more after the box: until
 * then the old one is cropped rather than stretched, and the new one lands on it at the same scale.
 */
export const ENGINE_CANVAS = 'object-cover'

/**
 * The transparency checker, as one repeating gradient: no image, and no hex. What shows nothing
 * has to be told from what is painted, for a picture and for an interface drawn over a game.
 */
export const TRANSPARENCY_CHECKER =
  'bg-[length:16px_16px] bg-[image:repeating-conic-gradient(var(--color-chassis)_0_25%,var(--color-panel)_0_50%)]'

/**
 * The same for a column long enough to outgrow its pane: it wraps rather than being cut. The rules
 * between groups keep the width they have in ONE column (`w-4/5` of it): as a share of a wrapped bar
 * they would widen the first column and push the second out.
 */
export const PANE_TOOLBAR_COLUMN = `${PANE_TOOLBAR} max-h-[calc(100%-1rem)] flex-wrap content-start [&>span]:w-[calc(var(--sc-control)*0.8)]`

/**
 * A surface laid beside that column rather than under it — the snap bar, the picture's options
 * bar. The offset is a gauge (`--sc-pane-aside`) and not a number here: it follows `--sc-control`,
 * so a change of density cannot leave the two overlapping. Once the column is measured, wrapped
 * into two on a short pane, `besideColumn` moves the bar past it. Narrower than the pane, the bar
 * wraps rather than run past the far edge, which keeps the pane's inset.
 */
export const PANE_TOOLBAR_ASIDE =
  'absolute top-2 start-(--sc-pane-aside) max-w-[calc(100%-var(--sc-pane-aside)-0.5rem)] flex-wrap'

/**
 * A form a bar's flyout holds — the sliders and switches a menu of the options bar or the snap bar
 * opens on: its rows a gap apart, and at its end the room `PANEL_SCROLL` keeps, which the reset
 * of each row leans into (`ROW_ACTIONS`). Its width is the caller's: as wide as its longest name.
 */
export const FLYOUT_FORM = 'flex flex-col gap-2 p-1 pe-2'

/**
 * The word a bar sets beside its buttons: which take is loaded, which half of a pair this
 * monitor is, how far along the playhead sits. It answers a question asked OF the bar, so it
 * takes the muted ink rather than the ink of something to reach for.
 *
 * `Timecode` wears it too, under its own figures. The label and the time sit in the same bar,
 * inches apart, and a shade drifting between them would read as two ranks of information where
 * there is one.
 */
export const TOOLBAR_LABEL = 'text-muted text-tiny px-1'

/**
 * The word that divides a LIST into groups — a git stage, the side of a comparison, a set of
 * parameters. Small caps rather than a heavier weight: `PropertySection` takes the weight instead,
 * and the two are a rank apart on purpose, an inspector titling more often than a list does.
 */
export const PANEL_GROUP_LABEL = 'text-muted text-tiny tracking-wide uppercase'

/** The same word sharing its line with a control, which is what asks for the weight as well. */
export const PANEL_GROUP_LABEL_WIDE = cn(PANEL_GROUP_LABEL, 'min-w-0 flex-1 truncate font-medium')

/**
 * The corners a tile cuts, without the plate behind them — for a tile that draws a SHAPE rather
 * than a picture. A folder is the case: a frame bounds a picture that may be pale or transparent,
 * and a silhouette needs no bounding.
 */
export const MEDIA_SHAPE = 'overflow-hidden rounded-(--radius-sc-sm)'

/** The frame every picture sits in, so a tile and a thumbnail cut their corners the same way. */
export const MEDIA_FRAME = `border-border bg-surface border ${MEDIA_SHAPE}`

/**
 * The plate a block of the HOME stands on, and the heading it wears.
 *
 * The home is a page of blocks rather than a dock, so its surface is its own — and it is a
 * surface the two bands had each written out by hand, down to the padding. A third block is what
 * made that a copy.
 */
export const HOME_BLOCK = 'bg-surface flex flex-col gap-2 rounded-(--radius-sc-lg) p-3'

export const HOME_BLOCK_HEADING = 'text-muted text-mini m-0 font-semibold tracking-wider uppercase'

/**
 * The plate a mark sits on in the corner of a tile — never WHICH corner, which is each mark's
 * own business.
 *
 * Two of them share a tile: what an asset IS on one side, where it LIVES on the other. Written
 * once because a picture can be pale, dark or busy under either of them, and one plate drifting
 * from the other would make two answers to the same tile read as two different kinds of thing.
 */
export const TILE_MARK = 'bg-chassis/75 rounded-(--radius-sc-sm) p-px'

/**
 * A control laid over a shelf's artwork — the carousel's arrows, the button a tile puts in its
 * corner. Hidden until the shelf is hovered: a control permanently over the picture hides part
 * of what the shelf exists to show. Gauge, tone and corner stay with the caller.
 *
 * Written once because the groups it reveals itself on are declared by `Carousel` and by
 * `ShelfTile`, and read from files that never import either: a copy of the class is a copy of
 * those names, going stale in silence.
 *
 * Two groups because the same tile is read in both shapes now: a band scrolled sideways on the
 * home, where hovering anywhere in the shelf brings up every corner at once, and a grid in a
 * panel column, which has no carousel around it to hover.
 */
export const SHELF_OVERLAY = cn(
  'border-border bg-panel/90 absolute z-10 flex cursor-pointer items-center justify-center',
  'rounded-full border opacity-0 transition-opacity group-hover/carousel:opacity-100',
  'group-hover/tile:opacity-100',
)

/**
 * How a status reads. The caller names the MEANING — queued, running, cached, failed — and the
 * colour stays here: the jobs bar and the media import both say "this one went wrong", and they
 * must say it in the same red.
 */
export type StatusTone = 'muted' | 'accent' | 'success' | 'warning' | 'danger'

export const TONE_TEXT: Record<StatusTone, string> = {
  muted: 'text-muted',
  // The ink, never the fill: this map only ever paints words, and the fill misses the contrast
  // threshold on all three surfaces a status is read on.
  accent: 'text-accent-ink',
  success: 'text-success',
  // What is waiting on the user, which is neither in flight nor wrong: an approval painted with
  // `accent` read as "running" beside the nodes that really were.
  warning: 'text-warning',
  danger: 'text-danger',
}
