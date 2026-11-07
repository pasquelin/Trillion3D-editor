import { mdiCogOutline } from '@mdi/js'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { act, runAction } from '@/core/actions/registry'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { ToggleField } from '@/components/ToggleField'
import { WindowButton } from '@/components/WindowButton'
import { WindowFailure } from '@/components/WindowFailure'
import { WindowIconButton } from '@/components/WindowIconButton'
import { WindowNote } from '@/components/WindowNote'
import { isInTrash } from '@/features/content/fileOps'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { bridgeLink } from '@/mcp/bridgeClient'
import { isInCompiledCache } from '@/model/compiledModel'
import { isModelSource } from '@/model/project'
import { projectFiles } from '@/project/untilFilesChange'
import { useEditorStore, writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { needsScene } from '@/features/shell/menuRefusals'
import { useProjectStore, type FileChange } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { chooseSource, useCompileStore } from './compileStore'

/**
 * Whether a change may move a model source: one written, or anything removed. A compile writes
 * hundreds of files into its cache, none of them a source: they cost no walk.
 */
const touchesSources = ({ path, kind }: FileChange): boolean =>
  !isInCompiledCache(path) && (kind === 'remove' || isModelSource(path))

const NONE: readonly string[] = []

/** The project's model sources, compiled caches and the trash left out. */
function useModelSources(): readonly string[] {
  const fs = useProjectStore(state => state.fs)
  const [read, setRead] = useState<{ fs: FileSystem; sources: readonly string[] } | null>(null)
  useFilesSettled(
    async (from, alive) => {
      try {
        const sources = (await projectFiles(from))
          .map(entry => entry.path)
          .filter(path => !isInCompiledCache(path) && !isInTrash(path))
          .filter(isModelSource)
        if (alive()) setRead({ fs: from, sources })
      } catch (error) {
        // A file removed during the walk: the change wakes the next walk, which sees it.
        if (!(error instanceof DOMException && error.name === 'NotFoundError'))
          writeLog('warning', 'compile', String(error))
      }
    },
    [],
    touchesSources,
  )
  return read?.fs === fs ? read.sources : NONE
}

export type CompileWindowStartProps = {
  /** Why the page cannot compile, no bridge doing it in its place: the banner's sentence, or null. */
  blocked: string | null
}

/** What to compile, and whether it lands in the level: the window's first section. */
export function CompileWindowStart({ blocked }: CompileWindowStartProps) {
  const { t } = useTranslation()
  const sources = useModelSources()
  const source = useCompileStore(state => state.source)
  // Offered only while a bridge with its compiler is there: a choice that cannot run is not shown.
  useEditorStore(state => state.bridge)
  const bridgeReady = bridgeLink()?.compiler.available === true
  const [onBridge, setOnBridge] = useState(false)
  const [place, setPlace] = useState(true)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const hasLevel = useLevelStore(state => state.level !== null)
  const chosen = source && sources.includes(source) ? source : (sources[0] ?? null)
  // What « Compiler » waits on, first what the person can do nothing about.
  const refused =
    blocked ??
    (chosen ? null : t('compile.ui.compileNoSource')) ??
    (busy ? t('compile.ui.compileBusy') : null)
  // The model section below follows the choice through the store; held once the walk is in.
  useEffect(() => {
    if (sources.length && chosen !== source) chooseSource(chosen)
  }, [sources, chosen, source])

  const start = async () => {
    if (!chosen) return
    setBusy(true)
    // The action's refusal is English and already in the Output Log: the window says where.
    const runner = bridgeReady && onBridge ? { runner: 'bridge' } : {}
    setFailed(!(await runAction('compile.model', { path: chosen, place, ...runner })).ok)
    setBusy(false)
  }

  return (
    <PropertySection
      title={t('compile.ui.start')}
      description={t('compile.ui.startNote')}
      scId="compile.start"
      plate
      actions={
        <>
          <WindowIconButton
            path={mdiCogOutline}
            label={t('compile.ui.settings')}
            tooltip={HINT_BOTTOM(t('compile.ui.settingsOpenHint'))}
            onClick={() => act('compile.showSettings', {})}
          />
          <WindowButton
            size="row"
            disabled={refused !== null}
            {...HINT_BOTTOM(refused ?? t('compile.ui.compileHint'))}
            onClick={() => void start()}
          >
            {t('compile.ui.compile')}
          </WindowButton>
        </>
      }
    >
      <SelectField<string>
        label={t('compile.ui.source')}
        hint={HINT_BOTTOM(t('compile.ui.sourceHint'))}
        value={chosen}
        options={sources.map(path => ({ value: path, label: path }))}
        unnamedLabel={t('compile.ui.noSources')}
        scId="compile.source"
        onChange={chooseSource}
      />
      <ToggleField
        label={t('compile.ui.place')}
        hint={HINT_BOTTOM(needsScene() ?? t('compile.ui.placeHint'))}
        value={place}
        scId="compile.place"
        // A job with no scene to land in places nothing (`place`, `jobs.ts`), and says nothing.
        disabled={!hasLevel}
        onChange={setPlace}
      />
      {bridgeReady && (
        <ToggleField
          label={t('compile.ui.onBridgeToggle')}
          hint={HINT_BOTTOM(t('compile.ui.onBridgeHint'))}
          value={onBridge}
          scId="compile.onBridge"
          onChange={setOnBridge}
        />
      )}
      {sources.length === 0 && <WindowNote>{t('compile.ui.noSourcesHint')}</WindowNote>}
      {failed && <WindowFailure>{t('compile.ui.startFailed')}</WindowFailure>}
    </PropertySection>
  )
}
