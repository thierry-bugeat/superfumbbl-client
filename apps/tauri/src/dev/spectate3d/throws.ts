import { directionDelta } from '../../game/ballOutPresentation';
import type { ReplayCommand } from '../../game/replay/replayController';

export type Square = [number, number];

export type ThrowCue =
  | { kind: 'mate'; id: string; to: Square; withBall: boolean }
  | { kind: 'pass'; from: Square; to: Square; loft: number; then: Square[] }
  | { kind: 'kick'; from: Square; to: Square; then: Square[] }
  | { kind: 'bounce'; path: Square[] }
  | { kind: 'hold'; at: Square | null }
  | { kind: 'rock'; from: Square; to: Square }
  | { kind: 'keg'; from: Square; to: Square }
  | { kind: 'bomb'; from: Square; to: Square };

/**
 * Noms d'animation du serveur FFB (`AnimationType`). Seuls ceux que la 3D sait montrer :
 * un nom absent ne lance rien. `throws.check.ts` signale un lancé connu du 2D et absent d'ici.
 * Le coup d'envoi, la pierre et le tonneau sont des lancés : l'arc part à l'annonce.
 */
export const THROW_KIND: Readonly<Record<string, 'pass' | 'mate' | 'bomb' | 'kick' | 'rock' | 'keg'>> = {
  pass: 'pass',
  hailMaryPass: 'pass',
  throwTeamMate: 'mate',
  kickTeamMate: 'mate',
  throwBomb: 'bomb',
  hailMaryBomb: 'bomb',
  kick: 'kick',
  throwARock: 'rock',
  throwKeg: 'keg',
};

/** Lancés que la 3D ne montre pas encore. Vide : la pierre et le tonneau ont leur vol. */
export const UNSHOWN_THROWS: ReadonlySet<string> = new Set();

/** Le punt monte plus haut qu'une passe. Le coup d'envoi aussi. */
const PUNT_LOFT = 1.45;
const KICK_LOFT = 1.2;
/** Le dé de distance du coup d'envoi est un D6 : six rebonds au plus. */
const KICK_HOPS = 6;

interface ThrowAnimation {
  animationType?: unknown;
  thrownPlayerId?: unknown;
  startCoordinate?: unknown;
  endCoordinate?: unknown;
  interceptorCoordinate?: unknown;
  withBall?: unknown;
}

export interface ThrowContext {
  /** Case du ballon une fois la commande appliquée. */
  ballAfter?: Square | null;
  /** Case du ballon avant cette commande. Null : il était hors terrain. */
  ballBefore?: Square | null;
  /** `actingPlayer.playerAction`, pour un punt dont le rapport n'est pas répété. */
  actingAction?: unknown;
}

/** `onPitch` : refuse une case hors terrain. Un coéquipier lancé peut finir dans le public. */
function square(value: unknown, onPitch = true): Square | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const x = value[0];
  const y = value[1];
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (onPitch && (x < 0 || x > 25 || y < 0 || y > 14)) return null;
  return [x, y];
}

function same(a: Square, b: Square): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function reportsOf(command: ReplayCommand): Record<string, unknown>[] {
  const list = command.reportList;
  if (!list || typeof list !== 'object') return [];
  const reports = (list as { reports?: unknown }).reports;
  if (!Array.isArray(reports)) return [];
  return reports.filter((report): report is Record<string, unknown> => !!report && typeof report === 'object');
}

function hasReport(reports: readonly Record<string, unknown>[], id: string): boolean {
  return reports.some((report) => String(report.reportId) === id);
}

/**
 * Le lancé annoncé par la commande. L'animation donne l'arrivée avant que le modèle
 * n'y pose le joueur ou le ballon : la parabole part à cette annonce.
 * Une dispersion ou une remise en jeu devient une suite de rebonds, pas un glissé.
 */
