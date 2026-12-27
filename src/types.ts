export type FurTheme =
  | 'orange'
  | 'black'
  | 'cream'
  | 'calico'
  | 'siamese'
  | 'silver_tabby'
  | 'gray'
  | 'white'
  | 'custom';
export type SpeciesId =
  | 'cat'
  | 'fox'
  | 'bunny'
  | 'puppy'
  | 'bear'
  | 'shiba'
  | 'red_panda'
  | 'hamster'
  | 'duck'
  | 'frog'
  | 'penguin'
  | 'capybara';
export type RendererMode = 'sprite2d' | '3d';
export type CompanionMode = 'mini' | 'mixed';
export type FxStyle = 'minimal' | 'soft' | 'off';
export type AccessoryType = 'none' | 'bow' | 'hat' | 'glasses' | 'collar';
export type OutlineStyle = 'normal' | 'thin' | 'none';
export type ToyMode = 'none' | 'yarn' | 'mouse' | 'feather' | 'fish' | 'surprise';
export type ShellCursorMode = 'cat' | 'os' | 'off';
export type TypingMode = 'any_key' | 'text_input';
export type RestPosition = 'cursor' | 'bottom_right' | 'bottom_left' | 'top_right' | 'top_left';
export type GpuMode = 'auto' | 'high' | 'eco';
export type FurStyle = 'smooth' | 'fluffy' | 'plush';

export interface FeedState {
  active: boolean;
  durationMins: number;
  endsAtMs: number;
  remainingSecs: number;
}

export interface OverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AnimSpeeds {
  global: number;       // 0.4 .. 2.5 master multiplier
  slapUp: number;       // 0.4 .. 3.0 paw raise (base 42ms)
  slapDown: number;     // 0.4 .. 3.0 paw smash down (base 68ms)
  walkRun: number;      // 0.4 .. 2.5 walk trot & run gallop
  scroll: number;       // 0.4 .. 2.5 scroll scratch & tail whip
  drag: number;         // 0.4 .. 2.5 drag play-bow & wag
  idle: number;         // 0.4 .. 2.5 idle breath, sit, loaf, sleep
  tricks: number;       // 0.4 .. 2.5 meow, stretch, groom, knead, tail chase, scratch ear, stalk, pounce, eat
  reactions: number;    // 0.4 .. 2.5 belly rub, dizzy spin, wake up, loading
}

export const DEFAULT_ANIM_SPEEDS: AnimSpeeds = {
  global: 1.0,
  slapUp: 1.0,
  slapDown: 1.0,
  walkRun: 1.0,
  scroll: 1.0,
  drag: 1.0,
  idle: 1.0,
  tricks: 1.0,
  reactions: 1.0,
};

export interface CatSettings {
  enabled: boolean;
  hideOsCursor: boolean;
  keepIbeam: boolean;
  restoreOnShell: boolean;
  shellCursorMode: ShellCursorMode;
  autoHideFullscreen: boolean;
  scale: number;            // 0.30 .. 1.80
  opacity: number;          // 0.35 .. 1.0
  speed: number;            // 0.5 .. 1.8
  tiltStrength: number;     // 0.0 .. 1.0
  offsetPx: number;         // 0 .. 48
  petSensitivity: number;   // 0.5 .. 1.8
  idleSecs: number;         // 4 .. 30
  furTheme: FurTheme;
  customFurHex: string;     // #RRGGBB
  customStripeHex: string;  // #RRGGBB
  furStyle: FurStyle;
  rendererMode: RendererMode;
  species: SpeciesId;
  accessory: AccessoryType;
  outlineStyle: OutlineStyle;
  toyMode: ToyMode;
  laserPounce: boolean;
  companionCount: number;   // 0 .. 2
  companionMode: CompanionMode;
  compactOverlay: boolean;
  typingRhythm: boolean;
  typingMode: TypingMode;
  typingMinKeys: number;    // 1 .. 20
  windowPerch: boolean;
  musicBounce: boolean;
  pomodoroEnabled: boolean;
  pomodoroMins: number;     // 5 .. 90
  sfxEnabled: boolean;
  sfxVolume: number;        // 0.0 .. 1.0
  customMeowSfx: boolean;
  customPurrSfx: boolean;
  fxEnabled: boolean;
  fxStyle: FxStyle;
  showHotspot: boolean;
  showBones: boolean;
  sleepEnabled: boolean;
  restPosition: RestPosition;
  autoStart: boolean;
  autoCheckUpdates: boolean;
  gpuMode: GpuMode;
  animSpeeds: AnimSpeeds;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  downloadUrl: string | null;
  sha256: string | null;
  notes: string;
}

