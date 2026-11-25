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
      /** Rock of the layers: 0 red sandstone, 1 Aktau, 2 pale clay, 3 black. */
      rock: z.number().int().optional(),
      /** Top above the place, kilometres: where the mark of the place goes. */
      height: z.number().optional(),
      sha256: z.string().length(64),
    }),
  ),
});

export type ModelInfo = z.infer<typeof ModelsSchema>["models"][number];

/** Where to stand to see a place well: degrees and kilometres. `focus` = middle of the picture, kilometres east and south of the place. */
export type PlaceView = { bearing: number; pitch: number; distance: number; focus: readonly [number, number] };

export type PlaceModel = {
  file: string;
  yaw?: number;
  scale?: number;
  /** Kilometres east and south of the place, for a place in the middle of the water. */
  at?: readonly [number, number];
  view: PlaceView;
};

const view = (bearing: number, pitch: number, distance: number, east = 0, south = 0): PlaceView => ({ bearing, pitch, distance, focus: [east, south] });

/** Places without an entry are shown by their mark only. */
export const PLACE_MODELS: Readonly<Record<string, PlaceModel>> = {
  charyn: { file: "charyn", view: view(222, 72, 3.0, 0.5, 0.25) },
  "black-canyon": { file: "black-canyon", view: view(58, 66, 2.7, 0.15, 0.1) },
  "moon-canyon": { file: "moon-canyon", view: view(60, 70, 2.4, 0.5, 0.12) },
  "kolsai-1": { file: "kolsai", view: view(14, 70, 1.4, 0.02, -0.04) },
  "kolsai-2": { file: "kolsai-2", view: view(165, 70, 1.9) },
  kaindy: { file: "kaindy", view: view(140, 70, 1.15) },
  "big-almaty-lake": { file: "big-almaty-lake", view: view(155, 71, 2.5, 0.05, 0.1) },
  "issyk-lake": { file: "issyk-lake", view: view(80, 66, 2.3, -0.15, -0.1) },
  bartogay: { file: "cairn", at: [1.15, -0.67], view: view(240, 74, 2.4) },
  medeu: { file: "medeu", view: view(162, 69, 1.5) },
  shymbulak: { file: "shymbulak", view: view(112, 70, 2.1, -0.2, 0.1) },
  "kok-tobe": { file: "kok-tobe", view: view(205, 74, 1.9) },
  "butakovka-waterfall": { file: "waterfall", yaw: 25, view: view(35, 68, 1.0) },
  "bear-waterfall": { file: "waterfall", yaw: 20, view: view(20, 68, 1.0) },
  "tamgaly-tas": { file: "tamgaly-tas", yaw: 45, view: view(40, 73, 0.9) },
  "singing-dune": { file: "singing-dune", view: view(318, 72, 2.9, 0.2, 0.0) },
  "aktau-mountains": { file: "aktau", view: view(20, 70, 3.1, 0.5, -0.65) },
  almaty: { file: "city", view: view(165, 73, 2.3) },
  saty: { file: "village", yaw: 80, view: view(190, 72, 1.35) },
  kegen: { file: "village", yaw: 20, view: view(150, 73, 1.35) },
  esik: { file: "village", yaw: 130, view: view(185, 73, 1.35) },
  basshi: { file: "village", yaw: 200, view: view(10, 73, 1.35) },
  qonaev: { file: "village", yaw: 310, view: view(330, 73, 1.35) },
};

/** Any other place of a pack: a traveller's cairn. */
export const DEFAULT_MODEL = "cairn";

export const DEFAULT_VIEW: PlaceView = view(20, 62, 7);

export function viewOf(placeId: string): PlaceView {
  return PLACE_MODELS[placeId]?.view ?? DEFAULT_VIEW;
}
