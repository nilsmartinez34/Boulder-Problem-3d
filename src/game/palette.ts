import type { BlockStyle, HoldDefinition } from '../domain/types';

/**
 * Palette de couleurs pour les prises selon leur type (styles comp/psycho).
 * Couleurs hex (entier 0xRRGGBB) utilisées par InstancedMesh.setColorAt().
 */
export const holdColors: Record<string, number> = {
  bac: 0xf29c38,        // Orange chaud
  reglette: 0x5cc8d7,   // Cyan clair
  arquée: 0xf06b7d,     // Rose corail
  bidoigt: 0xa98ae8,    // Violet doux
  inversée: 0xf2c14e,   // Jaune doré
  plat: 0x7ed6a5,       // Vert menthe
  volume: 0x8ea7c1,     // Bleu gris
  compression: 0xe58c55, // Orange terre
};

/**
 * Palette multicolore pour le Spraywall (style 'spray').
 * 8 couleurs vives cyclées par index de prise.
 */
export const sprayColors = [
  0xff4d6d,  // Rouge vif
  0xffd166,  // Jaune
  0x06d6a0,  // Vert émeraude
  0x4cc9f0,  // Bleu ciel
  0xb388ff,  // Violet
  0xff8c42,  // Orange
  0xf72585,  // Rose magenta
  0x80ed99,  // Vert clair
];

/**
 * Retourne la couleur hex pour une prise selon le style du bloc.
 * - style 'spray' : cycle dans sprayColors selon index
 * - autres styles : couleur par type (holdColors) ou blanc par défaut
 * @param style Style du bloc ('comp' | 'psycho' | 'spray')
 * @param hold Définition de la prise (pour .type)
 * @param index Index de la prise dans le bloc (pour spray)
 * @returns Couleur hex (entier 0xRRGGBB)
 */
export function holdColorHex(style: BlockStyle, hold: HoldDefinition, index: number): number {
  if (style === 'spray') return sprayColors[index % sprayColors.length];
  return holdColors[hold.type] ?? 0xffffff;
}
