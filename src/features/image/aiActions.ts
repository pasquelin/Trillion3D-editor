import { z } from 'zod'
import { keyServes } from '@shared/domain/aiCloud'
import { partsOfRole, type AiRoleId } from '@shared/domain/aiRole'
import { AI_FOLDER } from '@shared/domain/project'
import {
  defineAction,
  RefusalForPerson,
  runPart,
  type ActionDef,
  type ActionSource,
} from '@/core/actions/registry'
import { sameSize, type Size } from '@/engines/core/geometry'
import { cropKeeping } from '@/engines/canvas/commandsSurfaces'
import { openDocument } from '@/features/shell/documents'
import { revealPanel } from '@/features/shell/panels'
import { i18n } from '@/i18n/i18n'
import { useAccounts } from '@/stores/accounts'
import { canvasEntryOf, canvasPathOf } from '@/stores/canvases'
import { selectionOf, useCanvasViews } from '@/stores/canvasViews'
import { useModels } from '@/stores/models'
import { noProject, projectFs } from '@/stores/project'
import { editing, engineOf, pathOf, stackOf, withPath } from './actionSupport'
import {
  AI_EDIT_IDS,
  AI_EDITS,
  borderMaskPng,
  grownFrame,
  grownPng,
  grownSize,
  selectionMaskPng,
  type AiEdit,
  type Margins,
} from './aiEdits'
import { MAX_PICTURE_SIDE } from './imageFiles'
import { cleared, resizeRefusal, throwRefusal, type PictureOperationId } from './layerRules'
import {
  offerFile,
  offerId,
  usePictureOffer,
  type PictureOffer,
  PICTURE_SOURCES,
  picturePixelsOf,
  setPictureOffer,
  snapshotOf,
  standingOffer,
} from './pictureOffer'

/**
 * The image editor's model edits and the picture handed to the Generator, as agents drive them —
 * AI Desktop Studio's `prepareEdit`. Each one prepares and stops there: the files written, the
 * Generator pointed at the operation and filled, and nothing sent until `generator.submit`, the
 * one action that spends. The result lands back as layers (`aiLanding.ts`).
 */

/** The row of Image › AI each edit is greyed by, and its action refused by. */
export const AI_OPERATIONS: Readonly<Record<AiEdit, PictureOperationId>> = {
  regenerate: 'aiRegenerate',
  extend: 'aiExtend',
  cutout: 'aiCutout',
  upscale: 'aiUpscale',
  vectorize: 'aiVectorize',
}

/** Whether a key is held for a cloud serving the operation's family. */
export function aiKeyHeld(role: AiRoleId): boolean {
  const family = partsOfRole(role)?.family
  return family !== undefined && keyServes(useAccounts.getState().accounts, family)
}

const MARGIN = z.number().int().min(0).max(MAX_PICTURE_SIDE).default(0)

const MARGINS = z
  .object({ top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN })
  .describe('extend only: how many pixels each side of the picture grows by, 0 by default')

/** What the picture's result lands as, said once for both actions. */
const LANDING =
  'When the job succeeds, each picture it made lands in that picture as a new pixel layer above the active one, named after what made it — one undo step each, which ⌘Z (image.undo) takes off; if the picture’s tab was closed meanwhile, the files stay where the generation filed them (Images) and the Output Log says so.'

/** The operation's family and capability, as the generation actions take them. */
function operationOf(role: AiRoleId): { family: string; operation: string } {
  const parts = partsOfRole(role)
  if (!parts) throw new Error(`${role} is no operation`)
  return { family: parts.family, operation: parts.capability }
}

/**
 * The Generator pointed at `role` and shown — filled on the model chosen for it, answered once its
 * form is (`generator.prepare`); or, none chosen yet, left on the model picker, the files waiting
 * among its sources. Never a model chosen for the person: a paid one is theirs to pick.
 */
