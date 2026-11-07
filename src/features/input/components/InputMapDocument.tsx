// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileEditor } from '@/components/FileEditor/FileEditor'
import { JsonSource } from '@/components/JsonSource'
import { useFileDocument } from '@/hooks/useFileDocument'
import { inputMapDocuments } from '../inputMapDocuments'
import { InputMapExpert } from './InputMapExpert'
import { InputMapSimple } from './InputMapSimple'

export type InputMapView = 'simple' | 'expert' | 'json'
type InputMapDocumentProps = { path: string }

/** Read by the translation guard, which checks each view was given both its word and its line. */
export const INPUT_MAP_VIEWS: readonly InputMapView[] = ['simple', 'expert', 'json']

/**
 * A `.input.json` in the centre — AI Desktop Studio's `InputMapDocument`. The file is held by
 * `inputMapDocuments` rather than by the bridge ADS reads it through: an agent's `inputMap.*` edits
 * the very map this tab shows, and the duplicate-context check runs on every save there.
 */
export function InputMapDocument({ path }: InputMapDocumentProps) {
  const { t } = useTranslation()
  const [view, setView] = useState<InputMapView>('simple')

  const file = useFileDocument({
    path,
    documents: inputMapDocuments,
    kind: 'inputMap',
    messages: {
      loadFailed: t('game.inputMap.loadFailed'),
      invalid: t('game.inputMap.invalid'),
      writeFailed: t('game.inputMap.writeFailed'),
    },
  })

  const map = file.value
  if (!map)
    return (
      <div role="status" className="text-muted flex size-full items-center justify-center text-xs">
        {file.error ?? t('game.inputMap.loading')}
      </div>
    )

  return (
    <FileEditor
      description={t('game.inputMap.documentDescription')}
      viewsLabel={t('game.inputMap.views')}
      views={INPUT_MAP_VIEWS.map(id => ({
        id,
        label: t(`game.scriptView.${id}`),
        hint: t(`game.inputMap.viewHint.${id}`),
      }))}
      view={view}
      // What was typed becomes a value before the forms are asked to draw it; a text that parses
      // to nothing keeps the reader where the mistake is rather than showing a stale form.
      onView={next => (next === 'json' || file.adopt() ? setView(next) : undefined)}
      error={file.error}
      scId="input.view"
    >
      {view === 'simple' && <InputMapSimple map={map} onChange={file.change} />}
      {view === 'expert' && <InputMapExpert map={map} onChange={file.change} />}
      {view === 'json' && (
        <JsonSource
          value={file.source}
          label={t('game.inputMap.jsonLabel')}
          scId="input.source"
          onChange={file.changeSource}
        />
      )}
    </FileEditor>
  )
}
