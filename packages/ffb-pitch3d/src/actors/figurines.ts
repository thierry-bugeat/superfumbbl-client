import type { GameJson, PlayerJson, TeamJson } from '@fumbbl40k/ffb-protocol';
import {
  AdditiveBlending,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three';
import { edgeX, edgeZ, PITCH_COLUMNS, PITCH_ROWS, squareToWorld, TILE_SIZE } from '../coords';
import { noteActingSide } from './actingSide';
import { plateRect, type PlateRect } from './atlases';
import { actingBlitzId, BlitzAura } from './blitzAura';
import { illustratedStarName, isRosterStar, starPlateRect } from './starPlates';
import { hasStarWalk, loadWalkStrip, walkSheetUrl, type WalkFace } from './walkPlates';

const DISTRACTED_URL = new URL('../../assets/textures/distracted.png', import.meta.url).href;
/** 315×509 : le phylactère est plus haut que large, la queue vers le bas. */
const DISTRACTED_ASPECT = 315 / 509;
const DISTRACTED_H = 0.64;

const HOME_COLOR = 0x1a58ff;
const AWAY_COLOR = 0xd74646;
const PAWN_HEIGHT = 0.08;
const BASE_STATE_STANDING = 0x01;
const BASE_STATE_PRONE = 0x03;
const BASE_STATE_STUNNED = 0x04;
const BASE_STATE_KNOCKED_OUT = 0x05;
const BASE_STATE_BADLY_HURT = 0x06;
const BASE_STATE_SERIOUS_INJURY = 0x07;
const BASE_STATE_RIP = 0x08;
const BASE_STATE_IN_AIR = 0x15;
const FLAG_ACTIVE = 0x100;
const FLAG_CONFUSED = 0x200;
const FLAG_HYPNOTIZED = 0x800;
/** Socle semi-transparent une fois la figurine jouée (comme SpikeBowl). */
const ACTED_PAWN_OPACITY = 0.5;
/** Même rythme que le halo du tour actif (turn-halo, 1,6 s). */
const SELECTED_PULSE_MS = 1600;
const SELECTED_GLOW_MIN = 0.25;
const SELECTED_GLOW_MAX = 1.2;
const SELECTED_HALO_OPACITY_MIN = 0.45;
const SELECTED_HALO_OPACITY_MAX = 1;
/** Réserves au plus près de la touche, puis KO, puis blessés. */
const DUGOUT_FILE_OFFSET = { reserve: 0, ko: 1, casualty: 2 } as const;

interface Actor {
  id: string;
  root: Group;
  plate: Group;
  lie: Group;
  labelMesh: Mesh;
  plateWidth: number;
  plateHeight: number;
  pawnTop: number;
  pawnRadius: number;
  lockFacing: boolean;
  lying: boolean;
  label: Texture;
  maps: Texture[];
  skillGroup: Group;
  injury: Mesh | null;
  badgeKey: string;
  badgeToken: number;
  /** Socle coloré : opacité 0.5 une fois la figurine jouée ce tour. */
  pawn: Mesh;
  /** Cylindre sous le socle : gris si encore à jouer, jaune vif si le coach l'a sélectionnée. */
  readyMarker: Mesh;
  /** Halo au sol, visible seulement quand le coach a sélectionné la figurine. */
  halo: Mesh;
  /** Phylactère !? : confus ou hypnotisé, encore debout. */
  distracted: Mesh;
  targetX: number;
  targetZ: number;
  targetScale: number;
  groundY: number;
  landingProne: boolean;
  landingStunned: boolean;
  /** Lancer ou botté : origine du vol. Null une fois retombé. */
  flight: { startX: number; startZ: number; height: number } | null;
  /** Cases déjà connues. Les segments partagent une horloge, sans arrêt entre deux cases. */
  route: Route | null;
  /** Dernier instant de marche, pour garder le pas le temps que la case suivante arrive. */
  walkMovedAt: number;
  walk: WalkCycle | null;
}

const MOVE_SPEED = 6;
/**
 * Une case de marche. Le spectateur montre chaque commande à ce même rythme :
 * la figurine pose le pied sur la case au moment où la suivante est connue,
 * et le segment d'après prend le relais sans repasser par l'arrêt.
 */
export const MOVE_SQUARE_MS = 220;
/**
 * La commande suivante peut tomber après le pied posé : on l'enchaîne encore,
 * sans sauter dans le segment (l'horloge repart de maintenant).
 */
const CHAIN_LATE_MS = 160;
const SAME_POINT = 0.05;
const KING_STEP = TILE_SIZE + 0.05;
/** Le cycle de pas ne revient pas à la pose immobile entre deux cases. */
const WALK_HOLD_MS = 160;
/** Cinq images par seconde : à 10, le cycle défile avant qu'on voie le pas. */
const WALK_FRAME_MS = 200;

interface RoutePoint {
  x: number;
  z: number;
}

interface Route {
  points: RoutePoint[];
  start: number;
  segmentMs: number;
  /** Marche d'une case à l'autre. Une glissade longue (saut dans le temps, poussée) n'enchaîne pas. */
  chain: boolean;
}

/** Même lob que le renvoi du public dans FoulBall : 4·h·t·(1−t), h selon la distance. */
const FLIGHT_ARC_BASE = 1.6;
const FLIGHT_ARC_PER_TILE = 0.48;
const FLIGHT_ARC_MAX = 7.5;

/** Hauteur du lob, partagée par le coéquipier lancé et la passe. */
export function throwArcHeight(distance: number): number {
  return Math.min(FLIGHT_ARC_MAX, FLIGHT_ARC_BASE + distance * FLIGHT_ARC_PER_TILE);
}

function kingDistance(ax: number, az: number, bx: number, bz: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(az - bz));
}

function samePoint(ax: number, az: number, bx: number, bz: number): boolean {
  return Math.hypot(ax - bx, az - bz) <= SAME_POINT;
}

