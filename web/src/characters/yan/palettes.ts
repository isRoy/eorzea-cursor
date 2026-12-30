import type { CharacterVariant } from '../types';

export interface YanPalette {
  id: string;
  outline: string;
  // Golden fluffy wool body + chubby wool legs + round tail
  woolBase: string;
  woolHighlight: string;
  woolShade: string;
  woolRim: string;
  // Giant smooth matte dark head (signature FF14 Yan silhouette!)
  headBase: string;
  headHighlight: string;
  headShade: string;
  // Tiny dark conical hooves
  hoof: string;
  // Giant segmented dusty burgundy-brown ram horns
  hornBase: string;
  hornHighlight: string;
  hornShade: string;
  hornRib: string;
  hornSpecular: string;
  // Huge iconic staring eyes
  scleraTop: string;
  scleraBottom: string;
  eyeIrisTop: string;
  eyeIrisBottom: string;
  impactColor: string;
}

export const YAN_VARIANTS: readonly CharacterVariant[] = [
  {
    id: 'classic',
    name: '经典零式羊 (M6S)',
    description: '深棕大头 + 暗酒红节角 + 金黄绒毛短腿，还原游戏本尊',
    swatch: '#e3b73b',
  },
  {
    id: 'sugar',
    name: '糖糖绘本羊',
    description: '奶油浅黄绒毛 + 可可棕头 + 莓果粉红角，致敬 M6S 糖糖',
    swatch: '#f7e5ef',
  },
  {
    id: 'roast',
    name: '狂暴烤全羊',
    description: '炭黑暗紫绒毛 + 漆黑大头 + 熔岩赤角，社区烤全羊梗',
    swatch: '#46384d',
  },
] as const;

export const YAN_PALETTES: Record<string, YanPalette> = {
  classic: {
    id: 'classic',
    outline: '#1e1715',
    woolBase: '#e4b739',
    woolHighlight: '#fce478',
    woolShade: '#a67418',
    woolRim: 'rgba(255, 248, 198, 0.34)',
    headBase: '#352e2b',
    headHighlight: '#5b504a',
    headShade: '#1c1715',
    hoof: '#2a211d',
    hornBase: '#7c484a',
    hornHighlight: '#b77d7f',
    hornShade: '#421e21',
    hornRib: 'rgba(34, 12, 15, 0.62)',
    hornSpecular: 'rgba(255, 224, 225, 0.38)',
    scleraTop: '#ede9d6',
    scleraBottom: '#b8b097',
    eyeIrisTop: '#1d1614',
    eyeIrisBottom: '#4e3c30',
    impactColor: '#ffbe3d',
  },
  sugar: {
    id: 'sugar',
    outline: '#2b1b28',
    woolBase: '#f7e8f0',
    woolHighlight: '#ffffff',
    woolShade: '#d9b5ca',
    woolRim: 'rgba(255, 255, 255, 0.45)',
    headBase: '#4c3844',
    headHighlight: '#745968',
    headShade: '#2d1e27',
    hoof: '#3b2833',
    hornBase: '#c8688b',
    hornHighlight: '#ffb5d0',
    hornShade: '#7d3050',
    hornRib: 'rgba(66, 20, 40, 0.52)',
    hornSpecular: 'rgba(255, 236, 244, 0.45)',
    scleraTop: '#f5f2e8',
    scleraBottom: '#cbc3b2',
    eyeIrisTop: '#221520',
    eyeIrisBottom: '#5c3c55',
    impactColor: '#ff7ec4',
  },
  roast: {
    id: 'roast',
    outline: '#120d14',
    woolBase: '#4c3c54',
    woolHighlight: '#735d7f',
    woolShade: '#2a1f30',
    woolRim: 'rgba(176, 146, 194, 0.28)',
    headBase: '#221c21',
    headHighlight: '#433841',
    headShade: '#110d11',
    hoof: '#171216',
    hornBase: '#b8422c',
    hornHighlight: '#ff965a',
    hornShade: '#661812',
    hornRib: 'rgba(32, 6, 6, 0.65)',
    hornSpecular: 'rgba(255, 212, 168, 0.42)',
    scleraTop: '#ebe3d3',
    scleraBottom: '#b0a28b',
    eyeIrisTop: '#240c0c',
    eyeIrisBottom: '#822b1a',
    impactColor: '#ff5e36',
  },
};

export function getYanPalette(variantId: string): YanPalette {
  return YAN_PALETTES[variantId] ?? YAN_PALETTES.classic;
}
