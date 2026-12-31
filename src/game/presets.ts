// Kursi (fungsi: tv/card/work), kasur, dapur, pintu, dan TV tiap rumah (meter).
export interface BedPreset {
  box: [number, number, number, number];
  y: number;
  yaw: number;
  heads: [number, number][];
}

export interface KitchenPreset {
  box: [number, number, number, number];
  y: number;
}

export type SeatTuple = [number, number, number, number, ('tv' | 'card' | 'work')?];
export type DoorDef = [number, number, number, number, number, number, number, RegExp?];

export interface MapPreset {
  spawn: [number, number, number];
  seats: SeatTuple[];
  beds: BedPreset[];
  kitchen: KitchenPreset[];
  spots: {
    tv: {
      p: [number, number, number];
      n: [number, number, number];
      w: number;
    };
  };
  doors?: DoorDef[];
}

export const PRESET: Record<string, MapPreset> = {
  Modern: {
    spawn: [3, 0.3, -3],
    seats: [
      [4.8, 0.02, -5.9, 1.5708, 'tv'],
      [4.8, 0.02, -5.2, 1.5708, 'tv'],
      [4.8, 0.02, -4.5, 1.5708, 'tv'],
      [2.7, 0.02, -6.65, 3.1416, 'tv'],
      [3.35, 0.02, -6.65, 3.1416, 'tv'],
      [4.0, 0.02, -6.65, 3.1416, 'tv'],
      [-1.26, 0.06, -3.5, 3.1416, 'card'],
      [-1.26, 0.07, -2.0, 0, 'card'],
      [-2.0, 0.05, -2.74, -1.5708, 'card'],
      [-0.52, 0.06, -2.74, 1.5708, 'card'],
      [-5.64, 0.05, 0.76, -1.5708, 'card'],
      [-4.56, 0.08, 0.76, 1.5708, 'card'],
      [3.9, 0.24, -1.36, -1.5708],
      [3.9, 0.24, -0.7, -1.5708],
      [3.9, 0.24, 0.04, -1.5708],
      [1.4, 0.0, 0.9, 0],
      [-4.8, 0.0, 2.7, 3.1416],
      [-3.16, 0.0, 2.7, 3.1416],
      [2.24, 0.0, 2.7, 3.1416],
      [3.8, 0.0, 2.7, 3.1416],
      [-0.9, 0.05, 0.4, -1.5708, 'card'],
      [0.3, 0.37, 0.4, 1.5708, 'card'],
      [-1.6, 3.04, -1.7, 0, 'work'],
      [1.2, 3.08, -0.3, -1.5708],
      [1.2, 3.08, 0.6, -1.5708],
      [-5.5, 3.08, 1.05, 0],
      [-4.7, 3.08, 1.05, 0],
    ],
    beds: [
      { box: [-5.6, -3.3, -3.5, -1.5], y: 2.95, yaw: 1.5708, heads: [[-3.75, -2.9], [-3.75, -2.1]] },
      { box: [2.9, 5.2, -1.9, 0.3], y: 2.95, yaw: 1.5708, heads: [[4.7, -1.2], [4.7, -0.35]] },
    ],
    kitchen: [{ box: [-6.3, -5.5, -6.5, 0], y: 0 }],
    spots: { tv: { p: [4.591, 0.885, -2.476], n: [-0.33, 0, -0.944], w: 1.14 } },
    doors: [
      [-2.11, -2.06, 0, 2.24, -6.44, -5.58, 1],
      [-3.38, -3.33, 0, 2.24, -4.18, -3.32, 1],
      [2.32, 3.18, 2.95, 5.19, -3.15, -3.11, 1],
      [4.03, 4.89, 2.95, 5.19, -3.16, -3.11, 1],
      [-3.14, -3.1, 2.95, 5.19, -4.94, -4.08, 1],
      [-5.89, -5.03, 2.95, 5.19, -5.25, -5.2, 1],
      [-1.18, -0.25, 0.03, 2.23, -7.2, -7.16, 1],
      [-5.89, -4.28, -0.01, 2.4, 1.5, 1.56, -1, /^(noir_001|fenetre_032______phong1sg6)$/],
      [1.11, 2.71, -0.01, 2.4, 1.5, 1.56, -1, /^(noir_001|fenetre_032______phong1sg6)$/],
      [3.4, 5.01, -0.01, 2.4, 1.5, 1.56, -1, /^(noir_001|fenetre_032______phong1sg6)$/],
      [-1.26, 0.35, -0.01, 2.4, -0.83, -0.74, -1, /^(noir_001|fenetre_032______phong1sg6)$/],
    ],
  },
};

export const PREVIEW_SHOTS: [[number, number, number], [number, number, number], [number, number, number]][] = [
  [[2.4, 1.55, -3.2], [3.1, 1.45, -3.9], [4.6, 0.8, -5.9]], // ruang TV
  [[0.5, 1.6, -4.3], [0.3, 1.55, -3.3], [-2, 0.8, -2.6]],   // meja makan
  [[-3.4, 1.6, -0.6], [-3.6, 1.55, -1.8], [-6, 1, -3.4]],   // dapur
  [[-5.5, 4.5, -1.5], [-5.5, 4.4, -2.1], [-3.8, 3.5, -2.7]], // kamar tidur
];
