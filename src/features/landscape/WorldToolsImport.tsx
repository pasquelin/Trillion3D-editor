import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { AssetField } from '@/components/AssetField/AssetField'
import { ToggleField } from '@/components/ToggleField'
import { runAction } from '@/core/actions/registry'
import { formatDecimal } from '@/helpers/format'
import { HINT_LEFT, HINT_TOP } from '@/helpers/tooltip'
import type { AssetListing } from '@/hooks/useProjectAssets'
import { useProjectPaths } from '@/hooks/useProjectPaths'
import type { ReliefLayer } from '@/model/world'
import { isPlainRecord } from '@shared/guards'
import type { AssetType } from '@shared/domain/asset'
import {
  HeightmapExportContent,
  HeightmapExportFormat,
  HeightmapFit,
  HEIGHTMAP_ELEVATION,
} from './heightmapOptions'
import { FLAT_ELEVATION } from './landscapeComponents'
import { useLandscapeStore } from './landscapeStore'
import { QuietButton } from './QuietButton'

/** Every file of the project a heightmap can be read from: what `terrain.importHeightmap` takes. */
const HEIGHTMAPS: AssetListing = {
  key: 'heightmaps',
  keep: path => /\.(exr|png|r16|raw)$/i.test(path),
}

/** A heightmap is a picture, or a RAW file of no kind of its own. */
const HEIGHTMAP_KINDS: readonly AssetType[] = ['texture', 'other']

/** What a file's 0 and 1 stand for when nothing says: the studio's for OpenEXR, ±256 m else. */
const elevationFor = (path: string | null) =>
  path && /\.exr$/i.test(path) ? FLAT_ELEVATION : HEIGHTMAP_ELEVATION

/**
 * The Manage › Import / Export tool on the studio's terrain: a heightmap of the project —
 * OpenEXR, PNG 8 or 16 bits, RAW 16 bits — laid under the armed terrain or a new one, with its
 * import options (fit, spacing, heights, flip), then the relief written back out
 * (`terrain.exportHeightmap`). The files are listed again once the project's files settle, so one
 * dropped in the Content Browser is offered at once.
 */
