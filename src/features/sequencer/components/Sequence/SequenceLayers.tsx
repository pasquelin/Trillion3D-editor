import type { ComponentProps, RefObject } from 'react'

type SequenceLayersProps = ComponentProps<'canvas'> & {
  under: RefObject<HTMLCanvasElement | null>
  head: RefObject<HTMLCanvasElement | null>
}

/** The canvas a hand works on, and the head's layer above it (`useSequenceLayers`). */
export function SequenceLayers({ under, head, ...canvas }: SequenceLayersProps) {
  return (
    <div className="relative h-full w-full">
      <canvas
        {...canvas}
        ref={under}
        className="block h-full w-full outline-none"
        // Focusable, so a press on it takes the keys from the field that had them.
        tabIndex={0}
      />
      <canvas
        ref={head}
        aria-hidden
        // A press goes through the head's layer to what is under it.
        className="pointer-events-none absolute inset-0 block h-full w-full"
      />
    </div>
  )
}
