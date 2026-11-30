export type CameraPresetId = 'front' | 'closeup' | 'side' | 'top';

export interface CameraPreset {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS: readonly CameraPreset[] = [
  {
    id: 'front',
    label: 'Front',
    position: [0, 1.85, 6.7],
    target: [0, 1.55, 0],
  },
  {
    id: 'closeup',
    label: 'Close-Up',
    position: [0.35, 1.82, 3.85],
    target: [0, 1.62, 0],
  },
  {
    id: 'side',
    label: 'Side',
    position: [5.9, 2.0, 2.9],
    target: [0, 1.52, 0],
  },
  {
    id: 'top',
    label: 'Top',
    position: [0.2, 5.8, 4.1],
    target: [0, 1.45, 0],
  },
];

export type LightingPresetId = 'daylight' | 'reef' | 'martian';

export interface LightingPreset {
  id: LightingPresetId;
  label: string;
  bgColor: number;
  fogColor: number;
  ledColor: number;
  ledEmissive: number;
  keyColor: number;
  keyIntensity: number;
  waterTint: number;
  causticColor: number;
  hemiSky: number;
  hemiGround: number;
}

export const LIGHTING_PRESETS: Record<LightingPresetId, LightingPreset> = {
  daylight: {
    id: 'daylight',
    label: 'Daylight',
    bgColor: 0x050c14,
    fogColor: 0x050c14,
    ledColor: 0xc8f0ff,
    ledEmissive: 0x6ce4ff,
    keyColor: 0xfff3e0,
    keyIntensity: 1.35,
    waterTint: 0x2ca9c9,
    causticColor: 0x5ae2f8,
    hemiSky: 0x6bcce8,
    hemiGround: 0x0d1828,
  },
  reef: {
    id: 'reef',
    label: 'Deep Reef',
    bgColor: 0x030812,
    fogColor: 0x030812,
    ledColor: 0x4cc8ff,
    ledEmissive: 0x1fb2f5,
    keyColor: 0x7fd4ff,
    keyIntensity: 1.2,
    waterTint: 0x126ea6,
    causticColor: 0x2ec4f5,
    hemiSky: 0x2b8cd9,
    hemiGround: 0x081122,
  },
  martian: {
    id: 'martian',
    label: 'Martian',
    bgColor: 0x0d0812,
    fogColor: 0x0d0812,
    ledColor: 0xffa67a,
    ledEmissive: 0xf57449,
    keyColor: 0xffbfa0,
    keyIntensity: 1.28,
    waterTint: 0x5c4eb5,
    causticColor: 0xf28d6b,
    hemiSky: 0x9b72e6,
    hemiGround: 0x1a0e20,
  },
};
