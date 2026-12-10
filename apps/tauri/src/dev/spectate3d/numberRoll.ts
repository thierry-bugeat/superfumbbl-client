import type { GameJson } from '@fumbbl40k/ffb-protocol';
import { squareToWorld } from '@fumbbl40k/ffb-pitch3d';
import type { NumberDiceSpec } from '@fumbbl40k/ffb-pitch3d';
import type { ReplayCommand } from '../../game/replay/replayController';
import { playerSquareAt } from './rollSquare';

/**
 * Rapports qui suivent un jet sans en être un nouveau.
 * L'apothicaire, la régénération et la décomposition y restent : sans dé lisible
 * (refus de l'apothicaire, D16 hors d'un cube à 6 faces), le jet précédent reste.
 * Dès qu'un de ces rapports porte un dé 1–6, il s'affiche à la place.
 */
const AFTERMATH = new Set([
  'apothecaryChoice',
  'apothecaryRoll',
  'regenerationRoll',
  'pilingOn',
  'seriousInjury',
  'decayRoll',
  'casualtyRoll',
  'skillUse',
  'skillUseOtherPlayer',
  'reRoll',
]);

/**
 * Un dé, champ `roll`. Les six traits négatifs arrivent tous en `confusionRoll`
 * (Tête de bois, Bête stupide, Animal sauvage, Sauvagerie, Prendre racine,
 * Fureur non canalisée). Les anciens identifiants restent acceptés.
 */
const SINGLE_ROLL = new Set([
  'dodgeRoll',
  'goForItRoll',
  'passRoll',
  'catchRoll',
  'interceptionRoll',
  'leapRoll',
  'pickUpRoll',
  'confusionRoll',
  'wildAnimalRoll',
  'reallyStupidRoll',
  'takeRootRoll',
  'boneHeadRoll',
  'animalSavageryRoll',
  'unchannelledFuryRoll',
  'standUpRoll',
  'jumpUpRoll',
  'dauntlessRoll',
  'throwTeamMateRoll',
  'rightStuffRoll',
  'hypnoticGazeRoll',
  'bloodLustRoll',
  'foulAppearanceRoll',
  'puntDistanceRoll',
  'regenerationRoll',
  'decayRoll',
  'escapeRoll',
  'safeThrowRoll',
  'steadyFootingRoll',
  'spellEffectRoll',
  'bribesRoll',
  'officiousRefRoll',
  'blitzRoll',
  'solidDefenceRoll',
  'quickSnapRoll',
  'dodgySnackRoll',
]);

/** Jets d'équipe, sans figurine : le dé se pose sur la moitié du terrain de cette équipe. */
const TEAM_ROLL = new Set([
  'masterChefRoll',
  'riotousRookies',
  'riotousRookiesRoll',
  'blitzRoll',
  'solidDefenceRoll',
  'quickSnapRoll',
  'kickoffDodgySnack',
  'kickoffOfficiousRef',
]);

const SCAN = 40;

interface Thrown {
  rolls: number[][];
  injury: boolean[];
  ids: string[];
  playerId: string;
  teamId: string;
  /** Défenseur du passage d'armure, pour retenir la sortie du terrain. */
  injuredId: string;
}

/**
 * Le jet visible à cette position. On remonte depuis la commande courante
 * et on garde le jet tant que la suite ne commence pas autre chose.
 * Chaque entrée de `rolls` est un lancer : un dé, ou deux quand le fil en envoie plusieurs.
 */
export function numberRollAt(commands: readonly ReplayCommand[], index: number, game: GameJson): NumberDiceSpec | null {
  const start = Math.max(0, index - 1);
  const stop = Math.max(0, start - SCAN);
  for (let i = start; i >= stop; i -= 1) {
    const reports = reportsOf(commands[i]);
    if (reports.length === 0) continue;
    const thrown = collect(reports);
    if (thrown) return view(commands, thrown, i, game);
    if (reports.some((report) => !AFTERMATH.has(String(report.reportId)))) return null;
  }
  return null;
}

function collect(reports: readonly Record<string, unknown>[]): Thrown | null {
  const thrown: Thrown = { rolls: [], injury: [], ids: [], playerId: '', teamId: '', injuredId: '' };
  // BB2025 envoie chaque `injury` deux fois (skipInjuryParts). Même joueur, mêmes dés : un seul lancer.
  const seenInjury = new Set<string>();
  for (const report of reports) {
    if (String(report.reportId) === 'injury') {
      const key = injuryKey(report);
      if (seenInjury.has(key)) continue;
      seenInjury.add(key);
    }
    if (addReport(thrown, report)) thrown.ids.push(String(report.reportId));
  }
  return thrown.rolls.length > 0 ? thrown : null;
}

/** Même identité que `injuryReportDedupeKey` : le joueur et les dés font foi, pas le doublon. */
function injuryKey(report: Record<string, unknown>): string {
  const defender = text(report.defenderId) || text(report.playerId);
  return `${defender}|${JSON.stringify(report.armorRoll)}|${JSON.stringify(report.injuryRoll)}`;
}

