import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileEditor } from '@/components/FileEditor/FileEditor'
import { JsonSource } from '@/components/JsonSource'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { act } from '@/core/actions/registry'
import { HlodLayerFields } from '@/features/compile/HlodLayerFields'
import { useFileDocument } from '@/hooks/useFileDocument'
import { hlodLayerDocuments } from './hlodLayerDocuments'
import { HlodLayerFileField, layerTitle } from './HlodLayerFileField'
import { useLayerChain } from './useLayerChain'

type HlodLayerView = 'simple' | 'json'

/** Read by the translation guard, which checks each view was given both its word and its line. */
export const HLOD_LAYER_VIEWS: readonly HlodLayerView[] = ['simple', 'json']

/**
 * A `.hlod.json` in the centre: what an HLOD layer is, said plainly, then its recipe — what its
 * stand-ins are made as, the layer that builds them again farther, and the rest under « Avancé ».
 * Every edit is a step of the file's own history, saved by ⌘S (`hlodLayer.save`).
 */
export function HlodLayerDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [view, setView] = useState<HlodLayerView>('simple')

  const file = useFileDocument({
    path,
    documents: hlodLayerDocuments,
    kind: 'hlodLayer',
    messages: {
      loadFailed: t('compile.hlodFile.loadFailed'),
      invalid: t('compile.hlodFile.invalid'),
      writeFailed: t('compile.hlodFile.writeFailed'),
    },
  })

  const chain = useLayerChain(path).paths
  const layer = file.value
  if (!layer)
    return (
      <div role="status" className="text-muted flex size-full items-center justify-center text-xs">
        {file.error ?? t('compile.hlodFile.loading')}
      </div>
    )

  return (
    <FileEditor
      description={t('compile.hlodFile.description')}
      viewsLabel={t('compile.hlodFile.views')}
      views={HLOD_LAYER_VIEWS.map(id => ({
        id,
        label: t(`game.scriptView.${id}`),
        hint: t(`compile.hlodFile.viewHint.${id}`),
      }))}
      view={view}
      // What was typed becomes a value before the form is asked to draw it.
      onView={next => (next === 'json' || file.adopt() ? setView(next) : undefined)}
      error={file.error}
      scId="hlodLayer.view"
    >
      {view === 'simple' && (
        <div className="flex flex-col gap-3 p-3">
          <PropertySection
            title={t('compile.hlodFile.recipe')}
            description={t('compile.hlodFile.recipeNote')}
            scId="hlodLayer.recipe"
            plate
          >
            <QuietNote>
              {t('compile.hlodFile.chainLine', {
                chain: chain.map(layerTitle).join(' → '),
                count: chain.length,
              })}
            </QuietNote>
            <HlodLayerFields
              surface="panel"
              layer={layer}
              id="hlodLayer"
              parent={
                <HlodLayerFileField
                  label={t('compile.inspector.parent')}
                  hint={t('compile.hlodFile.parentHint')}
                  value={layer.parent ?? null}
                  noneLabel={t('compile.inspector.chainTop')}
                  scId="hlodLayer.parent"
                  except={path}
                  // Through the action, which refuses a chain coming back to this layer.
                  onChange={parent => act('hlodLayer.update', { path, parent }, 'ui')}
                />
              }
              onBuilder={builder => act('hlodLayer.update', { path, builder }, 'ui')}
              onField={(field, value) =>
                act('hlodLayer.update', { path, settings: { [field]: value } }, 'ui')
              }
            />
          </PropertySection>
        </div>
      )}
      {view === 'json' && (
        <JsonSource
          value={file.source}
          label={t('compile.hlodFile.jsonLabel')}
          scId="hlodLayer.source"
          onChange={file.changeSource}
        />
      )}
    </FileEditor>
  )
}
