import { mdiClose } from '@mdi/js'
import type { IDockviewPanelHeaderProps } from 'dockview-react'
import type { TFunction } from 'i18next'
import { useEffect, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ContextMenu } from '@/components/ContextMenu'
import { InlineRename } from '@/components/InlineRename'
import { renderMenuRows } from '@/components/menuRows'
import { ToolButton } from '@/components/ToolButton'
import { UiIcon } from '@/components/UiIcon'
import { languageOf } from '@/features/code/codeModels'
import { documentFace, KIND_ICON } from '@/features/content/kindStyle'
import { isHeldElsewhere } from '@/features/document/documentKinds'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM, TIP_BOTTOM } from '@/helpers/tooltip'
import { useContextMenu } from '@/hooks/useContextMenu'
import { useDocumentModified } from '@/hooks/useDocumentModified'
import { assetKindOf } from '@/model/project'
import { documentOf, useTabToRename } from '../documents'
import { closeTab, documentTabMenuRows, renameDocument } from './documentTabMenu'

/**
 * The picture in front of a tab's title, and the sentence a reader hears in its place — ADS's
 * `glyphOf`. The editor has no workspaces: the glyph is the one the Content Browser gives the
 * file (`kindStyle.ts`), so one tab strip reads for a level, a script and a picture side by side.
 */
type TabGlyph = { icon: string; label: string }

function glyphOf(documentId: string, t: TFunction): TabGlyph | null {
  const document = documentOf(documentId)
  if (!document) return null
  const kind = assetKindOf(document.path)
  const icon = documentFace(kind)?.icon ?? KIND_ICON[kind]
  switch (document.kind) {
    case 'level':
      return { icon, label: t('documents.kinds.level') }
    case 'gui':
      return { icon, label: t('documents.kinds.gui') }
    case 'image':
      return {
        icon,
        label: t(kind === 'video' ? 'documents.kinds.video' : 'documents.kinds.image'),
      }
    // ADS's file views wear their role's glyph — the gamepad, the runner — and name their kind.
    case 'inputMap':
      return { icon, label: t('documents.kinds.inputMap') }
    case 'animationGraph':
      return { icon, label: t('documents.kinds.animationGraph') }
    case 'levelSequence':
      return { icon, label: t('documents.kinds.levelSequence') }
    case 'material':
      return { icon, label: t('documents.kinds.material') }
    case 'particleSystem':
      return { icon, label: t('documents.kinds.particleSystem') }
    case 'dataTable':
      return { icon, label: t('documents.kinds.dataTable') }
    case 'skybox':
      return { icon, label: t('documents.kinds.skybox') }
    case 'hlodLayer':
      return { icon, label: t('documents.kinds.hlodLayer') }
    case 'physicsAsset':
      return { icon, label: t('documents.kinds.physicsAsset') }
    case 'audio':
      return { icon, label: t('documents.kinds.audio') }
    case 'character':
      // Any model opens here, a car as well as a person: it says what it is, a model.
      return { icon: KIND_ICON.model, label: t('documents.kinds.model') }
    case 'model':
      return { icon, label: t('documents.kinds.model') }
    case 'pawn':
      return { icon, label: t('documents.kinds.pawn') }
    case 'code':
      // Any text file opens here: a script says so, JSON and Markdown say their language.
      return {
        icon,
        label:
          kind === 'script'
            ? t('documents.kinds.script')
            : t(`code.languages.${languageOf(document.path)}`),
      }
  }
}

/**
 * A document's tab — ADS's `DocumentTab`.
 *
 * Dockview's own close button removes the panel and nothing else — it cannot ask about unsaved
 * work. The cross drawn here goes through `closeTab` instead. Drag lives on `.dv-tab`, which
 * Dockview owns.
 */
export function DocumentTab(props: IDockviewPanelHeaderProps) {
  const { t } = useTranslation()
  const [title, setTitle] = useState(props.api.title ?? '')
  const modified = useDocumentModified(props.api.id)
  const [renaming, setRenaming] = useState(false)
  const menu = useContextMenu()
  const glyph = glyphOf(props.api.id, t)
  const askedToRename = useTabToRename(state => state.id === props.api.id)
  // A document held in another file (an image a model carries) is named by that file: its tab has
  // no name of its own to change.
  const held = documentOf(props.api.id)
  const renamable = !held || !isHeldElsewhere(held.kind, held.path)

  // A double-click whose second click found the tab gone from under it (`documents.ts`).
  useEffect(() => {
    if (!askedToRename) return
    useTabToRename.setState({ id: null })
    if (renamable) setRenaming(true)
  }, [askedToRename, renamable])

  // Dockview owns the title and says when it changes: a level saved under a new name, a file
  // renamed from its tab.
  useEffect(() => {
    setTitle(props.api.title ?? '')
    const watch = props.api.onDidTitleChange(event => setTitle(event.title))
    return () => watch.dispose()
  }, [props.api])

  const close = (event: MouseEvent): void => {
    // Dockview reads a click on the tab as "activate me"; this one is not that.
    event.stopPropagation()
    closeTab(props.api.id)
  }

  const commitRename = (name: string): void => {
    setRenaming(false)
    void renameDocument(props.api.id, name)
  }

  /**
   * The field takes the whole tab while it is open — the drag, the close button and the glyph
   * all step aside. Leaving a title mounted under a field would have a rename begin a drag on the
   * first pointer move.
   */
  if (renaming && title)
    return (
      <span className="flex-1 px-1">
        <InlineRename
          value={title}
          label={t('documents.renameLabel')}
          onCommit={commitRename}
          gauge="inline"
        />
      </span>
    )

  return (
    <span
      className="flex min-w-0 flex-1 items-center"
      data-document-tab={props.api.id}
      onContextMenu={menu.open}
    >
      {glyph && (
        // A hint and no `aria-label`: the tab's own title is its accessible name, and one set
        // here would replace it (WCAG 2.5.3). The sentence is what the glyph cannot spell.
        <span className="flex shrink-0 items-center" {...HINT_BOTTOM(glyph.label)}>
          <UiIcon path={glyph.icon} size={14} className="text-muted" />
        </span>
      )}
      {/* Double-click renames, as it does in the Outliner and the Content Browser — the gesture
          a title one can edit is expected to answer. */}
      <span
        data-document-title
        className="flex min-w-0 flex-1 items-center gap-0.5 px-1"
        onDoubleClick={() => renamable && setRenaming(true)}
      >
        <span className={cn('min-w-0 truncate', modified && 'font-semibold')}>{title}</span>
        {modified ? <span className="text-accent-ink shrink-0">*</span> : null}
      </span>
      {/* Same footprint as the cross it replaces, so a tab does not change width for having
          its own close button. */}
      <ToolButton
        icon={mdiClose}
        label={t('documents.close')}
        tooltip={TIP_BOTTOM}
        variant="header"
        iconSize={12}
        className="mr-1 size-4 shrink-0 self-center"
        onClick={close}
      />
      {menu.at && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {renderMenuRows(
            documentTabMenuRows({
              documentId: props.api.id,
              t,
              onRename: () => setRenaming(true),
            }),
            menu.close,
          )}
        </ContextMenu>
      )}
    </span>
  )
}
