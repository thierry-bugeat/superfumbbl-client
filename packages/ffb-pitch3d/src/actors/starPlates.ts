/**
 * Figurines des stars. Une image par joueur, dans
 * `assets/figurines/starsplayers/`, quel que soit l'équipe qui l'engage.
 *
 * Le fichier porte le nom du poste, en minuscules, sans espace ni ponctuation :
 * Griff Oberwald → `griffoberwald.png`. Le ü de Gretchen Wächter disparaît,
 * comme pour les sprites de marche : `gretchenwchter.png`.
 *
 * L'image est une seule colonne des planches d'équipe (300 × 800, soit 300 × 400
 * par vue) : le haut est la face, le bas est le dos. Le fond est transparent.
 * La marge vide dans la case donne la taille, comme sur les planches.
 */

import type { PlayerJson, TeamJson } from '@fumbbl40k/ffb-protocol';
import { ClampToEdgeWrapping, SRGBColorSpace, Texture } from 'three';
import type { PlateRect, PlateSide } from './atlases';

/** Hauteur monde d'une moitié pleine. Même valeur que `PLATE_HEIGHT` dans `atlases.ts`. */
const PLATE_HEIGHT = 1.45;

type UrlGlob = (pattern: string, options: { eager: true; query: '?url'; import: 'default' }) => Record<string, string>;

const STAR_URLS = (import.meta as unknown as { glob: UrlGlob }).glob(
  '../../assets/figurines/starsplayers/*.png',
  { eager: true, query: '?url', import: 'default' },
);

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Measured {
  image: HTMLImageElement;
  /** Cadre commun aux deux faces, en pixels de la moitié d'image. */
  frame: Box;
  halfHeight: number;
}

interface StarPlate {
  texture: Texture;
  front: PlateRect;
  back: PlateRect;
}

const urls = indexUrls(STAR_URLS);
const images = new Map<string, Promise<HTMLImageElement | null>>();
const measured = new Map<string, Promise<Measured | null>>();
const portraits = new Map<string, Promise<HTMLCanvasElement | null>>();
const plates = new Map<string, StarPlate>();

function indexUrls(found: Record<string, string>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [path, url] of Object.entries(found)) {
    const file = path.split('/').pop() ?? '';
    const key = normalize(file.replace(/\.png$/i, ''));
    if (key && url) map.set(key, url);
  }
  return map;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isStarType(value: unknown): boolean {
  return String(value ?? '').toLowerCase().replace(/[^a-z]/g, '') === 'star';
}

/** Le serveur marque la star sur le joueur, ou seulement sur son poste. */
export function isRosterStar(player: PlayerJson, team: TeamJson): boolean {
  if (isStarType(player.playerType)) return true;
  const positions = (team.roster as { positionArray?: { positionId?: string; playerType?: string }[] } | undefined)?.positionArray;
  const position = positions?.find((entry) => String(entry.positionId) === String(player.positionId));
  return isStarType(position?.playerType);
}

/** Nom dont le fichier existe : le poste, sinon le nom du joueur. */
export function illustratedStarName(positionName: string, playerName: string): string | null {
  if (urls.has(normalize(positionName))) return positionName;
  if (playerName && urls.has(normalize(playerName))) return playerName;
  return null;
}

export async function loadStarPlates(maxAnisotropy: number): Promise<void> {
  disposeStarPlates();
  await Promise.all([...urls.entries()].map(async ([key, url]) => {
    const art = await measure(key, url);
    if (!art) return;
    const texture = new Texture(art.image);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.anisotropy = maxAnisotropy;
    texture.needsUpdate = true;
    plates.set(key, {
      texture,
      front: faceRect(texture, art, 'front'),
      back: faceRect(texture, art, 'back'),
    });
  }));
}

export function disposeStarPlates(): void {
  for (const plate of plates.values()) plate.texture.dispose();
  plates.clear();
}

export function starPlateRect(name: string, side: PlateSide): PlateRect | null {
  const plate = plates.get(normalize(name));
  if (!plate) return null;
  return side === 'back' ? plate.back : plate.front;
}

/** Face rognée, pour la carte joueur. `null` : pas de fichier pour ce nom. */
export function starPortrait(name: string): Promise<HTMLCanvasElement | null> {
  const key = normalize(name);
  const url = urls.get(key);
  if (!url) return Promise.resolve(null);
  const cached = portraits.get(key);
  if (cached) return cached;
  const pending = measure(key, url).then((art) => (art ? cropFront(art) : null));
  portraits.set(key, pending);
  return pending;
}

function measure(key: string, url: string): Promise<Measured | null> {
  const cached = measured.get(key);
  if (cached) return cached;
  const pending = loadImage(url).then((image) => (image ? frameOf(image) : null));
  measured.set(key, pending);
  return pending;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  const cached = images.get(url);
  if (cached) return cached;
  const pending = new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth > 0 && image.naturalHeight > 1 ? image : null);
    image.onerror = () => resolve(null);
    image.src = url;
  });
  images.set(url, pending);
  return pending;
}

function frameOf(image: HTMLImageElement): Measured | null {
  const width = image.naturalWidth;
  const halfHeight = Math.floor(image.naturalHeight / 2);
  if (width < 1 || halfHeight < 1) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = halfHeight * 2;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const front = opaqueBox(pixels, width, 0, halfHeight);
  const back = opaqueBox(pixels, width, halfHeight, halfHeight * 2);
  const frame = unite(front, back, width, halfHeight);
  if (!frame) return null;
  return { image, frame, halfHeight };
}

function opaqueBox(pixels: Uint8ClampedArray, width: number, y0: number, y1: number): Box | null {
  let left = width;
  let top = y1;
  let right = -1;
  let bottom = -1;
  for (let y = y0; y < y1; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((pixels[(y * width + x) * 4 + 3] ?? 0) <= 16) continue;
      if (x < left) left = x;
      if (y < top) top = y;
      if (x > right) right = x;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  return { left, top: top - y0, right, bottom: bottom - y0 };
}

function unite(front: Box | null, back: Box | null, width: number, height: number): Box | null {
  if (!front && !back) return null;
  const left = Math.max(0, Math.min(front?.left ?? width, back?.left ?? width) - 1);
  const top = Math.max(0, Math.min(front?.top ?? height, back?.top ?? height) - 1);
  const right = Math.min(width - 1, Math.max(front?.right ?? 0, back?.right ?? 0) + 1);
  const bottom = Math.min(height - 1, Math.max(front?.bottom ?? 0, back?.bottom ?? 0) + 1);
  if (right < left || bottom < top) return null;
  return { left, top, right, bottom };
}

function faceRect(texture: Texture, art: Measured, side: PlateSide): PlateRect {
  const { frame, halfHeight, image } = art;
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const sw = frame.right - frame.left + 1;
  const sh = frame.bottom - frame.top + 1;
  const sy = (side === 'back' ? halfHeight : 0) + frame.top;
  return {
    texture,
    repeatX: sw / width,
    repeatY: sh / height,
    offsetX: frame.left / width,
    offsetY: 1 - (sy + sh) / height,
    width: PLATE_HEIGHT * (sw / halfHeight),
    height: PLATE_HEIGHT * (sh / halfHeight),
  };
}

function cropFront(art: Measured): HTMLCanvasElement | null {
  const { frame, image } = art;
  const sw = frame.right - frame.left + 1;
  const sh = frame.bottom - frame.top + 1;
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(image, frame.left, frame.top, sw, sh, 0, 0, sw, sh);
  return canvas;
}
