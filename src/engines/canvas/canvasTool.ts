/**
 * Which tool the canvas is holding.
 *
 * On its own rather than beside the engine: `brush` needs to name the tools its table covers, and
 * the engine needs that table, which is a cycle even spelt `import type`. Nothing of the engine —
 * Pixi included — comes with the union, so a caller that only wanted a name still gets one.
 */
export type CanvasTool =
  | 'select'
  /**
   * The magic wand: a click selects the colour under it on the armed layer. Not a mode of
   * `select`, whose press drags a selection it lands in — the wand's always selects.
   */
  | 'wand'
  /**
   * The quick selection brush: a stroke grows the selection to the regions of like colour under
   * it, stopping at their edges — ⌥ takes them away. A brush, read by colour as the wand reads.
   */
  | 'quickSelect'
  | 'move'
  | 'crop'
  | 'shape'
  | 'brush'
  /**
   * The same gesture as the brush, with the edge the bundle promises it: a pencil is hard, and
   * nothing on screen sets that — which is why it is a tool rather than a mode of the brush.
   */
  | 'pencil'
  | 'text'
  | 'eraser'
  /**
   * The clone stamp: ⌥-click sets where it copies from, then a stroke lays the armed layer's own
   * pixels from there under the brush. The brush's disc, read elsewhere — so a tool of its own.
   */
  | 'clone'
  /**
   * The blur and sharpen brushes: a stroke softens, or crispens, the armed layer's own pixels
   * under the brush, as they stood at the press.
   */
  | 'blur'
  | 'sharpen'
  | 'fill'
  /** Dragged from one end to the other: the layer goes from the foreground to the background. */
  | 'gradient'
  | 'picker'
  | 'hand'
  /**
   * The pen: a click lays a corner anchor of the active vector path, a drag a smooth one with its
   * handles; it edits anchors and handles too, as Photoshop's pen does with ⌥ and ⌘.
   */
  | 'pen'
  /** Draws the picture's slices, and pulls them by their grips. */
  | 'slice'
  /** A click on a vector path sets a caption along it, Photoshop's type on a path. */
  | 'textPath'

/**
 * Whether a tool makes selections — what the options bar offers the four ways to combine for, and
 * what the arrows move the selection under.
 */
export const selectsWith = (tool: CanvasTool): boolean =>
  tool === 'select' || tool === 'wand' || tool === 'quickSelect'
