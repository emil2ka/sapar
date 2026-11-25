/** Which model stands at which place of the pack. Pure. */
import { z } from "zod";

export const MODELS_URL = "/models";

export const ModelsSchema = z.object({
  version: z.string(),
  bytes: z.number().int(),
  models: z.array(
    z.object({
      name: z.string(),
      bytes: z.number().int(),
      triangles: z.number().int(),
      /** Kilometres for a place, metres for the car. */
      radius: z.number().positive(),
      /** Middle of the model relative to the place, kilometres east and south. */
      offset: z.tuple([z.number(), z.number()]).optional(),
      /** Brings its own ground; otherwise it stands on the terrain. */
      ground: z.boolean().optional(),
      /** Digs into the ground, like a canyon. */
      digs: z.boolean().optional(),
      /** Water of a lake above the place, kilometres. */
      level: z.number().optional(),
      trees: z.number().int().optional(),
      /** Top above the place, kilometres: where the mark of the place goes. */
      height: z.number().optional(),
      sha256: z.string().length(64),
    }),
  ),
});

export type ModelInfo = z.infer<typeof ModelsSchema>["models"][number];

/** Where to stand to see a place well: degrees and kilometres. */
export type PlaceView = { bearing: number; pitch: number; distance: number };

export type PlaceModel = { file: string; yaw?: number; scale?: number; view: PlaceView };

const view = (bearing: number, pitch: number, distance: number): PlaceView => ({ bearing, pitch, distance });

/** Places without an entry are shown by their mark only. */
export const PLACE_MODELS: Readonly<Record<string, PlaceModel>> = {
  charyn: { file: "charyn", view: view(226, 70, 3.6) },
  "kolsai-1": { file: "kolsai", view: view(184, 76, 2.5) },
};

export const DEFAULT_VIEW: PlaceView = view(20, 62, 7);

export function viewOf(placeId: string): PlaceView {
  return PLACE_MODELS[placeId]?.view ?? DEFAULT_VIEW;
}