export function throwCue(command: ReplayCommand | null, context: ThrowContext = {}): ThrowCue | null {
  if (!command) return null;
  const reports = reportsOf(command);
  const animation = command.animation as ThrowAnimation | null | undefined;
  const animationType = String(animation?.animationType ?? '');
  const kind = THROW_KIND[animationType];
  if (kind === 'mate') {
    const to = square(animation?.endCoordinate, false);
    if (animation?.thrownPlayerId == null || !to) return null;
    return { kind, id: String(animation.thrownPlayerId), to, withBall: animation.withBall === true };
  }
  if (kind === 'bomb') {
    const from = square(animation?.startCoordinate);
    const to = square(animation?.interceptorCoordinate) ?? square(animation?.endCoordinate);
    if (!from || !to) return null;
    return { kind, from, to };
  }
  if (kind === 'rock') {
    const to = square(animation?.endCoordinate) ?? square(animation?.startCoordinate);
    if (!to) return null;
    return { kind, from: missileOrigin(animation, to), to };
  }
  if (kind === 'keg') {
    const from = square(animation?.startCoordinate, false);
    const to = square(animation?.endCoordinate) ?? square(animation?.startCoordinate);
    if (!from || !to || same(from, to)) return null;
    return { kind, from, to };
  }
  if (kind === 'kick') {
    const from = square(animation?.startCoordinate, false) ?? context.ballBefore ?? null;
    const to = square(animation?.endCoordinate) ?? context.ballAfter ?? null;
    if (!from || !to) return null;
    return { kind: 'kick', from, to, then: kickBounces(reports, to, context.ballAfter ?? null) };
  }
  if (hasReport(reports, 'kickoffScatter') && kind !== 'pass') {
    // Une seule commande. `KickoffReveal` prolonge ce masque jusqu'à l'arc.
    return { kind: 'hold', at: context.ballBefore ?? null };
  }
  const scatter = scatterPath(reports, context.ballAfter ?? null);
  if (kind === 'pass') {
    const from = square(animation?.startCoordinate, false);
    const to = square(animation?.interceptorCoordinate) ?? square(animation?.endCoordinate);
    if (!from || !to) return scatter;
    if (hasReport(reports, 'throwIn')) return bounceOrNull(throwInPath(from, to, scatter));
    const loft = isPunt(reports, context.actingAction) ? PUNT_LOFT : 1;
    return { kind: 'pass', from, to, loft, then: hopsAfter(scatter, to) };
  }
  return scatter;
}

export function kickLoft(): number {
  return KICK_LOFT;
}

/** La pierre vient de la case annoncée, ou du public le plus proche de la cible. */
function missileOrigin(animation: ThrowAnimation | null | undefined, to: Square): Square {
  const start = square(animation?.startCoordinate, false);
  if (start && !same(start, to)) return start;
  const left = to[0];
  const right = 25 - to[0];
  const top = to[1];
  const bottom = 14 - to[1];
  const nearest = Math.min(left, right, top, bottom);
  if (nearest === top) return [to[0], -2];
  if (nearest === bottom) return [to[0], 16];
  if (nearest === left) return [-2, to[1]];
  return [27, to[1]];
}

function isPunt(reports: readonly Record<string, unknown>[], actingAction: unknown): boolean {
  if (reports.some((report) => {
    const id = String(report.reportId);
    return id === 'puntDistanceRoll' || id === 'puntDirectionRoll';
  })) return true;
  return /^punt/i.test(String(actingAction ?? ''));
}

/** Cases après l'atterrissage du coup d'envoi. Six au plus : c'est un D6. */
function kickBounces(
  reports: readonly Record<string, unknown>[],
  landing: Square,
  ballAfter: Square | null,
): Square[] {
  const scattered = hopsAfter(scatterPath(reports, ballAfter), landing);
  if (scattered.length > 0) return scattered.slice(0, KICK_HOPS);
  if (!ballAfter || same(ballAfter, landing)) return [];
  return line(landing, ballAfter).slice(1).slice(0, KICK_HOPS);
}

/**
 * Remise en jeu : les cases de la dispersion s'il y en a une,
 * sinon la ligne droite entre le public et la case d'arrivée.
 */
function throwInPath(from: Square, to: Square, scatter: ThrowCue | null): Square[] {
  if (scatter?.kind === 'bounce') return scatter.path;
  return line(from, to);
}

function hopsAfter(path: ThrowCue | null, landing: Square): Square[] {
  if (!path || path.kind !== 'bounce') return [];
  const at = path.path.findIndex((square) => same(square, landing));
  return at >= 0 ? path.path.slice(at + 1) : [];
}

function bounceOrNull(path: Square[]): ThrowCue | null {
  return path.length >= 2 ? { kind: 'bounce', path } : null;
}

/** `scatterBall` : le rapport n'a que les directions. On remonte depuis la case du modèle. */
function scatterPath(reports: readonly Record<string, unknown>[], end: Square | null): ThrowCue | null {
  const report = [...reports].reverse().find((item) => String(item.reportId) === 'scatterBall' && item.bomb !== true);
  if (!report || !end) return null;
  const directions = list(report.directionArray ?? report.directions);
  if (directions.length === 0) return null;
  const deltas = directions.map((direction) => directionDelta(direction));
  if (deltas.some((delta) => !delta)) return null;
  let [x, y] = end;
  const backward: Square[] = [[x, y]];
  for (const delta of [...deltas].reverse()) {
    x -= delta![0];
    y -= delta![1];
    backward.push([x, y]);
  }
  const path = backward.reverse();
  return path.length >= 2 ? { kind: 'bounce', path } : null;
}

/** Ligne de cases, y compris les deux bouts. Une case de côté, ou en diagonale. */
function line(from: Square, to: Square): Square[] {
  const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
  if (steps === 0) return [from];
  const path: Square[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const next: Square = [
      from[0] + Math.round(((to[0] - from[0]) * i) / steps),
      from[1] + Math.round(((to[1] - from[1]) * i) / steps),
    ];
    const prev = path[path.length - 1];
    if (!prev || !same(prev, next)) path.push(next);
  }
  return path;
}

function list(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}
