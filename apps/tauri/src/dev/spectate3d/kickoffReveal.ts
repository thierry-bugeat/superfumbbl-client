import { modelBallInBounds } from '../../game/kickElection';
import type { ReplayCommand } from '../../game/replay/replayController';
import { throwCue, type Square, type ThrowContext, type ThrowCue } from './throws';

/** Le dé de distance est un D6 : six rebonds au plus, comme le client 2D. */
const KICK_HOPS = 6;
/** Au-delà, le botté n'arrivera plus : on rend le ballon au modèle.
 *  Large : l'événement de coup d'envoi peut durer longtemps avant l'animation. */
const SCAN = 400;
/** Rebonds cherchés après l'animation `kick`, avant que le drive soit lancé. */
const AFTER_KICK = 12;

const SETTLED_REPORTS = new Set(['touchback', 'throwIn', 'turnEnd']);

export type KickSound = 'early' | 'skip' | 'none';

/**
 * Le serveur publie `kickoffScatter` et pose souvent le ballon avant l'animation `kick`.
 * La 2D masque le ballon, joue l'arc, puis seulement les rebonds.
 * Ici l'arc part dès que l'animation est déjà dans la liste, pas quand le drive a commencé.
 */
export class KickoffReveal {
  private scatterAt = -1;
  private hideAt: Square | null = null;
  private flown = false;
  private kickAt = -1;
  private suppressUntil = -1;
  private pending: Square[][] = [];
  private sound: KickSound = 'none';

  reset(): void {
    this.scatterAt = -1;
    this.hideAt = null;
    this.flown = false;
    this.kickAt = -1;
    this.suppressUntil = -1;
    this.pending = [];
    this.sound = 'none';
  }

  /** Vrai tant que le ballon du coup d'envoi doit rester hors de la case d'arrivée. */
  hidingBall(): boolean {
    return this.scatterAt >= 0 && !this.flown;
  }

  /** À lire après `cue` : le son du botté part avec l'arc, pas une seconde fois. */
  takeKickSound(): KickSound {
    const sound = this.sound;
    this.sound = 'none';
    return sound;
  }

  cue(
    commands: readonly ReplayCommand[],
    commandIndex: number,
    context: ThrowContext,
    jumped: boolean,
  ): ThrowCue | null {
    this.sound = 'none';
    const command = commandIndex >= 0 ? commands[commandIndex] ?? null : null;
    const base = throwCue(command, context);

    if (jumped) return this.onJump(commands, commandIndex, command, context, base);

    if (this.flown) {
      if (command && hasReport(command, 'kickoffScatter') && commandIndex > this.kickAt) {
        this.clearFlight();
      } else if (commandIndex <= this.suppressUntil) {
        if (command && isKick(command)) this.sound = 'skip';
        if (!base || base.kind === 'bounce' || base.kind === 'hold' || base.kind === 'kick') return null;
        return base;
      } else {
        this.clearFlight();
      }
    }

    if (command && hasReport(command, 'kickoffScatter')) {
      this.begin(commandIndex, context.ballBefore ?? null);
    } else if (this.scatterAt < 0) {
      const behind = openScatter(commands, commandIndex);
      if (behind >= 0) this.begin(behind, this.hideAt);
    }

    if (base?.kind === 'kick') return this.play(commands, commandIndex, context);

    if (this.scatterAt < 0) return base;

    const path = bouncePath(command, context.ballAfter ?? null);
    if (path) this.pending.push(path);

    if (commandIndex - this.scatterAt > SCAN) {
      this.clearFlight();
      return base?.kind === 'hold' ? null : base;
    }

    const planned = planKickoff(commands, commandIndex + 1, this.pending, context.ballAfter ?? null);
    if (planned) return this.arm(planned, true);
    // Pas de botté dans la suite déjà reçue. On ne lâche le masque que si cette suite
    // dépasse la commande : le paquet d'après peut encore apporter l'animation.
    const followed = commandIndex < commands.length - 1;
    if (followed && command && isSettled(command) && !hasReport(command, 'kickoffScatter')) {
      this.clearFlight();
      return base?.kind === 'bounce' || base?.kind === 'hold' ? null : base;
    }
    return { kind: 'hold', at: this.hideAt };
  }

