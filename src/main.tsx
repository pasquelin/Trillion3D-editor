import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { i18nReady } from '@/i18n/i18n'
import '@/styles/editor.css'
import { registerAllActions } from '@/core/actions/catalog'
import { holdPageZoom } from '@/helpers/pageZoom'
import { onAction } from '@/core/actions/registry'
import { startBridgeClient } from '@/mcp/bridgeClient'
import { registerWebMcp } from '@/mcp/webmcp'
import { writeLog } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { startProjectUrls } from '@/vfs/projectUrls'
import { restoreLastProject } from '@/project/projects'
import { loadEngineSchema } from '@/engine/engineSchema'
import { startMaterialLive } from '@/features/material/materialLive'
import { startLivePictures } from '@/features/image/livePublisher'
import { startDocumentKinds } from '@/features/document/documentKinds'
import { startFoliageAssetSync } from '@/features/foliage/foliageAssetSync'
import { startModelPreparing } from '@/features/compile/prepareModels'
import { startStaleModelRecompile } from '@/features/compile/staleModels'
import { buildHlodOnSave } from '@/features/level/buildHlodOnSave'
import { guardUnsavedWork } from '@/features/shell/Document/unsavedDocuments'
import { startDocumentsMemory } from '@/features/shell/documentsMemory'
import { followEditorStart, prepareEngineAtStart } from '@/features/shell/editorStart'
import { holdSoundWhileAudioOff } from '@/features/sound/audioOff'
import { App } from './App'

registerAllActions()
// Before a level is built: its meshes read their material files through the editor's documents.
startMaterialLive()
startLivePictures()
startDocumentKinds()
startDocumentsMemory()
startFoliageAssetSync()
startModelPreparing()
startStaleModelRecompile()
buildHlodOnSave()
guardUnsavedWork(window)
holdPageZoom(window)
holdSoundWhileAudioOff()

// What an agent does is written down where a person can read it.
onAction(event => {
  if (event.source !== 'mcp' && event.source !== 'webmcp') return
  writeLog(
    'info',
    event.source,
    `${event.name} ${event.result.ok ? 'ok' : `refused: ${event.result.error}`}`,
  )
})

void startProjectUrls().catch(error =>
  writeLog('error', 'files', `Project files cannot be served: ${String(error)}`),
)
void loadEngineSchema().catch(error => writeLog('error', 'engine', String(error)))
void restoreLastProject()
  .catch(error =>
    writeLog('warning', 'project', `The last project did not reopen: ${String(error)}`),
  )
  .finally(() => useProjectStore.setState({ known: true }))
// The editor shows itself once all it starts with is ready: the project reopened, then the scene it
// reopens on drawn, the engine prepared for it with that scene's options (`EditorStartScreen`).
void prepareEngineAtStart()
followEditorStart()
startBridgeClient()
registerWebMcp()

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root')
// The first frame in the reader's language, not French for the blink its bundle takes to arrive.
void i18nReady.then(() =>
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
)
