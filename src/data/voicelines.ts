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
    bgColor: 0x07111b,
    fogColor: 0x07111b,
    ledColor: 0xdff8ff,
    ledEmissive: 0x9ef0ff,
    keyColor: 0xfff5e6,
    keyIntensity: 2.3,
    waterTint: 0x58d4e8,
    causticColor: 0x7ef2ff,
    hemiSky: 0x8be4ff,
    hemiGround: 0x162438,
  },
  reef: {
    id: 'reef',
    label: 'Deep Reef',
    bgColor: 0x040b16,
    fogColor: 0x040b16,
    ledColor: 0x62d9ff,
    ledEmissive: 0x2cc8ff,
    keyColor: 0x9be4ff,
    keyIntensity: 2.0,
    waterTint: 0x1d8fc9,
    causticColor: 0x45d8ff,
    hemiSky: 0x3ba8f5,
    hemiGround: 0x0b172c,
  },
  martian: {
    id: 'martian',
    label: 'Martian',
    bgColor: 0x110b16,
    fogColor: 0x110b16,
    ledColor: 0xffb38a,
    ledEmissive: 0xff8559,
    keyColor: 0xffcdb2,
    keyIntensity: 2.15,
    waterTint: 0x7a6ad8,
    causticColor: 0xffa685,
    hemiSky: 0xb78cff,
    hemiGround: 0x241428,
  },
};
