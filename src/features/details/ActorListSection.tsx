import { mdiClose } from '@mdi/js'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import type { Actor } from '@/model/level'
import { useActorChoices } from './actorChoices'
import { useCarriedNames } from './carriedNames'

/** The words of a list of actors, already said in the user's language. */
export type ActorListWords = {
  title: string
  description: string
  /** What stands for the list while the actors edited together hold others. */
  differ: string
  /** The name of an actor the scene no longer holds. */
  gone: string
  rowHint: string
  remove: (name: string) => string
  removeHint: string
  add: string
  choose: string
  addHint: string
}

type ActorListSectionProps = {
  ids: readonly string[]
  /** Whether the actors edited together hold other lists: none is shown. */
  differ: boolean
  /** The actors the list offers. The same function at every render. */
  offered: (actor: Actor) => boolean
  onChange: (ids: string[]) => void
  words: ActorListWords
  scId: string
}

const anyActor = () => true

/** Actors of the scene an actor names: each on a line with its cross, one more chosen under them. */
export function ActorListSection({
  ids,
  differ,
  offered,
  onChange,
  words,
  scId,
}: ActorListSectionProps) {
  const choices = useActorChoices(offered)
  // An agent, or a script, may name one of a kind the list does not offer: named all the same.
  const nameIn = new Map(useActorChoices(anyActor).map(({ value, label }) => [value, label]))
  const carried = useCarriedNames(ids.filter(id => !nameIn.has(id)))
  const nameOf = (id: string) => nameIn.get(id) ?? carried.get(id) ?? words.gone
  return (
    <PropertySection title={words.title} description={words.description} scId={scId}>
      {differ ? (
        <QuietNote>{words.differ}</QuietNote>
      ) : (
        <>
          {ids.map(id => (
            <PropertyRow
              key={id}
              label={nameOf(id)}
              hint={HINT_LEFT(words.rowHint)}
              actions={
                <ToolButton
                  icon={mdiClose}
                  label={words.remove(nameOf(id))}
                  description={words.removeHint}
                  tooltip={TIP_LEFT}
                  variant="row"
                  onClick={() => onChange(ids.filter(one => one !== id))}
                />
              }
            >
              {null}
            </PropertyRow>
          ))}
          <SelectField<string>
            label={words.add}
            value={null}
            unnamedLabel={words.choose}
            options={choices.filter(choice => !ids.includes(choice.value))}
            hint={HINT_LEFT(words.addHint)}
            scId={`${scId}.add`}
            onChange={id => onChange([...ids, id])}
          />
        </>
      )}
    </PropertySection>
  )
}
