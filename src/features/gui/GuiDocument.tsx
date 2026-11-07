import type { IDockviewPanelProps } from 'dockview-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandScope } from '@shared/domain/command'
import { UI_RESOLUTIONS, isUiResolutionId, uiResolutionOf } from '@shared/domain/uiResolution'
import { PANE_TOOLBAR_COLUMN } from '@/components/styles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { act } from '@/core/actions/registry'
import { markDocumentModified, useFrontPath, type DocumentParams } from '@/features/shell/documents'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { useDocumentKeys, type DocumentKeys } from '@/hooks/useDocumentKeys'
import { guiOf, isGuiDirty, useGuis } from '@/stores/gui'
import { ensureGui } from './guiFiles'
import { GuiStage } from './GuiStage'
import { GUI_ADD_TOOL, GUI_RESOLUTION_TOOL, GUI_TOOLS, type GuiActionId } from './guiTools'

/**
 * What each button of the bar does: the action it runs. A `Record` over the closed list, so a tool
 * added to `GUI_TOOLS` does not compile until it says what pressing it means.
 */
const ACTS: Record<GuiActionId, { action: string; input?: Record<string, unknown> }> = {
  'gui.duplicate': { action: 'gui.duplicateElements' },
  'gui.group': { action: 'gui.groupElements' },
  'gui.delete': { action: 'gui.removeElements' },
  'gui.lock': { action: 'gui.setFlag', input: { flag: 'locked' } },
  'gui.zoomIn': { action: 'gui.view', input: { zoom: 'in' } },
  'gui.zoomOut': { action: 'gui.view', input: { zoom: 'out' } },
  'gui.fit': { action: 'gui.view', input: { zoom: 'fit' } },
  'gui.actual': { action: 'gui.view', input: { zoom: 'actual' } },
}

const isActionId = (id: string): id is GuiActionId => Object.hasOwn(ACTS, id)

/**
 * The keys an interface answers while its tab is in front. Its own `gui` scope for ⌘Z, as in ADS
 * — the level's history is not reached. The level's own keys — duplicate, delete, deselect — act
 * on the interface instead, and save saves whatever is in front, as ADS's `document.save` does.
 */
const KEYS: DocumentKeys = {
  'gui.undo': { action: 'gui.undo' },
  'gui.redo': { action: 'gui.redo' },
  'scene.duplicate': { action: 'gui.duplicateElements' },
  'scene.delete': { action: 'gui.removeElements' },
  'scene.deselect': { action: 'gui.select', input: { ids: [] } },
}

const SCOPES: readonly CommandScope[] = ['gui', 'global', 'scene']

type Phase = 'loading' | 'ready' | 'missing'

/**
 * A game interface, open for editing — ADS's `GuiDocument`: the interface's tool bar and the page.
 * Its tree is the Outliner's and its properties the Details panel's while this tab is in front.
 */
export function GuiDocument({ params }: IDockviewPanelProps<DocumentParams>) {
  const { t } = useTranslation()
  const path = params.path
  const [phase, setPhase] = useState<Phase>('loading')
  const front = useFrontPath('gui') === path
  const design = useGuis(state => guiOf(state, path).document.design)
  const dirty = useGuis(state => isGuiDirty(state, path))

  useEffect(() => {
    let alive = true
    const open = async () => {
      try {
        await ensureGui(path)
        if (alive) setPhase('ready')
      } catch {
        if (alive) setPhase('missing')
      }
    }
    void open()
    return () => {
      alive = false
    }
  }, [path])

  useEffect(() => markDocumentModified('gui', path, dirty), [path, dirty])

  useDocumentKeys(front && phase === 'ready', path, SCOPES, KEYS)

  // ADS's guard words: the document gone, or still arriving.
  if (phase === 'missing') return <DocumentsMessage message={t('documents.missing')} />
  if (phase === 'loading') return <DocumentsMessage message={t('collection.loading')} />

  const onMode = (toolId: string, modeId: string): void => {
    if (toolId === GUI_ADD_TOOL) return act('gui.addElement', { path, type: modeId }, 'ui')
    if (toolId !== GUI_RESOLUTION_TOOL || !isUiResolutionId(modeId)) return

    // `free` measures nothing: it is what a document already at an unnamed size IS, not a size
    // to go to, so choosing it leaves the canvas where it stands.
    if (UI_RESOLUTIONS[modeId]) act('gui.setResolution', { path, preset: modeId }, 'ui')
  }

  return (
    <div className="relative flex h-full min-h-0 w-full">
      <GuiStage documentId={path} />
      {/* After the stage, to float over it, as the other documents' bars do. */}
      <Toolbar
        className={PANE_TOOLBAR_COLUMN}
        // The canvas the document is composed for is a CHOICE among the presets, so the bar shows
        // which one is standing rather than opening on whatever comes first.
        tools={GUI_TOOLS.map(tool =>
          tool.id === GUI_RESOLUTION_TOOL ? { ...tool, activeMode: uiResolutionOf(design) } : tool,
        )}
        label={t('gui.tools')}
        onTool={id => {
          if (!isActionId(id)) return
          const { action, input } = ACTS[id]
          act(action, { path, ...input }, 'ui')
        }}
        onMode={onMode}
      />
    </div>
  )
}
