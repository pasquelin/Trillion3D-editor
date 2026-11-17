import type { Signature } from './shortcut'

/**
 * Which surface a command belongs to. Two surfaces legitimately want the same key — `Delete`
 * removes an actor in the level and a file in the Content Browser — and only one of them is
 * listening at a time. Without a scope the second binding would be unreachable.
 *
 * `global` is the editor itself: reachable from anywhere. Its bindings are the only ones that
 * clash with every other scope, which is what the conflict check reads.
 */
export type CommandScope =
  | 'global'
  | 'scene'
  | 'explorer'
  /**
   * A picture in its tab: the zoom keys, which the GUI page answers too under its own scope, and
   * the image editor's tools and brush size, which the level's own letters must not take.
   */
  | 'canvas'
  /**
   * An interface. Its own scope and not `scene`'s, as in AI Desktop Studio: ⌘Z in a GUI tab must
   * not reach the level's history.
   */
  | 'gui'
  /**
   * A Level Sequence's tab: the Sequence editor's keys — S keys, Space plays — which the level's own
   * keys (S scales there) must not take while the Sequence editor is the tab in front.
   */
  | 'sequenceEditor'
  /** A sky's tab: V and P, which the level's own keys must not take while it is in front. */
  | 'skybox'

/** The ten digits a camera bookmark is kept under: Ctrl and a digit places it, the digit jumps. */
type BookmarkDigit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'

export const BOOKMARK_DIGITS: readonly BookmarkDigit[] = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '0',
]

export type CommandId =
  | 'app.new'
  | 'project.new'
  | 'project.open'
  | 'project.openFolder'
  | 'project.import'
  | 'project.export'
  | 'project.close'
  | 'level.new'
  | 'level.save'
  | 'level.saveAs'
  | 'assets.import'
  | 'gui.new'
  | 'inputMap.new'
  | 'animationGraph.new'
  | 'levelSequence.new'
  | 'foliageType.new'
  | 'skybox.new'
  | 'image.new'
  | 'material.new'
  | 'particleSystem.new'
  | 'dataTable.new'
  | 'hlodLayer.new'
  | 'avatar.new'
  | 'script.new'
  | 'script.check'
  | 'game.export'
  | 'layout.reset'
  | 'app.settings'
  | 'app.shortcuts'
  | 'skybox.view'
  | 'skybox.probes'
  | 'scene.play'
  | 'scene.navigate'
  | 'scene.select'
  | 'scene.translate'
  | 'scene.rotate'
  | 'scene.scale'
  | 'scene.frame'
  | 'scene.snap'
  | 'scene.space'
  | 'scene.grid'
  | 'scene.stats'
  | 'scene.viewFront'
  | 'scene.viewBack'
  | 'scene.viewRight'
  | 'scene.viewLeft'
  | 'scene.viewTop'
  | 'scene.viewBottom'
  | 'scene.quad'
  | 'scene.group'
  | 'scene.rename'
  | 'scene.duplicate'
  | 'scene.delete'
  | 'scene.selectAll'
  | 'scene.deselect'
  | 'scene.findInContentBrowser'
  | 'scene.undo'
  | 'scene.redo'
  | 'scene.hide'
  | 'scene.showAll'
  | 'scene.isolate'
  | 'scene.display'
  | 'scene.copy'
  | 'scene.cut'
  | 'scene.paste'
  | 'scene.ungroup'
  | 'scene.attach'
  | 'scene.snapToFloor'
  | 'scene.selectChildren'
  | 'scene.selectDescendants'
  | 'scene.selectSameKind'
  | 'scene.gameView'
  | 'scene.immersive'
  | 'scene.frameFollow'
  | 'scene.projection'
  | 'scene.maximize'
  | 'scene.pilot'
  | 'scene.snapToView'
  | 'scene.lockMovement'
  | `scene.bookmarkSet${BookmarkDigit}`
  | `scene.bookmarkJump${BookmarkDigit}`
  | 'landscape.brushBigger'
  | 'landscape.brushSmaller'
  | 'landscape.strengthUp'
  | 'landscape.strengthDown'
  | 'landscape.falloffUp'
  | 'landscape.falloffDown'
  | 'explorer.open'
  | 'explorer.rename'
  | 'explorer.duplicate'
  | 'explorer.delete'
  | 'explorer.selectAll'
  | 'canvas.zoomIn'
  | 'canvas.zoomOut'
  | 'canvas.zoomFit'
  | 'canvas.zoomActual'
  | 'canvas.toolMove'
  | 'canvas.toolHand'
  | 'canvas.toolBrush'
  | 'canvas.toolPencil'
  | 'canvas.toolEraser'
  | 'canvas.brushSmaller'
  | 'canvas.brushLarger'
  | 'canvas.swapColors'
  | 'canvas.resetColors'
  | 'canvas.toolCrop'
  | 'canvas.toolSelectRectangle'
  | 'canvas.toolSelectEllipse'
  | 'canvas.toolSelectLasso'
  | 'canvas.toolSelectWand'
  | 'canvas.toolSelectQuick'
  | 'canvas.toolShapeRectangle'
  | 'canvas.toolShapeLine'
  | 'canvas.toolShapeArrow'
  | 'canvas.toolShapeEllipse'
  | 'canvas.toolShapePolygon'
  | 'canvas.toolShapeStar'
  | 'canvas.toolText'
  | 'canvas.toolClone'
  | 'canvas.toolHeal'
  | 'canvas.toolSpotHeal'
  | 'canvas.toolBlur'
  | 'canvas.toolSharpen'
  | 'canvas.toolFill'
  | 'canvas.toolGradient'
  | 'canvas.toolPicker'
  | 'canvas.toolPen'
  | 'canvas.toolSlice'
  | 'canvas.toolTextPath'
  | 'canvas.placeImage'
  | 'canvas.cropApply'
  | 'canvas.cropCancel'
  | 'canvas.endSubpath'
  | 'canvas.rulers'
  | 'canvas.guides'
  | 'canvas.snap'
  | 'canvas.grid'
  | 'canvas.clearGuides'
  | 'canvas.newLayer'
  | 'canvas.mergeDown'
  | 'canvas.flatten'
  | 'canvas.invertSelection'
  | 'canvas.fill'
  | 'canvas.clear'
  | 'canvas.nudgeLeft'
  | 'canvas.nudgeRight'
  | 'canvas.nudgeUp'
  | 'canvas.nudgeDown'
  | 'canvas.nudgeLeftFar'
  | 'canvas.nudgeRightFar'
  | 'canvas.nudgeUpFar'
  | 'canvas.nudgeDownFar'
  | 'canvas.lastFilter'
  | 'canvas.filterApply'
  | 'canvas.filterCancel'
  | 'gui.undo'
  | 'gui.redo'
  | 'sequenceEditor.addKey'
  | 'sequenceEditor.play'
  | 'sequenceEditor.toStart'
  | 'sequenceEditor.toEnd'
  | 'sequenceEditor.previousFrame'
  | 'sequenceEditor.nextFrame'
  | 'sequenceEditor.previousKey'
  | 'sequenceEditor.nextKey'
  | 'sequenceEditor.rangeStart'
  | 'sequenceEditor.rangeEnd'
  | 'sequenceEditor.delete'
  | 'sequenceEditor.keyAuto'
  | 'sequenceEditor.keyUser'
  | 'sequenceEditor.keyBreak'
  | 'sequenceEditor.keyLinear'
  | 'sequenceEditor.keyConstant'

