import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileEditor } from '@/components/FileEditor/FileEditor'
import { JsonSource } from '@/components/JsonSource'
import { useFileDocument } from '@/hooks/useFileDocument'
import { particleDocuments } from '../particleDocuments'
import { ParticlePreview } from './ParticlePreview'

type ParticleSystemView = 'system' | 'json'

/** Read by the translation guard, which checks each view was given both its word and its line. */
export const PARTICLE_SYSTEM_VIEWS: readonly ParticleSystemView[] = ['system', 'json']

/**
 * A `.particles.json` in the centre — the particle system editor, on the shell every file the
 * studio edits as a form wears: the preview and its timeline, the text one view away. What is
 * edited stands in Details (`ParticleDetails`), as a material's does.
 */
export function ParticleSystemDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [view, setView] = useState<ParticleSystemView>('system')
  const file = useFileDocument({
    path,
    documents: particleDocuments,
    kind: 'particleSystem',
    messages: {
      loadFailed: t('particles.document.loadFailed'),
      invalid: t('particles.document.invalid'),
      writeFailed: t('particles.document.writeFailed'),
    },
  })
  const system = file.value
  if (!system)
    return (
      <div role="status" className="text-muted flex size-full items-center justify-center text-xs">
        {file.error ?? t('particles.document.loading')}
      </div>
    )
  return (
    <FileEditor
      description={t('particles.document.hint')}
      viewsLabel={t('particles.document.views')}
      views={PARTICLE_SYSTEM_VIEWS.map(id => ({
        id,
        label: t(`particles.document.view.${id}`),
        hint: t(`particles.document.viewHint.${id}`),
      }))}
      view={view}
      onView={next => (next === 'json' || file.adopt() ? setView(next) : undefined)}
      error={file.error}
      scId="particleSystem.view"
    >
      {view === 'system' ? (
        <div className="flex min-h-0 flex-1">
          <ParticlePreview path={path} system={system} />
        </div>
      ) : (
        <JsonSource
          value={file.source}
          label={t('particles.document.jsonLabel')}
          scId="particleSystem.source"
          onChange={file.changeSource}
        />
      )}
    </FileEditor>
  )
}
