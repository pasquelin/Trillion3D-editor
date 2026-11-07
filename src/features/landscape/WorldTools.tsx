import { useTranslation } from 'react-i18next'
import { QuietNote } from '@/components/QuietNote'
import { PROPERTY_BODY } from '@/components/styles'
import { litTool, useLandscapeStore } from './landscapeStore'
import { useSculptSettings } from './sculptSettings'
import { sculptTargetOf, useArmed } from './worldLayers'
import { WorldToolsBrushes } from './WorldToolsBrushes'
import { WorldToolsCreate } from './WorldToolsCreate'
import { WorldToolsGenerate } from './WorldToolsGenerate'
import { WorldToolsGroundMaterials } from './WorldToolsGroundMaterials'
import { WorldToolsImport } from './WorldToolsImport'
import { WorldToolsMask } from './WorldToolsMask'
import { WorldToolsMirror } from './WorldToolsMirror'
import { WorldToolsRamp } from './WorldToolsRamp'
import { WorldToolsResize } from './WorldToolsResize'
import { WorldToolsCopy } from './WorldToolsRegion'
import { WorldToolsSpline } from './WorldToolsSpline'
import { BrushShapeFields, GroundPaintFields, SculptToolFields } from './WorldToolsSculpt'
import { WorldToolsScatterActions } from './WorldToolsScatterActions'

/** A sentence where a tool's sections would stand, saying what is missing. */
function Note({ text }: { text: string }) {
  return (
    <div className={PROPERTY_BODY}>
      <QuietNote>{text}</QuietNote>
    </div>
  )
}

/**
 * The settings of the tool lit in the viewport's column (AI Desktop Studio's `WorldTools`, which
 * followed the armed layer): one tool's sections at a time, so the panel never runs on.
 */
export function WorldTools() {
  const { t } = useTranslation()
  const tool = useLandscapeStore(litTool)
  const { terrain, edit, scatter } = useArmed()
  const brushKind = useSculptSettings(state => state.brushKind)
  // The component brush has no radius, and neither it nor the alpha brush a falloff.
  const shaped = {
    sized: brushKind !== 'component',
    faded: brushKind === 'circle' || brushKind === 'pattern',
  }

  if (tool === null) return <Note text={t('world.pickTool')} />
  if (tool === 'create') return <WorldToolsCreate />
  if (tool === 'import') return <WorldToolsImport terrain={terrain} />
  if (tool === 'scatter')
    return scatter ? (
      <WorldToolsBrushes>
        <WorldToolsScatterActions scatter={scatter} />
      </WorldToolsBrushes>
    ) : (
      <Note text={t('world.needScatter')} />
    )
  if (!terrain) return <Note text={t('world.needTerrain')} />
  if (tool === 'generate') return <WorldToolsGenerate terrain={terrain} />
  if (tool === 'mirror') return <WorldToolsMirror terrain={terrain} edit={edit} />
  if (tool === 'resize') return <WorldToolsResize terrain={terrain} />
  if (tool === 'ramp') return <WorldToolsRamp terrain={terrain} edit={edit} />
  if (tool === 'spline') return <WorldToolsSpline terrain={terrain} />
  if (tool === 'copy') return <WorldToolsCopy terrain={terrain} edit={edit} />
  if (tool === 'paintGround')
    return (
      <>
        <WorldToolsGroundMaterials terrain={terrain} />
        <WorldToolsBrushes>
          <GroundPaintFields />
        </WorldToolsBrushes>
      </>
    )
  if (tool === 'paint') {
    const target = sculptTargetOf(terrain, edit)
    return (
      <>
        {target ? (
          <WorldToolsMask terrain={terrain} edit={target} />
        ) : (
          <Note text={t('world.needEdit')} />
        )}
        <WorldToolsBrushes brush={<BrushShapeFields tool={tool} />} {...shaped} />
      </>
    )
  }
  return (
    <WorldToolsBrushes brush={<BrushShapeFields tool={tool} />} {...shaped}>
      <SculptToolFields tool={tool} />
    </WorldToolsBrushes>
  )
}
