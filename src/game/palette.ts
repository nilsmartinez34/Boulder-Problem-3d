import type { BlockStyle, HoldDefinition } from '../domain/types';

export const holdColors: Record<string, number> = {
  bac: 0xf29c38,
  reglette: 0x5cc8d7,
  arquée: 0xf06b7d,
  bidoigt: 0xa98ae8,
  inversée: 0xf2c14e,
  plat: 0x7ed6a5,
  volume: 0x8ea7c1,
  compression: 0xe58c55,
};

export const sprayColors = [
  0xff4d6d,
  0xffd166,
  0x06d6a0,
  0x4cc9f0,
  0xb388ff,
  0xff8c42,
  0xf72585,
  0x80ed99,
];

export function holdColorHex(style: BlockStyle, hold: HoldDefinition, index: number): number {
  if (style === 'spray') return sprayColors[index % sprayColors.length];
  return holdColors[hold.type] ?? 0xffffff;
}
