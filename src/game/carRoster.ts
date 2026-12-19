export type CarClassId =
  | 'jdm-coupe'
  | 'muscle'
  | 'hypercar'
  | 'rally'
  | 'gt-sedan'
  | 'retro-compact';

export interface PaintSwatch {
  name: string;
  hex: string;
  caliper: string;
  accent: string;
}

export interface CarSpec {
  id: CarClassId;
  name: string;
  category: string;
  lengthM: number;
  widthM: number;
  topSpeedKmh: number;
  accelForce: number; // m/s^2 baseline
  grip: number; // lateral damping strength
  driftSlip: number; // drift turn multiplier
  dirtGripMultiplier: number; // bonus off-road / gravel stability
  mass: number; // relative collision weight
  suspensionSoftness: number; // visual pitch/roll multiplier
  engineBaseHz: number;
  engineType: 'sawtooth' | 'triangle' | 'square';
  engineHarmonic: number;
  statSpeed: number; // 0..100 for minimal UI bars
  statGrip: number;
  statDrift: number;
  paints: PaintSwatch[];
}

export const CAR_ROSTER: CarSpec[] = [
  {
    id: 'jdm-coupe',
    name: 'Kaze RS',
    category: 'Coupe',
    lengthM: 4.46,
    widthM: 1.92,
    topSpeedKmh: 256,
    accelForce: 26.0,
    grip: 10.2,
    driftSlip: 1.48,
    dirtGripMultiplier: 0.92,
    mass: 1.0,
    suspensionSoftness: 1.0,
    engineBaseHz: 62,
    engineType: 'sawtooth',
    engineHarmonic: 2.0,
    statSpeed: 80,
    statGrip: 82,
    statDrift: 92,
    paints: [
      { name: 'Steel Blue', hex: '#2e5c8a', caliper: '#ff9f0a', accent: '#16181c' },
      { name: 'Sunburst', hex: '#d98a1c', caliper: '#18181b', accent: '#16181c' },
      { name: 'Pearl White', hex: '#e6e8eb', caliper: '#c92a2a', accent: '#181a1f' },
      { name: 'Emerald', hex: '#1e664b', caliper: '#f5b700', accent: '#131618' },
      { name: 'Slate', hex: '#343840', caliper: '#ff9f0a', accent: '#16171a' },
    ],
  },
  {
    id: 'muscle',
    name: 'Valiant V8',
    category: 'Muscle',
    lengthM: 4.76,
    widthM: 2.02,
    topSpeedKmh: 264,
    accelForce: 28.5,
    grip: 8.6,
    driftSlip: 1.58,
    dirtGripMultiplier: 0.85,
    mass: 1.38,
    suspensionSoftness: 1.25,
    engineBaseHz: 42,
    engineType: 'sawtooth',
    engineHarmonic: 1.5,
    statSpeed: 86,
    statGrip: 68,
    statDrift: 96,
    paints: [
      { name: 'Burnt Copper', hex: '#a84724', caliper: '#ffd166', accent: '#161618' },
      { name: 'Jet Black', hex: '#202227', caliper: '#d92626', accent: '#d8dbe0' },
      { name: 'Deep Navy', hex: '#1d3557', caliper: '#e9ecef', accent: '#111419' },
      { name: 'Forest', hex: '#264d36', caliper: '#ff9f0a', accent: '#151817' },
      { name: 'Crimson', hex: '#9e1b22', caliper: '#e6e8eb', accent: '#141517' },
    ],
  },
  {
    id: 'hypercar',
    name: 'Vespera GT',
    category: 'Hyper',
    lengthM: 4.58,
    widthM: 2.06,
    topSpeedKmh: 304,
    accelForce: 32.5,
    grip: 13.0,
    driftSlip: 1.22,
    dirtGripMultiplier: 0.72,
    mass: 0.96,
    suspensionSoftness: 0.72,
    engineBaseHz: 78,
    engineType: 'triangle',
    engineHarmonic: 2.5,
    statSpeed: 98,
    statGrip: 96,
    statDrift: 74,
    paints: [
      { name: 'Corsa Red', hex: '#c82323', caliper: '#ffd166', accent: '#15171b' },
      { name: 'Titanium', hex: '#7a818c', caliper: '#ff9f0a', accent: '#14161a' },
      { name: 'Amber', hex: '#d97a0e', caliper: '#18191c', accent: '#15171b' },
      { name: 'Alabaster', hex: '#e9ecef', caliper: '#c82323', accent: '#16181c' },
      { name: 'Obsidian', hex: '#1f2228', caliper: '#ff9f0a', accent: '#2c3038' },
    ],
  },
  {
    id: 'rally',
    name: 'Terra WRX',
    category: 'Rally',
    lengthM: 4.32,
    widthM: 1.94,
    topSpeedKmh: 234,
    accelForce: 27.0,
    grip: 11.4,
    driftSlip: 1.38,
    dirtGripMultiplier: 1.48,
    mass: 1.05,
    suspensionSoftness: 1.35,
    engineBaseHz: 56,
    engineType: 'square',
    engineHarmonic: 2.0,
    statSpeed: 72,
    statGrip: 90,
    statDrift: 88,
    paints: [
      { name: 'Cobalt', hex: '#23518c', caliper: '#f5b700', accent: '#1a1c20' },
      { name: 'Sandstone', hex: '#b89f7d', caliper: '#18181b', accent: '#1c1d20' },
      { name: 'Chalk', hex: '#dde0e3', caliper: '#d92626', accent: '#1b1c1f' },
      { name: 'Olive', hex: '#4a5c3a', caliper: '#ff9f0a', accent: '#181a18' },
      { name: 'Brick', hex: '#a6342a', caliper: '#e9ecef', accent: '#18181b' },
    ],
  },
  {
    id: 'gt-sedan',
    name: 'Meridian S',
    category: 'Sedan',
    lengthM: 4.78,
    widthM: 1.96,
    topSpeedKmh: 268,
    accelForce: 24.8,
    grip: 11.2,
    driftSlip: 1.28,
    dirtGripMultiplier: 0.90,
    mass: 1.28,
    suspensionSoftness: 0.92,
    engineBaseHz: 52,
    engineType: 'triangle',
    engineHarmonic: 2.0,
    statSpeed: 84,
    statGrip: 86,
    statDrift: 78,
    paints: [
      { name: 'Graphite', hex: '#3e434c', caliper: '#ff9f0a', accent: '#191b1f' },
      { name: 'Glacier', hex: '#d4dce3', caliper: '#23518c', accent: '#17191d' },
      { name: 'British Green', hex: '#1e4234', caliper: '#d9a441', accent: '#161817' },
      { name: 'Burgundy', hex: '#6e212b', caliper: '#e6e8eb', accent: '#171619' },
      { name: 'Midnight', hex: '#1e2c42', caliper: '#ff9f0a', accent: '#14161a' },
    ],
  },
  {
    id: 'retro-compact',
    name: 'Sprint 84',
    category: 'Retro',
    lengthM: 3.92,
    widthM: 1.78,
    topSpeedKmh: 218,
    accelForce: 24.2,
    grip: 10.6,
    driftSlip: 1.44,
    dirtGripMultiplier: 1.08,
    mass: 0.78,
    suspensionSoftness: 1.18,
    engineBaseHz: 70,
    engineType: 'sawtooth',
    engineHarmonic: 1.99,
    statSpeed: 64,
    statGrip: 80,
    statDrift: 90,
    paints: [
      { name: 'Cream', hex: '#dfd7c5', caliper: '#c82323', accent: '#232428' },
      { name: 'Terracotta', hex: '#b54a32', caliper: '#f5f5f7', accent: '#1d1d20' },
      { name: 'Sage', hex: '#5f7a68', caliper: '#ff9f0a', accent: '#1c1e1d' },
      { name: 'Ochre', hex: '#c79a2e', caliper: '#1a1b1e', accent: '#1c1c1e' },
      { name: 'Slate Teal', hex: '#386375', caliper: '#ff9f0a', accent: '#191c1e' },
    ],
  },
];

export function getCarSpec(id: CarClassId): CarSpec {
  return CAR_ROSTER.find((c) => c.id === id) ?? CAR_ROSTER[0];
}