export interface PerchTarget {
  x: number;
  y: number;
}

export const DEFAULT_SETTINGS: CatSettings = {
  enabled: true,
  hideOsCursor: true,
  keepIbeam: true,
  restoreOnShell: true,
  shellCursorMode: 'cat',
  autoHideFullscreen: true,
  scale: 0.70,
  opacity: 1.0,
  speed: 1.0,
  tiltStrength: 0.8,
  offsetPx: 22,
  petSensitivity: 1.0,
  idleSecs: 8,
  furTheme: 'orange',
  customFurHex: '#ee8e35',
  customStripeHex: '#c55f14',
  furStyle: 'fluffy',
  rendererMode: '3d',
  species: 'cat',
  accessory: 'none',
  outlineStyle: 'normal',
  toyMode: 'none',
  laserPounce: true,
  companionCount: 0,
  companionMode: 'mini',
  compactOverlay: false,
  typingRhythm: true,
  typingMode: 'any_key',
  typingMinKeys: 1,
  windowPerch: false,
  musicBounce: false,
  pomodoroEnabled: false,
  pomodoroMins: 25,
  sfxEnabled: true,
  sfxVolume: 0.5,
  customMeowSfx: false,
  customPurrSfx: false,
  fxEnabled: true,
  fxStyle: 'minimal',
  showHotspot: true,
  showBones: false,
  sleepEnabled: true,
  restPosition: 'cursor',
  autoStart: false,
  autoCheckUpdates: true,
  gpuMode: 'auto',
  animSpeeds: { ...DEFAULT_ANIM_SPEEDS },
};

export interface FurPalette {
  label: string;
  fur: string;
  shade: string;
  stripe: string;
  cream: string;
  innerEar: string;
  blush: string;
  mouth: string;
  eyeRing: string;
  pupil: string;
  nose: string;
  outline: string;
  showStripes: number;
  pointMask?: number; // 1.0 enables Siamese seal-point dark mask/ears/paws/tail tip
  swatch: string;
}

export const FUR_PALETTES: Record<Exclude<FurTheme, 'custom'>, FurPalette> = {
  orange: {
    label: 'Orange',
    fur: '#EE8E35',
    shade: '#E58328',
    stripe: '#C55F14',
    cream: '#FCEBD0',
    innerEar: '#DC784A',
    blush: '#F5857A',
    mouth: '#3B1606',
    eyeRing: '#FFF3D6',
    pupil: '#1D0D04',
    nose: '#F17A80',
    outline: '#fbf5e9',
    showStripes: 1.0,
    swatch: '#EE8E35',
  },
  black: {
    label: 'Tuxedo',
    fur: '#1b1924',
    shade: '#121018',
    stripe: '#292635',
    cream: '#fbf5e9',
    innerEar: '#4a3542',
    blush: '#9c5b69',
    mouth: '#6b607a',
    eyeRing: '#f2c14e',
    pupil: '#0c0a0f',
    nose: '#f27f84',
    outline: '#fbf5e9',
    showStripes: 0.0,
    swatch: '#1b1924',
  },
  cream: {
    label: 'Cream',
    fur: '#f2dec0',
    shade: '#e7cea9',
    stripe: '#caa174',
    cream: '#fff9ef',
    innerEar: '#ebb2a5',
    blush: '#f59892',
    mouth: '#6e472b',
    eyeRing: '#ffffff',
    pupil: '#2c180c',
    nose: '#f08b90',
    outline: '#fbf5e9',
    showStripes: 0.55,
    swatch: '#f2dec0',
  },
  calico: {
    label: 'Calico',
    fur: '#f9f3e8',
    shade: '#efe5d4',
    stripe: '#df7b2c',
    cream: '#fffaf0',
    innerEar: '#f0aa9e',
    blush: '#f59d96',
    mouth: '#4a2818',
    eyeRing: '#ffffff',
    pupil: '#22120a',
    nose: '#f1858d',
    outline: '#fbf5e9',
    showStripes: 1.0,
    swatch: 'linear-gradient(135deg, #f9f3e8 35%, #df7b2c 35% 70%, #2c2420 70%)',
  },
  siamese: {
    label: 'Siamese',
    fur: '#f2e6d0',
    shade: '#e2d2b5',
    stripe: '#4f3629',
    cream: '#fbf5e9',
    innerEar: '#a37c6d',
    blush: '#eb9e9a',
    mouth: '#3d2418',
    eyeRing: '#5caee8',
    pupil: '#152236',
    nose: '#6c493a',
    outline: '#fbf5e9',
    showStripes: 0.0,
    pointMask: 1.0,
    swatch: 'linear-gradient(135deg, #f2e6d0 55%, #4f3629 55%)',
  },
  silver_tabby: {
    label: 'Silver',
    fur: '#d2d8e0',
    shade: '#bcc4cf',
    stripe: '#4b535f',
    cream: '#f3f5f8',
    innerEar: '#daa6b0',
    blush: '#eca0aa',
    mouth: '#2a3038',
    eyeRing: '#92cc9c',
    pupil: '#161b22',
    nose: '#e6949e',
    outline: '#fbf5e9',
    showStripes: 1.0,
    swatch: 'linear-gradient(135deg, #d2d8e0 55%, #4b535f 55%)',
  },
  gray: {
    label: 'Gray',
    fur: '#9aa3ad',
    shade: '#86909b',
    stripe: '#5d6772',
    cream: '#eceff2',
    innerEar: '#d6a4ab',
    blush: '#ec9ca4',
    mouth: '#2c3038',
    eyeRing: '#ffffff',
    pupil: '#161a1f',
    nose: '#e8959e',
    outline: '#fbf5e9',
    showStripes: 0.9,
    swatch: '#9aa3ad',
  },
  white: {
    label: 'White',
    fur: '#f6f6f7',
    shade: '#e7e8ec',
    stripe: '#d7dae0',
    cream: '#ffffff',
    innerEar: '#f3b7c0',
    blush: '#f7a5ae',
    mouth: '#484a52',
    eyeRing: '#7dd3fc',
    pupil: '#1a232e',
    nose: '#f396a2',
    outline: '#e5e7eb',
    showStripes: 0.0,
    swatch: '#f6f6f7',
  },
};