async function armGenerator(role: AiRoleId, source: ActionSource) {
  const { family, operation } = operationOf(role)
  const modelId = useModels.getState().selected[role]
  if (modelId) {
    const prepare = { family, operation, modelId, parameters: {} }
    return { model: modelId, armed: await runPart('generator.prepare', prepare, source) }
  }
  await runPart('generator.aim', { family, operation }, source)
  // Shown on the side: nothing while the editor loads, where `editor.showPanel` would refuse.
  await revealPanel('generator')
  return {
    model: null,
    note: `No model is chosen for ${role} yet: the Generator shows its files among its sources and waits for one — models.search { family: "${family}", operation: "${operation}" }, then models.select; generator.readArmedGeneration then reads the form`,
  }
}

/**
 * Extend's canvas, grown by `margins` as the crop grows it (`cropKeeping` on a frame reaching past
 * the edges), every layer kept where it is seen, the new border transparent — the last thing its
 * preparation does, so that nothing failing before leaves the picture grown. One undo step, apart
 * from the result's. Refused once the picture is no longer of the size `captured` it was read at
 * — undone, cropped or resized meanwhile —: the frame the model is handed would not be its own.
 */
function grow(work: Awaited<ReturnType<typeof editing>>, margins: Margins, captured: Size): void {
  const now = work.stack()
  if (!sameSize(now, captured))
    throw new RefusalForPerson(
      `${work.at()} changed size while extend was prepared (${captured.width} × ${captured.height} then, ${now.width} × ${now.height} now): nothing was grown and its files were removed — prepare it again`,
      [i18n.t('imageAi.changedWhilePrepared')],
    )
  throwRefusal(resizeRefusal(now, grownSize(now, margins)), null)
  work.step(
    state => cropKeeping(grownFrame(state, margins), work.port),
    `${work.at()} could not be grown`,
  )
}