function addReport(thrown: Thrown, report: Record<string, unknown>): boolean {
  const id = String(report.reportId ?? '');
  if (id === 'injury') return addInjury(thrown, report);
  if (id === 'apothecaryRoll') return addFaces(thrown, report, facesOf(report.casualtyRoll), true);
  if (id === 'kickTeamMateRoll') return addFaces(thrown, report, facesOf(report.rolls), true);
  if (id === 'puntDirectionRoll') return addFaces(thrown, report, facesOf(report.directionRoll), false);
  if (id === 'masterChefRoll') return addFaces(thrown, report, facesOf(report.masterChefRoll), true);
  if (id === 'riotousRookies' || id === 'riotousRookiesRoll') return addFaces(thrown, report, facesOf(report.riotousRoll), true);
  if (id === 'kickoffDodgySnack' || id === 'kickoffOfficiousRef') {
    return addFaces(thrown, report, [die(report.rollHome), die(report.rollAway)].filter((face): face is number => face !== null), true);
  }
  if (id === 'decayRoll') {
    const single = die(report.roll);
    return addFaces(thrown, report, single !== null ? [single] : facesOf(report.rolls), single === null);
  }
  if (!SINGLE_ROLL.has(id)) return false;
  const face = die(report.roll);
  if (face === null) return false;
  return addFaces(thrown, report, [face], false);
}

function addInjury(thrown: Thrown, report: Record<string, unknown>): boolean {
  const armour = pair(report.armorRoll);
  const wound = report.armorBroken !== false ? pair(report.injuryRoll) : null;
  if (!armour && !wound) return false;
  if (armour) {
    thrown.rolls.push(armour);
    thrown.injury.push(false);
  }
  if (wound) {
    thrown.rolls.push(wound);
    thrown.injury.push(true);
  }
  const defender = text(report.defenderId) || text(report.playerId);
  if (defender) thrown.injuredId = defender;
  remember(thrown, report);
  return true;
}

/** `together` : les dés d'un même jet (chefs, rookies, coéquipier) sortent par deux. */
function addFaces(thrown: Thrown, report: Record<string, unknown>, faces: readonly number[], together: boolean): boolean {
  if (faces.length === 0) return false;
  if (together) {
    for (let i = 0; i < faces.length; i += 2) {
      const slice = faces.slice(i, i + 2);
      if (slice.length === 0) continue;
      thrown.rolls.push(slice);
      thrown.injury.push(false);
    }
  } else {
    for (const face of faces) {
      thrown.rolls.push([face]);
      thrown.injury.push(false);
    }
  }
  remember(thrown, report);
  return true;
}

function remember(thrown: Thrown, report: Record<string, unknown>): void {
  const playerId = text(report.playerId) || text(report.defenderId) || text(report.thrownPlayerId);
  if (playerId) thrown.playerId = playerId;
  const teamId = text(report.teamId);
  if (teamId) thrown.teamId = teamId;
}

function view(
  commands: readonly ReplayCommand[],
  thrown: Thrown,
  commandIndex: number,
  game: GameJson,
): NumberDiceSpec {
  const teamOnly = thrown.ids.every((id) => TEAM_ROLL.has(id));
  // L'armure se pose à côté du défenseur, même si le rapport nomme aussi l'attaquant.
  const playerId = teamOnly ? '' : thrown.injuredId || thrown.playerId || actingPlayerId(game);
  const point = place(commands, commandIndex, game, playerId, thrown.teamId);
  const square = thrown.injuredId ? playerSquareAt(commands, commandIndex, thrown.injuredId, game) : null;
  const anchor = square ? squareToWorld(square[0], square[1]) : null;
  const wound = thrown.injury.some((flag) => flag);
  return {
    key: `${commandIndex}:${thrown.ids.join('+')}:${thrown.rolls.map((roll) => roll.join('+')).join('|')}:${playerId || thrown.teamId}`,
    x: point.x,
    z: point.z,
    rolls: thrown.rolls,
    ...(wound || thrown.injuredId
      ? {
          injury: thrown.injury,
          playerId: thrown.injuredId,
          ...(anchor ? { anchor: { x: anchor.x, z: anchor.z } } : {}),
        }
      : {}),
  };
}

function place(
  commands: readonly ReplayCommand[],
  commandIndex: number,
  game: GameJson,
  playerId: string,
  teamId: string,
): { x: number; z: number } {
  if (playerId) {
    const coordinate = playerSquareAt(commands, commandIndex, playerId, game);
    if (coordinate) return beside(coordinate);
  }
  const side = teamPoint(game, teamId);
  if (side) return side;
  return { x: 0, z: 0 };
}

function teamPoint(game: GameJson, teamId: string): { x: number; z: number } | null {
  if (!teamId) return null;
  if (teamId === game.teamHome?.teamId) return squareToWorld(3, 7);
  if (teamId === game.teamAway?.teamId) return squareToWorld(22, 7);
  return null;
}

function pair(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const first = die(value[0]);
  const second = die(value[1]);
  if (first === null || second === null) return null;
  return [first, second];
}

function facesOf(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      const face = die(item);
      return face === null ? [] : [face];
    });
  }
  const face = die(value);
  return face === null ? [] : [face];
}

function die(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 6 ? value : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function actingPlayerId(game: GameJson): string {
  const playerId = game.actingPlayer?.playerId;
  return typeof playerId === 'string' ? playerId : '';
}

/** À côté de la case du jet, pour laisser voir les dés de bloc posés dessus. */
function beside(coordinate: [number, number]): { x: number; z: number } {
  const point = squareToWorld(coordinate[0], coordinate[1]);
  const shift = coordinate[0] >= 22 ? -0.95 : 0.95;
  return { x: point.x + shift, z: point.z };
}

function reportsOf(command: ReplayCommand | undefined): Record<string, unknown>[] {
  const list = command?.reportList;
  if (!list || typeof list !== 'object') return [];
  const reports = (list as { reports?: unknown }).reports;
  if (!Array.isArray(reports)) return [];
  return reports.filter((report): report is Record<string, unknown> => !!report && typeof report === 'object');
}