  private onJump(
    commands: readonly ReplayCommand[],
    commandIndex: number,
    command: ReplayCommand | null,
    context: ThrowContext,
    base: ThrowCue | null,
  ): ThrowCue | null {
    this.clearFlight();
    if (base?.kind === 'kick') return this.play(commands, commandIndex, context);
    if (command && hasReport(command, 'kickoffScatter')) {
      this.begin(commandIndex, context.ballBefore ?? null);
      return { kind: 'hold', at: this.hideAt };
    }
    const behind = openScatter(commands, commandIndex);
    if (behind < 0) return base;
    this.begin(behind, null);
    if (base?.kind === 'bounce' || base?.kind === 'hold') return { kind: 'hold', at: null };
    return base;
  }

  /** L'animation `kick` est la commande en cours, ou déjà connue plus loin dans la liste. */
  private play(
    commands: readonly ReplayCommand[],
    commandIndex: number,
    context: ThrowContext,
  ): ThrowCue {
    const planned = planKickoff(commands, commandIndex, this.pending, context.ballAfter ?? null);
    if (!planned) {
      const cue = throwCue(commands[commandIndex] ?? null, context);
      this.clearFlight();
      if (cue?.kind === 'kick') return cue;
      return { kind: 'hold', at: this.hideAt };
    }
    return this.arm(planned, planned.kickAt > commandIndex);
  }

  private arm(planned: KickPlan, early: boolean): ThrowCue {
    this.flown = true;
    this.kickAt = planned.kickAt;
    this.suppressUntil = planned.suppressUntil;
    this.pending = [];
    if (early) this.sound = 'early';
    return { kind: 'kick', from: planned.from, to: planned.to, then: planned.then };
  }

  private begin(scatterAt: number, hideAt: Square | null): void {
    this.scatterAt = scatterAt;
    this.hideAt = hideAt;
    this.flown = false;
    this.kickAt = -1;
    this.suppressUntil = -1;
    this.pending = [];
  }

  private clearFlight(): void {
    this.scatterAt = -1;
    this.hideAt = null;
    this.flown = false;
    this.kickAt = -1;
    this.suppressUntil = -1;
    this.pending = [];
  }
}

interface KickPlan {
  kickAt: number;
  from: Square;
  to: Square;
  then: Square[];
  suppressUntil: number;
}

function planKickoff(
  commands: readonly ReplayCommand[],
  fromIndex: number,
  pending: readonly (readonly Square[])[],
  ballNow: Square | null,
): KickPlan | null {
  const end = Math.min(commands.length, Math.max(fromIndex, 0) + SCAN);
  const paths: Square[][] = pending.map((path) => [...path]);
  let latest = ballNow;
  let kick: Extract<ThrowCue, { kind: 'kick' }> | null = null;
  let kickAt = -1;

  for (let i = Math.max(0, fromIndex); i < end; i += 1) {
    const command = commands[i];
    if (!command) continue;
    if (i > fromIndex && hasReport(command, 'kickoffScatter')) break;
    const ball = ballOf(command);
    if (ball) latest = ball;
    const path = bouncePath(command, ball ?? latest);
    if (path) paths.push(path);
    if (!isKick(command)) continue;
    const cue = throwCue(command, { ballAfter: latest, ballBefore: null });
    if (cue?.kind !== 'kick') continue;
    kick = cue;
    kickAt = i;
    break;
  }
  if (!kick || kickAt < 0) return null;

  let suppressUntil = kickAt;
  const afterEnd = Math.min(commands.length, kickAt + 1 + AFTER_KICK);
  for (let i = kickAt + 1; i < afterEnd; i += 1) {
    const command = commands[i];
    if (!command || hasReport(command, 'kickoffScatter')) break;
    const cue = throwCue(command, { ballAfter: ballOf(command) ?? latest, ballBefore: null });
    if (cue?.kind === 'pass' || cue?.kind === 'bomb' || cue?.kind === 'mate' || cue?.kind === 'rock' || cue?.kind === 'keg') break;
    const ball = ballOf(command);
    if (ball) latest = ball;
    const path = bouncePath(command, ball ?? latest);
    if (path) {
      paths.push(path);
      suppressUntil = i;
    }
    if (isSettled(command)) break;
  }

  const connected = hopsAfter(paths, kick.to);
  const then = (connected.length > 0 ? connected : kick.then).slice(0, KICK_HOPS);
  return { kickAt, from: kick.from, to: kick.to, then, suppressUntil };
}