function hasPoint(points: readonly RoutePoint[], x: number, z: number): boolean {
  return points.some((point) => samePoint(point.x, point.z, x, z));
}

/**
 * Ajoute la case voisine au trajet en cours. La vitesse reste celle du premier pas.
 * Une case déjà prévue ne change rien : la commande qui l'affiche ne relance pas la marche.
 * Un saut plus long, ou une marche déjà finie depuis trop longtemps, ne s'enchaîne pas.
 */
function extendChain(actor: Actor, x: number, z: number, now: number): boolean {
  const route = actor.route;
  if (!route?.chain || actor.flight) return false;
  if (hasPoint(route.points, x, z)) return false;
  const last = route.points[route.points.length - 1];
  if (!last || kingDistance(last.x, last.z, x, z) > KING_STEP) return false;
  const segments = route.points.length - 1;
  const idle = now - route.start - segments * route.segmentMs;
  if (idle > CHAIN_LATE_MS) return false;
  if (segments === 0 || idle > 0) {
    route.points = [last, { x, z }];
    route.start = now;
    route.segmentMs = MOVE_SQUARE_MS;
    return true;
  }
  route.points.push({ x, z });
  return true;
}

/**
 * Une case voisine s'ajoute au trajet en cours. La vitesse reste celle du premier pas :
 * on ne revient pas au centre pour redémarrer. Un saut plus long repart de la position visible.
 */
function steerRoute(actor: Actor, x: number, z: number, now: number): void {
  const route = actor.route;
  const last = route?.points[route.points.length - 1];
  if (last && samePoint(last.x, last.z, x, z)) return;
  if (route?.chain && hasPoint(route.points, x, z)) return;
  if (extendChain(actor, x, z, now)) return;

  const fromX = actor.root.position.x;
  const fromZ = actor.root.position.z;
  if (samePoint(fromX, fromZ, x, z)) {
    actor.route = null;
    actor.root.position.x = x;
    actor.root.position.z = z;
    return;
  }
  const distance = Math.hypot(x - fromX, z - fromZ);
  const chain = kingDistance(fromX, fromZ, x, z) <= KING_STEP;
  actor.route = {
    points: [{ x: fromX, z: fromZ }, { x, z }],
    start: now,
    segmentMs: Math.max(1, chain ? MOVE_SQUARE_MS : (distance / MOVE_SPEED) * 1000),
    chain,
  };
}

/**
 * Position sur le trajet. Les cases déjà franchies sortent du trajet,
 * donc une case ancienne n'est plus confondue avec la suivante.
 * `false` une fois la dernière case atteinte.
 */
function followRoute(actor: Actor, now: number): boolean {
  const route = actor.route;
  if (!route || route.points.length < 2) return false;
  let elapsed = now - route.start;
  while (route.points.length > 2 && elapsed >= route.segmentMs) {
    route.points.shift();
    route.start += route.segmentMs;
    elapsed -= route.segmentMs;
  }
  const from = route.points[0];
  const to = route.points[1];
  if (!from || !to) return false;
  if (elapsed >= route.segmentMs) {
    actor.root.position.x = to.x;
    actor.root.position.z = to.z;
    route.points = [to];
    route.start += route.segmentMs;
    return false;
  }
  const t = Math.min(1, Math.max(0, elapsed / route.segmentMs));
  actor.root.position.x = from.x + (to.x - from.x) * t;
  actor.root.position.z = from.z + (to.z - from.z) * t;
  return true;
}

/** Le modèle rattrape le vol. Tant qu'il est encore au départ, la cible du lancer reste. */
function adoptPlace(actor: Actor, place: Placement): void {
  if (!actor.flight) {
    actor.targetX = place.x;
    actor.targetZ = place.z;
    actor.root.position.y = place.y;
    pose(actor, place.prone, place.stunned);
    steerRoute(actor, place.x, place.z, performance.now());
    return;
  }
  actor.route = null;
  const atStart = Math.hypot(place.x - actor.flight.startX, place.z - actor.flight.startZ) < 0.2;
  if (!place.inAir && atStart) {
    actor.flight = null;
    actor.targetX = place.x;
    actor.targetZ = place.z;
    actor.root.position.y = place.y;
    pose(actor, place.prone, place.stunned);
    steerRoute(actor, place.x, place.z, performance.now());
    return;
  }
  if (!atStart) {
    actor.targetX = place.x;
    actor.targetZ = place.z;
    actor.flight.height = throwArcHeight(Math.hypot(place.x - actor.flight.startX, place.z - actor.flight.startZ));
  }
  pose(actor, false, false);
}

