import { PanelHeader, Surface } from '@pasquelin/panels'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { PANEL_SCROLL, TRANSPARENCY_CHECKER } from '@/components/panelStyles'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { cn } from '@/helpers/cn'
import { windowKeys } from '@/hooks/useDocumentKeys'
import { modelNameOf } from '@/model/compiledModel'
import { characterPreviewFor, useCharacterView } from '../characterDocs'
import { CHARACTER_KEY_SCOPES, characterKeys } from '../characterKeys'
import { CharacterMotionPicker } from './CharacterMotionPicker'
import { CharacterNotifies } from './CharacterNotifies'
import {
  CharacterBoneMapping,
  CharacterFit,
  CharacterRetargetSettings,
} from './CharacterRetargetControls'
import { CharacterTransport } from './CharacterTransport'

const SIZE: WindowSize = { width: 1400, height: 820, minWidth: 900, minHeight: 480 }

/**
 * Lends the tab's canvas to `host` for as long as the window stands. Its world goes with it: a
 * second one would take seconds to load the same model, and a session more on the GPU has lost the
 * device. The engine follows the canvas's new box by itself.
 */
function useBorrowedCanvas(path: string, host: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let live = true
    let giveBack = () => {}
    void characterPreviewFor(path)
      .then(preview => {
        if (!live || !host.current) return
        const { canvas } = preview
        const home = canvas.parentElement
        host.current.append(canvas)
        preview.rehomed()
        giveBack = () => {
          home?.prepend(canvas)
          // Out of the page, its tab is behind another, or gone with its world: nothing to frame.
          if (home?.isConnected) preview.rehomed()
        }
      })
      .catch(() => undefined)
    return () => {
      live = false
      giveBack()
    }
  }, [host, path])
}

/**
 * Everything about a character's motions, in one place: what it can play on the left, one click
 * plays one, the character in the middle with the transport and the notifies under it, and on the
 * right how a motion made for another skeleton is adapted to its own.
 */
export function CharacterAnimationWindow({ path, onClose }: { path: string; onClose: () => void }) {
  const { t } = useTranslation()
  const view = useCharacterView(path)
  const rigged = view.rigged === true
  const stage = useRef<HTMLDivElement>(null)
  useBorrowedCanvas(path, stage)
  const keys = useMemo(() => windowKeys(path, CHARACTER_KEY_SCOPES, characterKeys(path)), [path])
  return (
    <ModalWindow
      title={t('character.window.title', { name: modelNameOf(path) })}
      content="panels"
      size={SIZE}
      maximizable
      onKeys={keys}
      onClose={onClose}
    >
      <div className="flex h-full min-h-0 gap-(--sc-gutter) p-(--sc-gutter)">
        <Surface aria-label={t('character.motions')} className="flex w-80 shrink-0 flex-col">
          <PanelHeader title={t('character.motions')} />
          <CharacterMotionPicker path={path} rigged={rigged} />
        </Surface>
        <Surface className="flex min-w-0 flex-1 flex-col">
          {/* The tab's ground, until its canvas lands here. */}
          <div ref={stage} className={cn('relative min-h-0 flex-1', TRANSPARENCY_CHECKER)} />
          {view.source && (
            <>
              <div className="flex flex-col gap-2 p-2">
                <CharacterTransport path={path} />
                {view.status === 'loading' && (
                  <QuietNote>{t('character.document.loading')}</QuietNote>
                )}
                {view.status === 'failed' && (
                  <QuietNote>{t('character.retarget.failed')}</QuietNote>
                )}
              </div>
              <CharacterNotifies path={path} />
            </>
          )}
        </Surface>
        {/* Adapting needs a skeleton to adapt to: a model with none plays its clips as they are. */}
        {rigged && (
          <Surface aria-label={t('character.retarget.inspector')} className="w-96 shrink-0">
            <PanelHeader title={t('character.retarget.inspector')} />
            <div className={PANEL_SCROLL}>
              <PropertySection
                title={t('character.retarget.settings')}
                description={t('character.retarget.settingsHint')}
                scId="character.retarget"
              >
                {view.shown?.fit && <CharacterFit fit={view.shown.fit} />}
                <CharacterRetargetSettings path={path} />
              </PropertySection>
              {/* Its rows are the bones of the motion's skeleton: with none, there are none. */}
              {view.source && view.source.kind !== 'own' && <CharacterBoneMapping path={path} />}
            </div>
          </Surface>
        )}
      </div>
    </ModalWindow>
  )
}