/**
 * What a command is: where it applies, what it is called, what it does in plain words, and the
 * key it ships with. One table read by the menus, the keyboard, the tooltips and the settings
 * window: a command remapped in one place moves in all of them.
 */
export type CommandDescriptor = {
  id: CommandId
  scope: CommandScope
  titleKey: string
  helpKey: string
  /** What it ships with. `null` is legitimate: listed, searchable, waiting for a key. */
  defaultBinding: Signature | null
  /**
   * Runs again on every repeat of a held key, as a nudge or a brush's size steps on while held.
   * Absent: one press is one command, however long the key is held.
   */
  repeats?: true
  /**
   * Its chord reaches it from a focused field, which has no use for it: a picture's zoom, rulers,
   * guides, snap and grid, from its caption or from a number typed in Details. Absent, the chord
   * is the field's — ⌘Z undoes its typing, ⌘A picks its words, ⌘E merges no layer under the caret
   * —, unless the command is `global`, the editor's own (`reachesFromField`).
   */
  fromField?: true
}

/** The six commands that name a side of the level. */
export type SideViewCommand = Extract<
  CommandId,
  `scene.view${'Front' | 'Back' | 'Right' | 'Left' | 'Top' | 'Bottom'}`
>

export type ViewSide = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom'

export const VIEW_SIDE_OF: Record<SideViewCommand, ViewSide> = {
  'scene.viewFront': 'front',
  'scene.viewBack': 'back',
  'scene.viewRight': 'right',
  'scene.viewLeft': 'left',
  'scene.viewTop': 'top',
  'scene.viewBottom': 'bottom',
}

export function command(descriptor: CommandDescriptor): CommandDescriptor {
  return descriptor
}