/** Socle, plaque face/dos et numéro, comme les figurines SpikeBowl. */
export class Figurines {
  private readonly group = new Group();
  private readonly actors = new Map<string, Actor>();
  private readonly pawnGeometry = new CylinderGeometry(1, 1, PAWN_HEIGHT, 20);
  private readonly plateGeometry = new PlaneGeometry(1, 1);
  private readonly markerGeometry = new CylinderGeometry(0.46, 0.46, PAWN_HEIGHT / 2, 20);
  private readonly markerMaterial = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
  private readonly selectedMarkerMaterial = new MeshStandardMaterial({
    color: 0xffee00,
    emissive: 0xffdd00,
    emissiveIntensity: SELECTED_GLOW_MIN,
    roughness: 0.28,
  });
  private readonly haloGeometry = new CircleGeometry(1.05, 40);
  private readonly haloTexture = selectedHaloTexture();
  private readonly haloMaterial = new MeshBasicMaterial({
    map: this.haloTexture,
    color: 0xffee66,
    transparent: true,
    opacity: SELECTED_HALO_OPACITY_MIN,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  /** Équipe dont c'est le tour. Figé pendant les modes qui ne sont pas un tour d'équipe. */
  private actingSide: boolean | null = null;
  private actingGameId: number | null = null;
  private readonly iconGeometry = new PlaneGeometry(1, 1);
  private readonly injuryGeometry = new PlaneGeometry(0.42, 0.42);
  private readonly distractedGeometry = new PlaneGeometry(DISTRACTED_H * DISTRACTED_ASPECT, DISTRACTED_H);
  private readonly distractedMaterial: MeshBasicMaterial;
  private readonly distractedTexture: Texture;
  private readonly injuryMaterial: MeshBasicMaterial;
  private readonly injuryTexture: CanvasTexture;
  private readonly iconTextures = new Map<string, Texture>();
  private readonly iconLoader = new TextureLoader();
  private readonly badges = new Map<string, readonly string[]>();
  private readonly blitz: BlitzAura;
  /** Joueur dont l'action en cours contient « blitz ». Vide : pas d'éclair. */
  private blitzId = '';
  private lastTick = 0;
  /** Sortie vers le banc retenue jusqu'à la fin des dés de blessure. */
  private readonly pitchExits = new Map<string, PitchExit>();

  constructor(scene: Scene) {
    this.distractedTexture = this.iconLoader.load(DISTRACTED_URL);
    this.distractedTexture.colorSpace = SRGBColorSpace;
    this.distractedMaterial = new MeshBasicMaterial({
      map: this.distractedTexture,
      transparent: true,
      alphaTest: 0.5,
      side: DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.injuryTexture = injuryIconTexture();
    this.injuryMaterial = new MeshBasicMaterial({
      map: this.injuryTexture,
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    scene.add(this.group);
    this.blitz = new BlitzAura(scene);
  }

  sync(game: GameJson, surfaceY: number, cut = false): void {
    const noted = noteActingSide(game, this.actingSide, this.actingGameId);
    this.actingSide = noted.side;
    this.actingGameId = noted.gameId;
    this.blitzId = actingBlitzId(game);
    const placed = placements(game, surfaceY, this.actingSide);
    const seen = new Set<string>();
    for (const place of placed) {
      seen.add(place.id);
      const existing = this.actors.get(place.id);
      if (!existing || existing.root.userData.signature !== place.signature) {
        const from = existing?.root.position;
        const flight = existing?.flight ? { ...existing.flight } : null;
        const aim = existing ? { x: existing.targetX, z: existing.targetZ } : null;
        const route = existing?.route
          ? { ...existing.route, points: existing.route.points.map((point) => ({ ...point })) }
          : null;
        const walkMovedAt = existing?.walkMovedAt ?? 0;
        existing?.root.removeFromParent();
        if (existing) disposeActor(existing);
        const actor = this.build(place);
        if (from) actor.root.position.set(from.x, from.y, from.z);
        if (flight && aim) {
          actor.flight = flight;
          actor.targetX = aim.x;
          actor.targetZ = aim.z;
        }
        actor.walkMovedAt = walkMovedAt;
        if (route && !cut) actor.route = route;
        this.actors.set(place.id, actor);
        this.group.add(actor.root);
      } else {
        existing.targetScale = place.scale;
        existing.groundY = place.y;
        existing.landingProne = place.prone;
        existing.landingStunned = place.stunned;
      }
      const actor = this.actors.get(place.id);
      if (!actor) continue;
      if (cut) actor.route = null;
      const waiting = this.parkExit(actor, place);
      if (!waiting) adoptPlace(actor, place);
      paintPawnOpacity(actor.pawn, place.acted);
      paintReadyMarker(actor.readyMarker, actor.halo, place.active, place.selected, this.markerMaterial, this.selectedMarkerMaterial);
      actor.distracted.visible = place.distracted;
      this.ensureInjury(actor, waiting && this.pitchExits.has(place.id) ? false : place.injury);
      this.applyBadges(actor);
    }
    for (const [id, actor] of this.actors) {
      if (seen.has(id)) continue;
      actor.root.removeFromParent();
      disposeActor(actor);
      this.actors.delete(id);
      this.pitchExits.delete(id);
    }
  }

  /**
   * La case suivante est déjà dans le flux : on l'ajoute avant que le pied se pose,
   * pour traverser le centre sans temps d'arrêt. Sans effet si ce n'est pas la suite.
   */
  extendWalk(id: string, x: number, z: number): void {
    const actor = this.actors.get(id);
    if (!actor) return;
    extendChain(actor, x, z, performance.now());
  }

  /**
   * Parabole depuis la position visible jusqu'à la case du lancer.
   * Un second ordre pendant le vol allonge la courbe sans changer l'origine.
   */
  flyTo(id: string, x: number, z: number): void {
    const actor = this.actors.get(id);
    if (!actor) return;
    actor.route = null;
    actor.walkMovedAt = 0;
    actor.targetX = x;
    actor.targetZ = z;
    const originX = actor.flight?.startX ?? actor.root.position.x;
    const originZ = actor.flight?.startZ ?? actor.root.position.z;
    const distance = Math.hypot(x - originX, z - originZ);
    if (!actor.flight) {
      if (distance < 0.2) return;
      actor.flight = { startX: actor.root.position.x, startZ: actor.root.position.z, height: throwArcHeight(distance) };
      pose(actor, false, false);
      return;
    }
    actor.flight.height = throwArcHeight(distance);
    pose(actor, false, false);
  }

  /**
   * Retient la sortie vers le banc. `stay` impose la case du jet (un saut) ;
   * sinon la figurine reste où elle est déjà visible.
   */
  holdPitchExit(id: string, key: string, until: number, stay?: { x: number; z: number }): void {
    if (!id) return;
    const existing = this.pitchExits.get(id);
    if (existing?.key === key) return;
    const actor = this.actors.get(id);
    this.pitchExits.set(id, {
      key,
      until,
      toX: Number.NaN,
      toZ: Number.NaN,
      stayX: stay?.x ?? actor?.root.position.x ?? Number.NaN,
      stayZ: stay?.z ?? actor?.root.position.z ?? Number.NaN,
    });
  }

  clearPitchExits(): void {
    this.pitchExits.clear();
  }

  /** Suit la marche. Une case dure le pas de lecture, la suivante enchaîne sans arrêt. */
  tick(now: number): void {
    this.releaseExits(now);
    const wave = 0.5 - 0.5 * Math.cos((now / SELECTED_PULSE_MS) * Math.PI * 2);
    this.selectedMarkerMaterial.emissiveIntensity = SELECTED_GLOW_MIN + (SELECTED_GLOW_MAX - SELECTED_GLOW_MIN) * wave;
    this.haloMaterial.opacity = SELECTED_HALO_OPACITY_MIN + (SELECTED_HALO_OPACITY_MAX - SELECTED_HALO_OPACITY_MIN) * wave;
    const dt = this.lastTick ? Math.min(0.05, (now - this.lastTick) / 1000) : 0;
    this.lastTick = now;
    const step = MOVE_SPEED * dt;
    for (const actor of this.actors.values()) {
      let moving = false;
      if (actor.flight) {
        const dx = actor.targetX - actor.root.position.x;
        const dz = actor.targetZ - actor.root.position.z;
        const distance = Math.hypot(dx, dz);
        moving = distance > step && distance >= 0.0001;
        if (!moving) {
          actor.root.position.x = actor.targetX;
          actor.root.position.z = actor.targetZ;
          actor.root.position.y = actor.groundY;
          actor.flight = null;
          pose(actor, actor.landingProne, actor.landingStunned);
        } else {
          actor.root.position.x += (dx / distance) * step;
          actor.root.position.z += (dz / distance) * step;
          const flight = actor.flight;
          const total = Math.hypot(actor.targetX - flight.startX, actor.targetZ - flight.startZ);
          const traveled = Math.hypot(actor.root.position.x - flight.startX, actor.root.position.z - flight.startZ);
          const t = total <= 0.0001 ? 1 : Math.min(1, traveled / total);
          actor.root.position.y = actor.groundY + 4 * flight.height * t * (1 - t);
        }
      } else {
        moving = followRoute(actor, now);
      }
      if (moving) actor.walkMovedAt = now;
      const walking = actor.walkMovedAt > 0 && now - actor.walkMovedAt < WALK_HOLD_MS;
      stepWalk(actor, (moving || walking) && !actor.flight, now);
      if (actor.halo.visible) {
        const spread = 1 + wave * 0.14;
        actor.halo.scale.set(spread, spread, 1);
      }
      const scale = actor.root.scale.x + (actor.targetScale - actor.root.scale.x) * Math.min(1, dt * 8);
      actor.root.scale.setScalar(scale);
    }
    this.syncBlitz(now, dt);
  }

  /** Racines des figurines, pour le survol à la souris. */
  roots(): Object3D[] {
    return [...this.actors.values()].map((actor) => actor.root);
  }

  /** Position déjà interpolée et orientation de la plaque, pour coller le ballon au porteur. */
  where(id: string): { x: number; y: number; z: number; yaw: number; flying: boolean } | null {
    const actor = this.actors.get(id);
    if (!actor) return null;
    return {
      x: actor.root.position.x,
      y: actor.root.position.y,
      z: actor.root.position.z,
      yaw: actor.plate.rotation.y,
      flying: actor.flight !== null,
    };
  }

  /** Vol en cours : départ, position actuelle et case visée. */
  flightOf(id: string): { startX: number; startZ: number; x: number; z: number; targetX: number; targetZ: number } | null {
    const actor = this.actors.get(id);
    if (!actor?.flight) return null;
    return {
      startX: actor.flight.startX,
      startZ: actor.flight.startZ,
      x: actor.root.position.x,
      z: actor.root.position.z,
      targetX: actor.targetX,
      targetZ: actor.targetZ,
    };
  }

  face(camera: PerspectiveCamera): void {
    for (const actor of this.actors.values()) {
      const dx = camera.position.x - actor.root.position.x;
      const dz = camera.position.z - actor.root.position.z;
      const look = Math.atan2(dx, dz);
      if (!actor.lockFacing) actor.plate.rotation.y = look;
      if (actor.injury) actor.injury.rotation.y = look;
      if (actor.distracted.visible) {
        actor.distracted.rotation.y = look;
        const head = actor.pawnTop + actor.plateHeight;
        const badgeLift = actor.skillGroup.children.length > 0 ? 0.36 : 0;
        actor.distracted.position.y = head + badgeLift + DISTRACTED_H / 2 + 0.06;
      }
      const yaw = actor.plate.rotation.y;
      // Bas du carré aligné sur le haut du socle, face caméra.
      const labelSize = actor.labelMesh.scale.y;
      actor.labelMesh.position.set(
        Math.sin(yaw) * (actor.pawnRadius + 0.02),
        actor.pawnTop + labelSize / 2,
        Math.cos(yaw) * (actor.pawnRadius + 0.02),
      );
      actor.labelMesh.rotation.y = yaw;
      const skills = actor.skillGroup;
      skills.rotation.y = yaw;
      skills.position.y = actor.pawnTop + actor.plateHeight + 0.05;
    }
    this.blitz.orient(camera);
  }

  /** Icônes au-dessus de la tête. `urls` vide retire la rangée. */
  setSkillBadges(badges: ReadonlyMap<string, readonly string[]>): void {
    this.badges.clear();
    for (const [id, urls] of badges) this.badges.set(id, urls);
    for (const actor of this.actors.values()) this.applyBadges(actor);
  }

  /**
   * Le joueur quitte le terrain. Tant que les dés de blessure ne sont pas finis,
   * il reste à terre sur sa case. `true` : la place est déjà appliquée.
   */
  private parkExit(actor: Actor, place: Placement): boolean {
    const exit = this.pitchExits.get(place.id);
    if (!exit || place.onPitch) return false;
    if (Number.isNaN(exit.stayX)) {
      exit.stayX = actor.root.position.x;
      exit.stayZ = actor.root.position.z;
    }
    exit.toX = place.x;
    exit.toZ = place.z;
    actor.flight = null;
    actor.route = null;
    const now = performance.now();
    if (now >= exit.until) {
      this.pitchExits.delete(place.id);
      this.beginExit(actor, exit, now);
      return true;
    }
    actor.root.position.set(exit.stayX, place.y, exit.stayZ);
    actor.targetX = exit.stayX;
    actor.targetZ = exit.stayZ;
    pose(actor, true, false);
    return true;
  }

  private releaseExits(now: number): void {
    for (const [id, exit] of this.pitchExits) {
      if (now < exit.until) continue;
      this.pitchExits.delete(id);
      if (Number.isNaN(exit.toX)) continue;
      const actor = this.actors.get(id);
      if (!actor) continue;
      this.beginExit(actor, exit, now);
    }
  }

  private beginExit(actor: Actor, exit: PitchExit, now: number): void {
    actor.flight = null;
    actor.route = null;
    if (!Number.isNaN(exit.stayX)) {
      actor.root.position.x = exit.stayX;
      actor.root.position.z = exit.stayZ;
    }
    pose(actor, false, true);
    steerRoute(actor, exit.toX, exit.toZ, now);
  }

  private applyBadges(actor: Actor): void {
    const urls = (this.badges.get(actor.id) ?? []).slice(0, 8);
    const key = urls.join('|');
    if (actor.badgeKey === key) return;
    actor.badgeKey = key;
    const token = actor.badgeToken + 1;
    actor.badgeToken = token;
    clearSkillMeshes(actor.skillGroup);
    if (urls.length === 0) return;
    void this.mountBadges(actor, urls, token);
  }

  private async mountBadges(actor: Actor, urls: readonly string[], token: number): Promise<void> {
    const textures = await Promise.all(urls.map((url) => this.iconTexture(url)));
    if (actor.badgeToken !== token) return;
    clearSkillMeshes(actor.skillGroup);
    const icons = textures.filter((texture): texture is Texture => texture !== null);
    if (icons.length === 0) return;
    const size = 0.26;
    const gap = 0.02;
    const perRow = 4;
    icons.forEach((texture, index) => {
      const row = Math.floor(index / perRow);
      const col = index % perRow;
      const rowLength = Math.min(perRow, icons.length - row * perRow);
      const rowWidth = rowLength * size + (rowLength - 1) * gap;
      const mesh = new Mesh(this.iconGeometry, new MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }));
      mesh.scale.set(size, size, 1);
      mesh.position.set(-rowWidth / 2 + size / 2 + col * (size + gap), row * (size + gap) + size / 2, 0);
      mesh.raycast = () => {};
      mesh.renderOrder = 3;
      actor.skillGroup.add(mesh);
    });
  }

  private async iconTexture(url: string): Promise<Texture | null> {
    const cached = this.iconTextures.get(url);
    if (cached) return cached;
    try {
      const texture = await this.iconLoader.loadAsync(url);
      texture.colorSpace = SRGBColorSpace;
      this.iconTextures.set(url, texture);
      return texture;
    } catch {
      return null;
    }
  }

  /** Éclair au-dessus du blitzeur. Il suit la position déjà interpolée. */
  private syncBlitz(now: number, dt: number): void {
    const actor = this.blitzId ? this.actors.get(this.blitzId) : undefined;
    if (actor && this.blitzId) {
      this.blitz.follow(this.blitzId, now);
      this.blitz.place(actor.root.position.x, auraCenterY(actor), actor.root.position.z);
    } else {
      this.blitz.hide();
    }
    this.blitz.tick(now, dt);
  }

  dispose(): void {
    this.pitchExits.clear();
    this.blitz.dispose();
    for (const actor of this.actors.values()) disposeActor(actor);
    this.actors.clear();
    this.pawnGeometry.dispose();
    this.plateGeometry.dispose();
    this.markerGeometry.dispose();
    this.markerMaterial.dispose();
    this.selectedMarkerMaterial.dispose();
    this.haloGeometry.dispose();
    this.haloMaterial.dispose();
    this.haloTexture.dispose();
    this.iconGeometry.dispose();
    this.injuryGeometry.dispose();
    this.distractedGeometry.dispose();
    this.distractedMaterial.dispose();
    this.distractedTexture.dispose();
    this.injuryMaterial.dispose();
    this.injuryTexture.dispose();
    for (const texture of this.iconTextures.values()) texture.dispose();
    this.iconTextures.clear();
    this.group.removeFromParent();
  }

  private build(place: Placement): Actor {
    const root = new Group();
    root.position.set(place.x, place.y, place.z);
    root.scale.setScalar(place.scale);
    root.userData.signature = place.signature;
    root.userData.playerId = place.id;
    const radius = pawnRadius(place.strength);
    const pawn = new Mesh(
      this.pawnGeometry,
      new MeshStandardMaterial({
        color: place.color,
        roughness: 0.45,
        metalness: 0.08,
        transparent: place.acted,
        opacity: place.acted ? ACTED_PAWN_OPACITY : 1,
      }),
    );
    pawn.scale.set(radius, 1, radius);
    pawn.position.y = 0.12;
    pawn.castShadow = true;
    root.add(pawn);
    const marker = new Mesh(this.markerGeometry, place.selected ? this.selectedMarkerMaterial : this.markerMaterial);
    marker.userData.sharedMaterial = true;
    marker.position.y = 0.06;
    marker.visible = place.active || place.selected;
    marker.raycast = () => {};
    root.add(marker);
    const halo = new Mesh(this.haloGeometry, this.haloMaterial);
    halo.userData.sharedMaterial = true;
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.03;
    halo.visible = place.selected;
    halo.renderOrder = 2;
    halo.raycast = () => {};
    root.add(halo);
    const bubble = new Mesh(this.distractedGeometry, this.distractedMaterial);
    bubble.userData.sharedMaterial = true;
    bubble.visible = place.distracted;
    bubble.raycast = () => {};
    bubble.renderOrder = 4;
    root.add(bubble);
    const plate = new Group();
    const lie = new Group();
    const front = place.starArt
      ? starPlateRect(place.starArt, 'front')
      : place.star
        ? null
        : plateRect(place.race, place.positionName, 'front');
    const back = place.starArt
      ? starPlateRect(place.starArt, 'back')
      : place.star
        ? null
        : plateRect(place.race, place.positionName, 'back');
    const width = front?.width ?? 0.7;
    const height = front?.height ?? 1.2;
    const maps: Texture[] = [];
    const frontMesh = this.faceMesh(front, place.color, width, height, 'front', maps);
    const backMesh = this.faceMesh(back, place.color, width, height, 'back', maps);
    lie.add(frontMesh, backMesh);
    const label = numberLabel(place.number);
    const labelSize = Math.min(0.36, Math.max(0.18, radius * 0.85));
    const labelMesh = new Mesh(this.plateGeometry, new MeshBasicMaterial({ map: label, transparent: true, depthWrite: false, toneMapped: false }));
    labelMesh.scale.set(labelSize, labelSize, 1);
    labelMesh.position.y = pawn.position.y + PAWN_HEIGHT / 2 + labelSize / 2;
    labelMesh.raycast = () => {};
    root.add(labelMesh);
    const skillGroup = new Group();
    skillGroup.position.y = pawn.position.y + PAWN_HEIGHT / 2 + height + 0.05;
    root.add(skillGroup);
    plate.add(lie);
    root.add(plate);
    const pawnTop = pawn.position.y + PAWN_HEIGHT / 2;
    const actor: Actor = {
      id: place.id,
      root,
      plate,
      lie,
      labelMesh,
      plateWidth: width,
      plateHeight: height,
      pawnTop,
      pawnRadius: radius,
      lockFacing: false,
      lying: false,
      label,
      maps,
      skillGroup,
      injury: null,
      badgeKey: '',
      badgeToken: 0,
      pawn,
      readyMarker: marker,
      halo,
      distracted: bubble,
      targetX: place.x,
      targetZ: place.z,
      targetScale: place.scale,
      groundY: place.y,
      landingProne: place.prone,
      landingStunned: place.stunned,
      flight: null,
      route: null,
      walkMovedAt: 0,
      walk: null,
    };
    pose(actor, place.prone, place.stunned);
    this.ensureInjury(actor, place.injury);
    if (!front) this.dressFromWalk(actor, frontMesh, backMesh, place);
    return actor;
  }

  /** Croix rouge au-dessus d'un blessé, comme sur le banc de SpikeBowl. */
  private ensureInjury(actor: Actor, show: boolean): void {
    if (show === (actor.injury !== null)) return;
    actor.injury?.removeFromParent();
    actor.injury = null;
    if (!show) return;
    const mesh = new Mesh(this.injuryGeometry, this.injuryMaterial);
    mesh.userData.sharedMaterial = true;
    mesh.position.y = 1.08;
    mesh.raycast = () => {};
    actor.root.add(mesh);
    actor.injury = mesh;
  }

  /** Sans atlas illustré : sud et nord de la feuille de marche, sinon la plaque de couleur reste. */
  private dressFromWalk(actor: Actor, frontMesh: Mesh, backMesh: Mesh, place: Placement): void {
    const url = walkSheetUrl(place.race, place.positionName, place.home, place.star);
    if (!url) return;
    const token = {};
    actor.root.userData.walkToken = token;
    void loadWalkStrip(url).then((strip) => {
      if (!strip || actor.root.userData.walkToken !== token || !actor.root.parent) return;
      const idle = strip.frames[0];
      if (!idle) return;
      const height = Math.max(idle.height, strip.back.height);
      const frames = strip.frames.map((face) => walkTexture(face.canvas));
      for (const texture of frames) actor.maps.push(texture);
      paintWalkFace(frontMesh, idle, height, frames[0] ?? null);
      paintWalkFace(backMesh, strip.back, height, walkTexture(strip.back.canvas));
      const backMap = (backMesh.material as MeshBasicMaterial).map;
      if (backMap) actor.maps.push(backMap);
      actor.plateWidth = idle.width * (height / idle.height);
      actor.plateHeight = height;
      actor.walk = { frames, column: 0, started: null };
      pose(actor, actor.flight ? false : place.prone, actor.flight ? false : place.stunned);
    });
  }

  private faceMesh(rect: PlateRect | null, color: number, width: number, height: number, side: 'front' | 'back', maps: Texture[]): Mesh {
    const material = rect
      ? new MeshBasicMaterial({ map: clonedMap(rect, maps), transparent: true, alphaTest: 0.2, side: FrontSide })
      : new MeshBasicMaterial({ color, side: DoubleSide });
    const mesh = new Mesh(this.plateGeometry, material);
    mesh.scale.set(width, height, 1);
    mesh.position.z = side === 'back' ? -0.001 : 0.001;
    if (side === 'back') mesh.rotation.y = Math.PI;
    mesh.castShadow = true;
    return mesh;
  }
}

interface PitchExit {
  key: string;
  until: number;
  toX: number;
  toZ: number;
  stayX: number;
  stayZ: number;
}

interface Placement {
  id: string;
  onPitch: boolean;
  number: number;
  strength: number;
  race: string;
  positionName: string;
  /** Star : pas la planche de l'équipe qui l'engage. */
  star: boolean;
  /** Fichier illustré trouvé, poste ou nom du joueur. Vide : sprite de marche. */
  starArt: string;
  home: boolean;
  color: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  prone: boolean;
  stunned: boolean;
  injury: boolean;
  inAir: boolean;
  active: boolean;
  /** Le coach l'a sélectionnée : cylindre jaune vif. */
  selected: boolean;
  /** Équipe active, sur le terrain, sans bit ACTIVE : déjà joué ce tour (socle à 0.5). */
  acted: boolean;
  distracted: boolean;
  signature: string;
}

function placements(game: GameJson, surfaceY: number, actingSide: boolean | null): Placement[] {
  const out: Placement[] = [];
  placeTeam(out, game.teamHome, game, true, surfaceY, actingSide);
  placeTeam(out, game.teamAway, game, false, surfaceY, actingSide);
  return out;
}

function placeTeam(out: Placement[], team: TeamJson | undefined, game: GameJson, home: boolean, surfaceY: number, actingSide: boolean | null): void {
  if (!team) return;
  const byId = new Map<string, PlayerJson>();
  for (const player of team.playerArray ?? []) byId.set(String(player.playerId), player);
  let dugout = { reserve: 0, ko: 0, casualty: 0 };
  for (const data of game.fieldModel?.playerDataArray ?? []) {
    const player = byId.get(String(data.playerId));
    if (!player) continue;
    const coordinate = data.playerCoordinate;
    const state = Number(data.playerState) || 0;
    const base = state & 0xff;
    const onPitch = !!coordinate && coordinate[0] >= 0 && coordinate[0] <= 25 && coordinate[1] >= 0 && coordinate[1] <= 14;
    const file = benchFile(base);
    const world = onPitch
      ? squareToWorld(coordinate[0], coordinate[1])
      : dugoutSpot(home, file, dugout[file]++);
    const positionName = positionNameOf(team, player);
    const playerName = String(player.playerName ?? '');
    const starArt = illustratedStarName(positionName, playerName) ?? '';
    const star = starArt !== '' || isRosterStar(player, team) || hasStarWalk(positionName) || hasStarWalk(playerName);
    const ready = onPitch && (state & FLAG_ACTIVE) !== 0 && home === actingSide;
    // Comme boardProjection.actedPlayers / SpikeBowl : debout ou à terre, plus le bit ACTIVE,
    // équipe au tour — pas le joueur en cours d'activation, pas un étourdi.
    const actingId = game.actingPlayer?.playerId != null ? String(game.actingPlayer.playerId) : '';
    const selected = onPitch && actingSide !== null && home === actingSide && String(player.playerId) === actingId;
    const shadeable = base === BASE_STATE_STANDING || base === BASE_STATE_PRONE;
    const acted = onPitch
      && actingSide !== null
      && home === actingSide
      && shadeable
      && (state & FLAG_ACTIVE) === 0
      && String(player.playerId) !== actingId;
    const lying = onPitch ? base === BASE_STATE_PRONE || base === BASE_STATE_STUNNED : file !== 'reserve';
    const distracted = !lying && ((state & (FLAG_CONFUSED | FLAG_HYPNOTIZED)) !== 0);
    out.push({
      id: String(player.playerId),
      onPitch,
      number: Number(player.playerNr) || 0,
      strength: Number(player.strength) || 3,
      race: String(team.race ?? ''),
      positionName,
      star,
      starArt,
      home,
      color: home ? HOME_COLOR : AWAY_COLOR,
      x: world.x,
      y: surfaceY,
      z: world.z,
      scale: 1,
      prone: onPitch && base === BASE_STATE_PRONE,
      stunned: onPitch ? base === BASE_STATE_STUNNED : file !== 'reserve',
      injury: !onPitch && file === 'casualty',
      inAir: onPitch && base === BASE_STATE_IN_AIR,
      active: ready,
      selected,
      acted,
      distracted,
      signature: `${positionName}|${player.playerNr}|${home ? 1 : 0}|${starArt || (star ? 'star' : '')}`,
    });
  }
}

/** Un pas hors de la ligne de touche. Réserves, KO et blessés ont chacun leur file. */
const DUGOUT_GAP = 1;

type DugoutFile = keyof typeof DUGOUT_FILE_OFFSET;

/**
 * Même taille que sur le terrain, en file le long de la longueur.
 * Vue d'ensemble : home part du bas à gauche, away du haut à droite.
 * Les KO sont une file plus loin que les réserves, les blessés encore une de plus.
 */
function dugoutSpot(home: boolean, file: DugoutFile, index: number): { x: number; z: number } {
  const along = index % PITCH_COLUMNS;
  const rank = Math.floor(index / PITCH_COLUMNS);
  const x = home
    ? edgeX(along) + TILE_SIZE / 2
    : edgeX(PITCH_COLUMNS - along) - TILE_SIZE / 2;
  const out = DUGOUT_GAP + DUGOUT_FILE_OFFSET[file] + rank * 3;
  return { x, z: home ? edgeZ(0) - out : edgeZ(PITCH_ROWS) + out };
}

function benchFile(base: number): DugoutFile {
  if (base === BASE_STATE_KNOCKED_OUT) return 'ko';
  if (base === BASE_STATE_BADLY_HURT || base === BASE_STATE_SERIOUS_INJURY || base === BASE_STATE_RIP) return 'casualty';
  return 'reserve';
}

function injuryIconTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const context = canvas.getContext('2d');
  if (context) {
    context.clearRect(0, 0, 96, 96);
    context.fillStyle = 'rgba(255, 255, 255, 0.92)';
    context.beginPath();
    context.arc(48, 48, 40, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#d82020';
    context.fillRect(39, 22, 18, 52);
    context.fillRect(22, 39, 52, 18);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function positionNameOf(team: TeamJson, player: PlayerJson): string {
  const positions = (team.roster as { positionArray?: { positionId?: string; positionName?: string }[] } | undefined)?.positionArray;
  const found = positions?.find((entry) => String(entry.positionId) === String(player.positionId));
  return found?.positionName || String(player.positionId ?? '');
}

function pawnRadius(strength: number): number {
  if (strength <= 1) return 0.3;
  if (strength === 2) return 0.34;
  if (strength === 3) return 0.38;
  if (strength === 4) return 0.42;
  if (strength === 5) return 0.46;
  if (strength >= 6) return 0.48;
  return 0.4;
}

/** Centre de l'éclair : au-dessus de la tête, et au-dessus des badges s'il y en a. */
function auraCenterY(actor: Actor): number {
  const scale = actor.root.scale.x || 1;
  if (actor.lying) return actor.root.position.y + (actor.pawnTop + 0.22) * scale + 0.585;
  let top = actor.pawnTop + actor.plateHeight;
  if (actor.skillGroup.children.length > 0) {
    const rows = Math.ceil(actor.skillGroup.children.length / 4);
    top += 0.05 + rows * 0.28;
  }
  if (actor.distracted.visible) {
    const head = actor.pawnTop + actor.plateHeight;
    const badgeLift = actor.skillGroup.children.length > 0 ? 0.36 : 0;
    top = Math.max(top, head + badgeLift + DISTRACTED_H + 0.06);
  }
  return actor.root.position.y + top * scale + 0.645;
}

/** Gris pour une figurine encore à jouer, jaune vif et halo pour celle que le coach a sélectionnée. */
function paintReadyMarker(
  marker: Mesh,
  halo: Mesh,
  active: boolean,
  selected: boolean,
  readyMaterial: MeshStandardMaterial,
  selectedMaterial: MeshStandardMaterial,
): void {
  marker.visible = active || selected;
  halo.visible = selected;
  const next = selected ? selectedMaterial : readyMaterial;
  if (marker.material !== next) marker.material = next;
}

/** Disque additif : anneau lumineux autour du cylindre, fondu vers l'extérieur. */
function selectedHaloTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, 'rgba(255, 240, 120, 0)');
    gradient.addColorStop(0.34, 'rgba(255, 230, 70, 0.15)');
    gradient.addColorStop(0.46, 'rgba(255, 220, 40, 0.95)');
    gradient.addColorStop(0.68, 'rgba(255, 190, 0, 0.4)');
    gradient.addColorStop(1, 'rgba(255, 170, 0, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Comme SpikeBowl : socle semi-transparent une fois la figurine activée ce tour. */
function paintPawnOpacity(pawn: Mesh, acted: boolean): void {
  const material = pawn.material as MeshStandardMaterial;
  const opacity = acted ? ACTED_PAWN_OPACITY : 1;
  if (material.opacity === opacity && material.transparent === acted) return;
  material.transparent = acted;
  material.opacity = opacity;
  material.needsUpdate = true;
}

function pose(actor: Actor, prone: boolean, stunned: boolean): void {
  actor.lockFacing = stunned;
  actor.lying = prone || stunned;
  const { pawnTop, plateWidth, plateHeight } = actor;
  if (stunned) {
    actor.plate.position.y = pawnTop + 0.02;
    actor.plate.rotation.x = Math.PI / 2;
    actor.plate.rotation.y = 0;
    actor.lie.rotation.z = 0;
    return;
  }
  actor.plate.rotation.x = 0;
  if (prone) {
    actor.plate.position.y = pawnTop + plateWidth / 2;
    actor.lie.rotation.z = Math.PI / 2;
    return;
  }
  actor.plate.position.y = pawnTop + plateHeight / 2;
  actor.lie.rotation.z = 0;
}

function clearSkillMeshes(group: Group): void {
  for (const child of [...group.children]) {
    const mesh = child as Mesh;
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
    else material?.dispose();
    child.removeFromParent();
  }
}

function numberLabel(number: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, 64, 64);
    context.fillStyle = '#111111';
    context.fillRect(4, 4, 56, 56);
    context.fillStyle = '#ffffff';
    context.font = 'bold 28px sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(number || '?'), 32, 34);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

interface WalkCycle {
  frames: CanvasTexture[];
  column: number;
  started: number | null;
}

function walkTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function paintWalkFace(mesh: Mesh, face: WalkFace, height: number, map: CanvasTexture | null): void {
  const texture = map ?? walkTexture(face.canvas);
  const material = new MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.5, side: FrontSide });
  const previous = mesh.material;
  mesh.material = material;
  mesh.scale.set(face.width * (height / face.height), height, 1);
  if (!Array.isArray(previous)) previous.dispose();
}

/** Colonnes 2 à 9 pendant le glissement, colonne 1 à l'arrêt. */
function stepWalk(actor: Actor, moving: boolean, now: number): void {
  const walk = actor.walk;
  if (!walk || walk.frames.length < 2) return;
  const material = actor.lie.children[0] as Mesh | undefined;
  const basic = material?.material;
  if (!material?.isMesh || !(basic instanceof MeshBasicMaterial) || !basic.map) return;
  let column = 0;
  if (moving && !actor.lying) {
    if (walk.started == null) walk.started = now;
    column = 1 + Math.floor((now - walk.started) / WALK_FRAME_MS) % (walk.frames.length - 1);
  } else {
    walk.started = null;
  }
  if (column === walk.column) return;
  walk.column = column;
  basic.map = walk.frames[column] ?? basic.map;
}

function clonedMap(rect: PlateRect, maps: Texture[]): Texture {
  const map = rect.texture.clone();
  map.colorSpace = SRGBColorSpace;
  map.image = rect.texture.image;
  map.repeat.set(rect.repeatX, rect.repeatY);
  map.offset.set(rect.offsetX, rect.offsetY);
  map.needsUpdate = true;
  maps.push(map);
  return map;
}

function disposeActor(actor: Actor): void {
  actor.label.dispose();
  for (const map of actor.maps) map.dispose();
  actor.root.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.userData.sharedMaterial) return;
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
    else material?.dispose();
  });
}