export const AI_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.prepareAiEdit',
    title: 'actions.image.prepareAiEdit',
    description: `Prepares a model edit of a picture, as Image › AI edits does, and stops before anything is spent: regenerate repaints the selection (inpaint: the selection is the mask, white repainted, its feather kept as greys); extend has the border margins add painted (outpaint), the picture and the border composed apart, then grows the canvas by them — one undo step, the last thing done, so that nothing failing before leaves it grown; cutout removes the background; upscale adds pixels, by the factor the model offers; vectorize redraws it in flat shapes, brought back as pixels. Writes the flattened picture, and regenerate’s or extend’s mask, as PNGs in the project’s ${AI_FOLDER} folder (the editor’s own, hidden from the Content Browser); points the Generator at the edit’s operation (${AI_EDIT_IDS.map(edit => `${edit}: ${AI_EDITS[edit].role}`).join(', ')}), pours those files into its picture field and the field that masks it as "project:<path>", and shows it. With a model chosen for the operation (models.select), answers what generator.readArmedGeneration reads once the form is filled; without, says so and leaves the Generator on its model picker, the files waiting — never a model picked for you. Nothing is sent: cost.estimate prices it, generator.submit runs it. ${LANDING} An edit’s result covers the picture exactly, whatever size the model gave it; an upscale first resamples the picture to its result’s size, in that same step; regenerate’s layer is masked by the selection it was prepared with, feather kept, whatever is selected since. A picture whose size changed since the edit was prepared (extend undone, a crop) takes the result unstretched, at the size and place it was prepared at, and the log says so. The edit’s ${AI_FOLDER} files are removed once its job lands, fails or is cancelled. Refused without an API key for the operation, on a float picture (.hdr, .exr: models take and give bytes), and for regenerate without a selection.`,
    input: withPath({ edit: z.enum(AI_EDIT_IDS), margins: MARGINS.optional() }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, edit, margins }, source) => {
      const { role, mask } = AI_EDITS[edit]
      if (!aiKeyHeld(role))
        throw new Error(
          `No API key serves ${role}: add one first (Settings > API keys, or accounts.add)`,
        )
      if ((mask === 'border') !== (margins !== undefined))
        throw new Error(
          mask === 'border'
            ? 'extend grows the picture by margins: pass margins { top, right, bottom, left }'
            : `margins are extend’s alone: ${edit} takes the picture as it is`,
        )
      const work = await editing(path)
      const at = work.at()
      const state = cleared(AI_OPERATIONS[edit], at, work.stack()).state
      const size = { width: state.width, height: state.height }
      // Extend's size checked before anything is written: its canvas grows last (`grow`).
      if (margins) throwRefusal(resizeRefusal(size, grownSize(size, margins)), null)
      // Read once: the mask is drawn from it, and the result lands masked by it, as prepared.
      const selection = mask === 'selection' ? selectionOf(useCanvasViews.getState(), at) : null
      // Composed off the canvas: Extend's grown picture — its pixels read once, encoded once —
      // and its border, before it grows.
      const picture = margins
        ? await grownPng(picturePixelsOf(work.host), margins)
        : await snapshotOf(work.host, state, 'picture')
      const masked = selection
        ? await selectionMaskPng(selection, size)
        : margins
          ? await borderMaskPng(size, margins)
          : null
      const generation = canvasEntryOf(at)?.generation
      if (generation === undefined) throw new Error(`${at} was closed while it was prepared`)
      const id = offerId()
      const offer: PictureOffer = {
        id,
        generation,
        from: 'picture',
        edit,
        image: offerFile(at, edit, id),
        mask: masked && offerFile(at, `${edit} mask`, id),
        ...(selection ? { selection } : {}),
        prepared: {
          frame: margins ? grownFrame(size, margins) : { x: 0, y: 0, ...size },
          before: size,
        },
      }
      const files = projectFs()
      const written: string[] = []
      try {
        await files.write(offer.image, picture)
        written.push(offer.image)
        if (masked && offer.mask) {
          await files.write(offer.mask, masked)
          written.push(offer.mask)
        }
        setPictureOffer(offer)
        openDocument('image', at)
        const armed = await armGenerator(role, source)
        if (margins) grow(work, margins, size)
        return { image: offer.image, mask: offer.mask, ...armed }
      } catch (error) {
        // Nothing half done stays: no file, no offer, and the canvas grown last of all. The offer
        // taken back takes its files out of the Generator's fields with it, armed or not: they
        // were the workspace's, not typed: a withdrawn source leaves (`defaultValues`).
        if (usePictureOffer.getState().offer === offer) setPictureOffer(null)
        await Promise.all(written.map(file => files.remove(file).catch(() => undefined)))
        throw error
      }
    },
  }),
  defineAction({
    name: 'generator.usePicture',
    title: 'actions.generator.usePicture',
    description: `Hands the Generator a picture as its source, as its Open picture row does: the whole as its tab shows it (from: "picture"), or its active layer alone as it shows (from: "layer"); null takes it back. Writes it as a PNG in the project’s ${AI_FOLDER} folder (hidden from the Content Browser) and brings the picture’s tab forward: the Generator lists it among its sources (origin "picture") while that picture is in front, and the model’s first picture field takes it as "project:<path>" — an image-to-image, a reference, a guide. Taken again as the generation is sent, so what is sent is the picture as it is then — refused then for an active layer that no longer holds pixels of its own. Nothing is sent here: generator.submit runs it. ${LANDING} Refused on a float picture (.hdr, .exr), and for a layer with no pixels of its own (a group, an adjustment layer).`,
    input: withPath({ from: z.enum(PICTURE_SOURCES).nullable() }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, from }) => {
      if (from === null) {
        const chosen = pathOf(path)
        const offer = standingOffer()
        if (offer && canvasPathOf(offer.generation) === chosen) setPictureOffer(null)
        return { offered: null }
      }
      const { host, at } = await engineOf(path)
      const { state } = cleared(
        from === 'picture' ? 'sendPicture' : 'sendLayer',
        at(),
        stackOf(at()),
      )
      const id = offerId()
      const image = offerFile(at(), from, id)
      await projectFs().write(image, await snapshotOf(host, state, from))
      const generation = canvasEntryOf(at())?.generation
      if (generation === undefined) throw new Error(`${at()} was closed while it was read`)
      setPictureOffer({ id, generation, from, edit: null, image, mask: null })
      openDocument('image', at())
      return { offered: { picture: at(), from, image } }
    },
  }),
]
