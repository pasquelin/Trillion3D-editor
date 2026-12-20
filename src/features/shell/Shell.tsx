import { Panel, Panels } from '@pasquelin/panels'
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import '@pasquelin/panels/styles.css'
import 'dockview-react/dist/styles/dockview.css'
import '@/styles/dockview-theme.css'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { UiIcon } from '@/components/UiIcon'
import { CompileDialogs } from '@/features/compile/CompileDialogs'
import { useFileDropGuard } from '@/features/content/useFileDropGuard'
import { ActivityToasts } from '@/features/log/ActivityToasts'
import { useEditorStore } from '@/stores/editor'
import { AssetPicker } from './AssetPicker/AssetPicker'
import { Dialogs } from './Dialogs'
import { DocumentArea } from './DocumentArea'
import { useEditorHeld } from './editorHeld'
import { EditorStartScreen } from './EditorStartScreen'
import { Header } from './Header'
import { hasActions, panelDefinition } from './panelComponents'
import {
  PANELS_ONCE,
  followDocuments,
  followModes,
  followSequenceEditor,
  layoutStorage,
  openOfView,
  panelSpec,
  panelsOffered,
  panelsStore,
  usePanelState,
  type PanelId,
} from './panels'
import { RailNewButton } from './RailNewButton'
import { ShellPanelActions } from './ShellPanelActions'
import { ShellPanelBody } from './ShellPanelBody'
import { ShellPanelButton } from './ShellPanelButton'
import { StatusBar } from './StatusBar'
import { useGlobalShortcuts } from './useGlobalShortcuts'

/** Read once by the chassis, so the buttons it draws never change identity. */
const COMPONENTS = { IconButton: ShellPanelButton }

/** Stable for the store's lifetime: a new identity here would re-render the whole centre. */
const dropFocus = (): void => panelsStore.getState().focus(null)

/**
 * One element per panel, held: the chassis compares the declaration field by field, and a glyph
 * rebuilt in the render is a new element every time.
 */
const ICONS = new Map(
  PANELS_ONCE.map(id => [id, <UiIcon key={id} path={panelSpec(id).icon} size={22} />]),
)

/**
 * The editor: `@pasquelin/panels` draws the frame (rails, resizable zones, persisted layout),
 * the header holds the macOS-style menu bar, the centre holds the documents.
 *
 * A panel the mode or the tab in front does not offer is a panel NOT DECLARED: the half it held
 * falls back to what is declared, and takes it back when the mode or the tab returns.
 */
export function Shell() {
  const { t } = useTranslation()
  useGlobalShortcuts()
  useFileDropGuard()
  useEffect(followModes, [])
  // Before the first paint: the chassis lays out the view it starts on, and the tab's own coming
  // after it moved the centre on screen — a layout shift the page was measured by.
  useLayoutEffect(followDocuments, [])
  useEffect(followSequenceEditor, [])
  const mode = useEditorStore(state => state.mode)
  const panelState = usePanelState()
  // The start page covers the documents while the editor is held: they are out of reach under it.
  const held = useEditorHeld() !== null
  // Each view opens on its own halves, a Reset Layout included (`openOfView`).
  const view = useSyncExternalStore(panelsStore.subscribe, () => panelsStore.getState().view)
  // Written inline, a new object every render invalidated every zone's memoisation.
  const labels = useMemo(
    () => ({
      closePanel: t('panels.closePanel'),
      resizeZone: t('panels.resizeZone'),
      resizeSplit: t('panels.resizeSplit'),
      resizeBand: t('panels.resizeBand'),
    }),
    [t],
  )

  return (
    <>
      <Panels<PanelId>
        store={panelsStore}
        storageKey="t3d-editor:layout"
        storage={layoutStorage}
        defaultOpen={openOfView(view)}
        draggablePanels
        components={COMPONENTS}
        labels={labels}
        className="min-h-0 flex-1"
        header={<Header />}
        railHeader={<RailNewButton />}
        footer={<StatusBar />}
      >
        {panelsOffered(mode, panelState).map(spec => (
          <Panel<PanelId>
            key={spec.id}
            id={spec.id}
            zone={spec.zone}
            slot={spec.slot}
            opens={spec.opens}
            title={t(panelSpec(spec.id).title)}
            icon={ICONS.get(spec.id)}
            // 🛑 `undefined` for a panel that publishes none, never an element that renders null:
            // the chassis reads the PRESENCE of this prop to draw the header's separator.
            actions={hasActions(spec.id) ? <ShellPanelActions tool={spec.id} /> : undefined}
            fillActions={panelDefinition(spec.id).fillActions}
          >
            <ShellPanelBody tool={spec.id} />
          </Panel>
        ))}
        <Panels.Center>
          {/* The centre takes the accent OFF the rail: an icon left lit while the reader is back
              in the document says a column has the focus when the canvas does. It is the page's
              main landmark: the document being worked on — or, the editor held, the start page
              over it (`EditorStartScreen`). */}
          <main className="relative size-full" onPointerDownCapture={dropFocus}>
            {/* Its own stacking context: what the documents raise (a group's message) stays
                under the start page drawn after it. */}
            <div className="isolate size-full" inert={held}>
              <ErrorBoundary>
                <DocumentArea />
              </ErrorBoundary>
            </div>
            <EditorStartScreen />
          </main>
        </Panels.Center>

        <ActivityToasts />
      </Panels>
      {/* Under the dialogs: Project Settings opened from the Compilation window lands on top. */}
      <CompileDialogs />
      <Dialogs />
      {/* The long way to fill a picture slot, which any field may ask for (`assetPicker.ts`). */}
      <AssetPicker />
    </>
  )
}