export const OUTLINE_THICKNESS: Record<OutlineStyle, number> = {
  normal: 0.044,
  thin: 0.020,
  none: 0.0,
};

export function resolvePalette(settings: CatSettings): FurPalette {
  if (settings.furTheme !== 'custom') {
    return FUR_PALETTES[settings.furTheme] ?? FUR_PALETTES.orange;
  }
  const fur = /^#[0-9a-fA-F]{6}$/.test(settings.customFurHex) ? settings.customFurHex : '#ee8e35';
  const stripe = /^#[0-9a-fA-F]{6}$/.test(settings.customStripeHex) ? settings.customStripeHex : '#c55f14';
  const r = parseInt(fur.slice(1, 3), 16);
  const g = parseInt(fur.slice(3, 5), 16);
  const b = parseInt(fur.slice(5, 7), 16);
  const shade = `#${Math.max(0, Math.round(r * 0.9)).toString(16).padStart(2, '0')}${Math.max(0, Math.round(g * 0.9)).toString(16).padStart(2, '0')}${Math.max(0, Math.round(b * 0.9)).toString(16).padStart(2, '0')}`;
  const isDark = (r * 0.299 + g * 0.587 + b * 0.114) < 90;
  return {
    label: 'Custom',
    fur,
    shade,
    stripe,
    cream: '#fcf5ea',
    innerEar: '#e39a8e',
    blush: '#f2958f',
    mouth: isDark ? '#70657f' : '#3d1e0c',
    eyeRing: isDark ? '#f2c14e' : '#ffffff',
    pupil: '#18100c',
    nose: '#f0828a',
    outline: '#fbf5e9',
    showStripes: 0.95,
    swatch: fur,
  };
}

export interface WinCursorSnapshot {
  x: number;
  y: number;
  events: number;
}

export const EVT_LEFT_DOWN = 1 << 0;
export const EVT_RIGHT_DOWN = 1 << 1;
export const EVT_MIDDLE_DOWN = 1 << 2;
export const EVT_LEFT_UP = 1 << 3;
export const EVT_WHEEL_DOWN = 1 << 4;
export const EVT_WHEEL_UP = 1 << 5;
export const EVT_DBLCLICK = 1 << 6;
export const EVT_VOLUME = 1 << 7;
export const EVT_TYPE_TAP = 1 << 8;
export const EVT_CANCEL = 1 << 9;
