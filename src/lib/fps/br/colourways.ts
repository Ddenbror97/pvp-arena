/**
 * The Central Hospital quarter's colourways (art/blender/br/towns/designs_hospital.py
 * `colourway`): a building's copy in another finish, with the same shape: the same collision,
 * the same window panes, the same furniture sites. Those tables hold the base model's entry
 * only (frontend audit M3, 2026-12-06); a colourway reads its base's.
 */
export const COLOURWAY_OF: Readonly<Record<string, string>> = {
  "hq-gable-flats-sage": "hq-gable-flats",
  "hq-hill-flats-brick": "hq-hill-flats",
  "hq-loggia-flats-ochre": "hq-loggia-flats",
  "hq-sawtooth-rowhouses-terra": "hq-sawtooth-rowhouses",
  "hq-white-gable-house": "hq-black-gable-house",
  "hq-square-cafe-blue": "hq-square-cafe",
};

/** The model whose shape tables `model` uses: its base for a colourway, else itself. */
export const shapeOf = (model: string) => COLOURWAY_OF[model] ?? model;
