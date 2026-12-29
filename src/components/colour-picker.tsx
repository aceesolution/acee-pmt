import { type BoardBackground, boardBackgrounds } from "@/lib/board-backgrounds";
import { boardTone } from "./board-tone";

type Props = { value: BoardBackground; onChange: (colour: BoardBackground) => void };

export function ColourPicker({ value, onChange }: Props) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-semibold">Colour</legend>
      <div className="flex flex-wrap gap-2">
        {boardBackgrounds.map((colour) => (
          <input
            key={colour}
            type="radio"
            name="background"
            value={colour}
            aria-label={colour[0].toUpperCase() + colour.slice(1)}
            checked={value === colour}
            onChange={() => onChange(colour)}
            // The dot in the middle shows the choice, so it does not depend on the colour or the ring.
            className={`${boardTone[colour]} grid size-11 cursor-pointer appearance-none place-items-center rounded-lg bg-(--tone) before:size-3.5 before:rounded-full before:bg-card before:opacity-0 checked:before:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink active:opacity-80 forced-colors:appearance-auto`}
          />
        ))}
      </div>
    </fieldset>
  );
}
