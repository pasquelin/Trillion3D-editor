import { mdiFileTreeOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { act } from '@/core/actions/registry'
import { PropertySection } from '@/components/PropertySection'
import { Spinner } from '@/components/Spinner'
import { WindowIconButton } from '@/components/WindowIconButton'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { useCompileStore } from './compileStore'
import { ModelOptionsForm } from './ModelOptionsForm'
import { RebuildButton } from './RebuildButton'
import { useModelRef } from './useModelRef'

type CompileWindowModelProps = {
  /** The page cannot compile, and no bridge does in its place: the banner above says why. */
  blocked: boolean
}

/**
 * The chosen source's model, its own options over the project's: its streaming and HLOD settings
 * for that one model, with its rebuild (« Recompiler ») and its objects one click on.
 */
export function CompileWindowModel({ blocked }: CompileWindowModelProps) {
  const { t } = useTranslation()
  const source = useCompileStore(state => state.source)
  const model = useModelRef(source)
  if (!source) return null

  return (
    <PropertySection
      title={t('compile.inspector.modelSection')}
      description={t('compile.inspector.modelSectionNote')}
      scId="compile.modelSettings"
      plate
      actions={
        <>
          <WindowIconButton
            path={mdiFileTreeOutline}
            label={t('compile.inspector.open')}
            tooltip={HINT_BOTTOM(
              t(model ? 'compile.inspector.openHint' : 'compile.inspector.openNotRead'),
            )}
            disabled={!model}
            onClick={() => model && act('compile.showModelSettings', { model: model.folder })}
          />
          <RebuildButton model={model} blocked={blocked} />
        </>
      }
    >
      {model ? <ModelOptionsForm model={model.folder} /> : <Spinner label={t('common.loading')} />}
    </PropertySection>
  )
}