export function WorldToolsImport({ terrain }: { terrain: ReliefLayer | undefined }) {
  const { t } = useTranslation()
  const paths = useProjectPaths(HEIGHTMAPS.keep, HEIGHTMAPS.key)
  const [chosen, setChosen] = useState<string | null>(null)
  const [fit, setFit] = useState<HeightmapFit>('resample')
  const [quad, setQuad] = useState(1)
  const [flipZ, setFlipZ] = useState(false)
  const [heights, setHeights] = useState<{ min: number; max: number } | null>(null)
  const [busy, setBusy] = useState(false)

  const path = chosen ?? paths[0] ?? null
  const elevation = heights ?? terrain?.elevation ?? elevationFor(path)

  const run = async (): Promise<void> => {
    if (!path || busy) return
    setBusy(true)
    try {
      await runAction('terrain.importHeightmap', {
        ...(terrain ? { id: terrain.id } : { quad }),
        path,
        fit,
        flipZ,
        // An existing terrain keeps its heights unless they were changed here.
        ...(heights || !terrain ? { elevation } : {}),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PropertySection title={t('world.importHeightmap')} scId="world.importHeightmap">
        {paths.length === 0 ? (
          <QuietNote>{t('world.noHeightmap')}</QuietNote>
        ) : (
          <AssetField
            label={t('world.heightmap')}
            hint={HINT_LEFT(t('world.heightmapHint'))}
            value={path}
            accepts={HEIGHTMAP_KINDS}
            only={HEIGHTMAPS}
            clearable={false}
            onChange={value => {
              if (value === null) return
              setChosen(value)
              setHeights(null)
            }}
            scId="world.heightmap"
          />
        )}
        <SelectField<HeightmapFit>
          label={t('world.importFit')}
          hint={HINT_LEFT(t('world.importFitHint'))}
          value={fit}
          options={HeightmapFit.options.map(value => ({
            value,
            label: t(`world.importFit_${value}`),
          }))}
          onChange={setFit}
          scId="world.importFit"
        />
        {terrain ? null : (
          <NumberField
            label={t('world.quad')}
            hint={HINT_LEFT(t('world.importQuadHint'))}
            value={quad}
            min={0.05}
            step={0.25}
            onChange={setQuad}
            onReset={quad === 1 ? undefined : () => setQuad(1)}
            scId="world.importQuad"
          />
        )}
        <NumberField
          label={t('world.elevationMin')}
          hint={HINT_LEFT(t('world.importElevationMinHint'))}
          value={elevation.min}
          step={0.5}
          onChange={min => setHeights({ ...elevation, min })}
          onReset={heights ? () => setHeights(null) : undefined}
          scId="world.importElevationMin"
        />
        <NumberField
          label={t('world.elevationMax')}
          hint={HINT_LEFT(t('world.importElevationMaxHint'))}
          value={elevation.max}
          step={0.5}
          onChange={max => setHeights({ ...elevation, max })}
          onReset={heights ? () => setHeights(null) : undefined}
          scId="world.importElevationMax"
        />
        <ToggleField
          label={t('world.importFlipZ')}
          hint={HINT_LEFT(t('world.importFlipZHint'))}
          value={flipZ}
          onChange={setFlipZ}
          onReset={flipZ ? () => setFlipZ(false) : undefined}
          scId="world.importFlipZ"
        />
        <div className="flex justify-end">
          <QuietButton
            variant="primary"
            hint={t(terrain ? 'world.importIntoHint' : 'world.importNewHint')}
            why={path ? null : t('world.noHeightmap')}
            idle={busy}
            onClick={() => void run()}
          >
            {t('world.import')}
          </QuietButton>
        </div>
      </PropertySection>
      {terrain ? <WorldToolsExport terrain={terrain} /> : null}
    </>
  )
}

/** Export: the armed terrain's relief written as a file of the project. */
function WorldToolsExport({ terrain }: { terrain: ReliefLayer }) {
  const { t, i18n } = useTranslation()
  const [format, setFormat] = useState<HeightmapExportFormat>('png')
  const [content, setContent] = useState<HeightmapExportContent>('combined')
  const [fitRange, setFitRange] = useState(false)
  const [written, setWritten] = useState<string | null>(null)
  const armedEdit = useLandscapeStore(state =>
    state.armedWorld?.kind === 'relief' ? state.armedWorld.editId : null,
  )
  const [chosenEdit, setChosenEdit] = useState<string | null>(null)
  const editId =
    [chosenEdit, armedEdit, terrain.edits[0]?.id].find(id =>
      terrain.edits.some(edit => edit.id === id),
    ) ?? null
  const metres = (value: number) => formatDecimal(value, i18n.language, { digits: 1 })
  // A terrain with no edit layer left has none to write: its relief again.
  const shown = content === 'edit' && !editId ? 'combined' : content

  const run = async (): Promise<void> => {
    const result = await runAction('terrain.exportHeightmap', {
      id: terrain.id,
      format,
      content: shown,
      ...(shown === 'edit' && editId ? { editId } : {}),
      ...(format === 'exr' ? {} : { fitRange }),
    })
    const data = result.ok && isPlainRecord(result.data) ? result.data : null
    const range = data && isPlainRecord(data.elevation) ? data.elevation : null
    setWritten(
      data && typeof data.path === 'string' && range
        ? t('world.exportWritten', {
            path: data.path,
            min: metres(Number(range.min)),
            max: metres(Number(range.max)),
          })
        : null,
    )
  }

  return (
    <PropertySection title={t('world.exportHeightmap')} scId="world.exportHeightmap">
      <SelectField<HeightmapExportFormat>
        label={t('world.exportFormat')}
        hint={HINT_LEFT(t('world.exportFormatHint'))}
        value={format}
        options={HeightmapExportFormat.options.map(value => ({
          value,
          label: t(`world.exportFormat_${value}`),
        }))}
        onChange={setFormat}
        scId="world.exportFormat"
      />
      <SelectField<HeightmapExportContent>
        label={t('world.exportContent')}
        hint={HINT_LEFT(t('world.exportContentHint'))}
        value={shown}
        options={HeightmapExportContent.options
          .filter(value => value !== 'edit' || editId !== null)
          .map(value => ({
            value,
            label: t(`world.exportContent_${value}`),
          }))}
        onChange={setContent}
        scId="world.exportContent"
      />
      {shown === 'edit' && editId ? (
        <SelectField<string>
          label={t('world.exportEdit')}
          hint={HINT_LEFT(t('world.exportEditHint'))}
          value={editId}
          options={terrain.edits.map(edit => ({ value: edit.id, label: edit.name }))}
          onChange={setChosenEdit}
          scId="world.exportEdit"
        />
      ) : null}
      {format === 'exr' ? null : (
        <ToggleField
          label={t('world.exportFitRange')}
          hint={HINT_LEFT(t('world.exportFitRangeHint'))}
          value={fitRange}
          onChange={setFitRange}
          onReset={fitRange ? () => setFitRange(false) : undefined}
          scId="world.exportFitRange"
        />
      )}
      {written ? <QuietNote>{written}</QuietNote> : null}
      <div className="flex justify-end">
        <Button variant="primary" {...HINT_TOP(t('world.exportHint'))} onClick={() => void run()}>
          {t('world.export')}
        </Button>
      </div>
    </PropertySection>
  )
}
