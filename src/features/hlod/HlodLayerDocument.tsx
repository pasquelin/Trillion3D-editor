import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileEditor } from '@/components/FileEditor/FileEditor'
import { JsonSource } from '@/components/JsonSource'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { act } from '@/core/actions/registry'
import { LAYER_ITEM } from '@/features/compile/compilerItems'
import { walkChain } from '@/features/compile/hlodModel'
import { HlodLayerFields } from '@/features/compile/HlodLayerFields'
import { fieldLabel } from '@/features/settings/fieldWords'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { documentId, openDocumentIds } from '@/features/shell/documents'
import { useFileDocument } from '@/hooks/useFileDocument'
import { writeLog } from '@/stores/editor'
import { documentStemOf } from '@/model/project'
import { hlodLayerDocuments } from './hlodLayerDocuments'
import { HlodLayerFileField } from './HlodLayerFileField'
import { useLayerChain, useProjectLayers } from './useLayerChain'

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

  const chain = useLayerChain(path).chain.map(link => link.path)
  // The parent offered leaves out the layers whose stored chain comes back here: it would loop.
  const layers = useProjectLayers()
  const looping = useMemo(
    () => [
      path,
      ...[...layers.keys()].filter(at =>
        walkChain(at, one => layers.get(one)).chain.includes(path),
      ),
    ],
    [layers, path],
  )
  const layer = file.value
  if (!layer) return <DocumentsMessage message={file.error ?? t('compile.hlodFile.loading')} />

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
                chain: chain.map(documentStemOf).join(' → '),
                count: chain.length,
              })}
            </QuietNote>
            <HlodLayerFields
              surface="panel"
              layer={layer}
              id="hlodLayer"
              parent={
                <HlodLayerFileField
                  label={fieldLabel(t, 'parent', LAYER_ITEM.words)}
                  hint={t('compile.hlodFile.parentHint')}
                  value={layer.parent ?? null}
                  noneLabel={t('compile.inspector.chainTop')}
                  scId="hlodLayer.parent"
                  except={looping}
                  // Through the action, which refuses a chain coming back to this layer; the tab
                  // of a layer just made stays in front, its recipe in sight. One made after this
                  // tab was closed is left as it is — nobody sets this layer any more —, said.
                  onChange={parent => {
                    if (openDocumentIds().includes(documentId('hlodLayer', path)))
                      act('hlodLayer.update', { path, parent, open: false }, 'ui')
                    else if (parent !== null)
                      writeLog(
                        'warning',
                        'hlod',
                        t('compile.hlodFile.parentMissed', { name: documentStemOf(parent) }),
                      )
                  }}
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
