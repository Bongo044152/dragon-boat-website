// 使用者自己的預設值，只存在這個瀏覽器。讀回來的內容不可信任：格式不對的欄位一律用原廠值。
import type { Settings } from './Inspector';
import { offsetRange, type OverlayStyle, type Widget, type WidgetKind, trailShapes } from './overlay';

const key = 'dragon-preferences';
const logoLimit = 400; // px，存縮小版就夠用

export type Preferences = { settings: Settings; logo: string | null };

const isColor = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const number = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const boolean = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback;
const color = (value: unknown, fallback: string) => isColor(value) ? value as string : fallback;
const object = (value: unknown) => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;

function widget(value: unknown, fallback: Widget): Widget {
  const item = object(value);
  return {
    on: boolean(item.on, fallback.on),
    corner: ['tl', 'tr', 'bl', 'br'].includes(item.corner as string) ? item.corner as Widget['corner'] : fallback.corner,
    size: number(item.size, fallback.size, 0.6, 1.8),
    background: color(item.background, fallback.background),
    opacity: number(item.opacity, fallback.opacity, 0, 1),
    color: color(item.color, fallback.color),
    dx: number(item.dx, fallback.dx, ...offsetRange),
    dy: number(item.dy, fallback.dy, ...offsetRange),
    fields: Array.isArray(item.fields) ? item.fields.filter((field): field is string => typeof field === 'string') : fallback.fields,
  };
}

function settings(value: unknown, fallback: Settings): Settings {
  const saved = object(value);
  const style = object(saved.style);
  const widgets = object(style.widgets);
  const restored = Object.fromEntries((Object.keys(fallback.style.widgets) as WidgetKind[])
    .map(kind => [kind, widget(widgets[kind], fallback.style.widgets[kind])])) as OverlayStyle['widgets'];
  // 顯示中的小工具不能擠在同一角
  const shown = Object.values(restored).filter(item => item.on);
  const distinct = new Set(shown.map(item => item.corner)).size === shown.length;
  return {
    line: number(saved.line, fallback.line, 0, 100),
    lineVisible: boolean(saved.lineVisible, fallback.lineVisible),
    smoothing: boolean(saved.smoothing, fallback.smoothing),
    fill: boolean(saved.fill, fallback.fill),
    frames: Math.round(number(saved.frames, fallback.frames, 1, 250)),
    blade: Math.round(number(saved.blade, fallback.blade, 0, 99)),
    style: {
      widgets: distinct ? restored : fallback.style.widgets,
      trailMode: style.trailMode === 'frames' || style.trailMode === 'phase' ? style.trailMode : fallback.style.trailMode,
      trailFade: boolean(style.trailFade, fallback.style.trailFade),
      trailShape: trailShapes.find(shape => shape === style.trailShape) ?? fallback.style.trailShape,
      handle: color(style.handle, fallback.style.handle),
      tip: color(style.tip, fallback.style.tip),
      bothShaft: boolean(style.bothShaft, fallback.style.bothShaft),
      shaftOpacity: Math.round(number(style.shaftOpacity, fallback.style.shaftOpacity, 0, 100)),
      trail: color(style.trail, fallback.style.trail),
      above: color(style.above, fallback.style.above),
      submerged: color(style.submerged, fallback.style.submerged),
      waterline: color(style.waterline, fallback.style.waterline),
    },
  };
}

export function loadPreferences(factory: Settings): Preferences | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const saved = object(JSON.parse(raw));
    return {
      settings: settings(saved.settings, factory),
      logo: typeof saved.logo === 'string' && saved.logo.startsWith('data:image/') ? saved.logo : null,
    };
  } catch {
    // 瀏覽器不給讀或內容壞掉，就當沒存過
    return null;
  }
}

/** 回傳 false 代表瀏覽器不讓存（無痕模式或空間不足） */
export function savePreferences(preferences: Preferences) {
  try {
    localStorage.setItem(key, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

export function clearPreferences() {
  try { localStorage.removeItem(key); } catch { /* 本來就讀不到 */ }
}

export function logoToData(image: ImageBitmap) {
  const scale = Math.min(1, logoLimit / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

export async function logoFromData(url: string) {
  const blob = await (await fetch(url)).blob();
  return createImageBitmap(blob);
}