/** Dernier `kickoffScatter` encore sans animation `kick` à cet index, sinon -1. */
function openScatter(commands: readonly ReplayCommand[], commandIndex: number): number {
  const start = Math.max(0, commandIndex - SCAN);
  let scatterAt = -1;
  for (let i = start; i <= commandIndex; i += 1) {
    const command = commands[i];
    if (!command) continue;
    if (hasReport(command, 'kickoffScatter')) scatterAt = i;
    if (scatterAt >= 0 && i > scatterAt && isKick(command)) scatterAt = -1;
  }
  return scatterAt;
}

function hopsAfter(paths: readonly (readonly Square[])[], landing: Square): Square[] {
  const hops: Square[] = [];
  let cursor = landing;
  for (const path of paths) {
    const at = path.findIndex((square) => same(square, cursor));
    const first = path[0];
    const rest = at >= 0
      ? path.slice(at + 1)
      : first && !same(first, cursor)
        ? [...line(cursor, first).slice(1), ...path.slice(1)]
        : path.slice(1);
    for (const square of rest) {
      const prev = hops[hops.length - 1];
      if (prev && same(prev, square)) continue;
      hops.push(square);
      cursor = square;
      if (hops.length >= KICK_HOPS) return hops;
    }
  }
  return hops;
}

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

function bouncePath(command: ReplayCommand | null, ball: Square | null): Square[] | null {
  if (!command || !ball) return null;
  const reports = reportsOf(command).filter((report) => String(report.reportId) === 'scatterBall' && report.bomb !== true);
  if (reports.length === 0) return null;
  const cue = throwCue(
    { ...command, animation: null, reportList: { reports } } as ReplayCommand,
    { ballAfter: ball, ballBefore: null },
  );
  return cue?.kind === 'bounce' ? cue.path : null;
}

function ballOf(command: ReplayCommand): Square | null {
  const list = command.modelChangeList;
  if (!list || typeof list !== 'object') return null;
  const changes = (list as { modelChangeArray?: unknown }).modelChangeArray;
  return modelBallInBounds(changes);
}

function isKick(command: ReplayCommand): boolean {
  const animation = command.animation as { animationType?: unknown } | null | undefined;
  return String(animation?.animationType ?? '') === 'kick';
}

function isSettled(command: ReplayCommand): boolean {
  if (reportsOf(command).some((report) => SETTLED_REPORTS.has(String(report.reportId)))) return true;
  const list = command.modelChangeList;
  if (!list || typeof list !== 'object') return false;
  const changes = (list as { modelChangeArray?: unknown }).modelChangeArray;
  if (!Array.isArray(changes)) return false;
  return changes.some((change) => {
    if (!change || typeof change !== 'object') return false;
    const id = String((change as { modelChangeId?: unknown }).modelChangeId ?? '');
    const value = (change as { modelChangeValue?: unknown }).modelChangeValue;
    return (id === 'fieldModelSetBallMoving' && value === false)
      || (id === 'fieldModelOutOfBounds' && value === true)
      || id === 'gameSetTurnMode';
  });
}

function hasReport(command: ReplayCommand, id: string): boolean {
  return reportsOf(command).some((report) => String(report.reportId) === id);
}

function reportsOf(command: ReplayCommand): Record<string, unknown>[] {
  const list = command.reportList;
  if (!list || typeof list !== 'object') return [];
  const reports = (list as { reports?: unknown }).reports;
  if (!Array.isArray(reports)) return [];
  return reports.filter((report): report is Record<string, unknown> => !!report && typeof report === 'object');
}

function same(a: Square, b: Square): boolean {
  return a[0] === b[0] && a[1] === b[1];
}
