import type { GameJson } from '@fumbbl40k/ffb-protocol';
import type { ReplayCommand } from '../../game/replay/replayController';
import {
  createKickoffWeatherContext,
  kickoffWeatherPresentation,
  type FanFactorPresentationRoll,
  type KickoffWeatherContext,
  type KickoffWeatherPresentation,
  type PregamePresentationCue,
} from '../../game/kickoffWeatherPresentation';

/** Le carton reste assez longtemps pour lire le camp, les dés, puis passer. */
const EVENT_MS = 2600;
const FANS_MS = 4800;
const COIN_MS = 3600;
const PRAYER_MS = 2600;
const ROLLS_MS = 4200;

export interface KickoffEventCard {
  kind: 'event';
  result: string;
  image: string | null;
  roll: number[];
  outcome: string | null;
  side: 'home' | 'away' | 'neutral' | null;
  affected: string[];
  sentOff: string[];
  victims: string[];
  dwellMs: number;
}

export interface KickoffFansCard {
  kind: 'fans';
  homeCoach: string;
  awayCoach: string;
  home: FanFactorPresentationRoll;
  away: FanFactorPresentationRoll;
  leader: 'home' | 'away' | 'tie';
  diff: number;
  dwellMs: number;
}

export interface KickoffCoinCard {
  kind: 'coin';
  result: 'heads' | 'tails';
  called: 'heads' | 'tails';
  coach: string;
  won: boolean;
  dwellMs: number;
}

export interface KickoffReceiveCard {
  kind: 'receive';
  team: string;
  /** Le vainqueur du tirage a choisi de recevoir. */
  receive: boolean;
  side: 'home' | 'away' | null;
  dwellMs: number;
}

export interface KickoffChefCard {
  kind: 'chef';
  team: string;
  stolen: number;
  rolls: number[];
  dwellMs: number;
}

export interface KickoffRookiesCard {
  kind: 'rookies';
  coach: string;
  amount: number;
  rolls: number[];
  dwellMs: number;
}

export interface KickoffPrayerCard {
  kind: 'prayer';
  team: string;
  name: string;
  icon: string;
  text: string;
  lines: string[];
  dwellMs: number;
}

export type KickoffCard =
  | KickoffEventCard
  | KickoffFansCard
  | KickoffCoinCard
  | KickoffReceiveCard
  | KickoffChefCard
  | KickoffRookiesCard
  | KickoffPrayerCard;

export interface KickoffCardStep {
  /** Facteur de fans : avant le bandeau météo. */
  beforeWeather: KickoffCard[];
  /** Pile ou face, événement, prière, Maître queux, recrues. */
  afterWeather: KickoffCard[];
}

const EMPTY: KickoffCardStep = { beforeWeather: [], afterWeather: [] };

/** Même table que le carton 2D (`kickoffSplashUrl`). */
const SPLASH: Record<string, string> = {
  gettheref: 'get_the_ref', timeout: 'timeout', soliddefence: 'solid_defence', highkick: 'high_kick',
  cheeringfans: 'cheering_fans', brilliantcoaching: 'brilliant_coaching', quicksnap: 'quick_snap',
  charge: 'charge', dodgysnack: 'dodgy_snack', pitchinvasion: 'pitch_invasion', blitz: 'blitz', riot: 'riot',
  perfectdefence: 'perfect_defence', officiousref: 'officious_ref', throwarock: 'throw_a_rock',
  nice: 'nice', pouringrain: 'pouring_rain', swelteringheat: 'sweltering_heat', verysunny: 'very_sunny',
  blizzard: 'blizzard', weatherchange: 'changing_weather', changingweather: 'changing_weather',
  swarming: 'swarming',
};

const SEAT_AWARE = new Set([
  'blitz', 'charge', 'quick_snap', 'solid_defence', 'high_kick', 'cheering_fans', 'brilliant_coaching',
]);

const BANNERS = new Set([
  'blitz', 'brilliant_coaching', 'changing_weather', 'charge', 'cheering_fans', 'dodgy_snack', 'get_the_ref',
  'high_kick', 'pitch_invasion', 'quick_snap', 'solid_defence', 'timeout', 'riot', 'perfect_defence',
  'officious_ref', 'throw_a_rock', 'nice', 'pouring_rain', 'sweltering_heat', 'very_sunny', 'blizzard',
]);

const WEATHER_STEMS = new Set([
  'nice', 'pouring_rain', 'sweltering_heat', 'very_sunny', 'blizzard', 'changing_weather',
]);

interface Side {
  turnMode: string;
  homePlaying: boolean;
}

/**
 * Cartons de coup d'envoi et d'avant-match. La météo reste au bandeau déjà en place.
 * Le contexte traverse les commandes : Coaching génial et Supporteurs n'ont leur vainqueur
 * qu'au rapport suivant. Un saut rejoue ce contexte sans réafficher les cartons dépassés.
 */
export class KickoffCards {
  private context: KickoffWeatherContext = createKickoffWeatherContext(null);

  reset(): void {
    this.context = createKickoffWeatherContext(null);
  }

  at(
    commands: readonly ReplayCommand[],
    index: number,
    game: GameJson,
    previous: Pick<GameJson, 'turnMode' | 'homePlaying'> | null,
    jumped: boolean,
  ): KickoffCardStep {
    if (index <= 0 || !game.teamHome || !game.teamAway) {
      if (index <= 0) this.reset();
      return EMPTY;
    }
    if (jumped) this.fold(commands, index - 1, game);
    const command = commands[index - 1];
    const presentation = kickoffWeatherPresentation(
      this.context,
      reportsOf(command),
      game,
      jumped ? null : previous,
    );
    this.context = presentation.context;
    return stepFor(presentation, reportsOf(command), game);
  }

  /**
   * Cartons des commandes déjà dépassées, dans l'ordre du serveur.
   * L'ouverture saute au premier alignement : fans, météo et tirage sont avant, et ne doivent pas disparaître.
   */
  roll(commands: readonly ReplayCommand[], endIndex: number, game: GameJson): KickoffCardStep[] {
    this.reset();
    const side: Side = { turnMode: '', homePlaying: false };
    const last = Math.min(Math.max(endIndex, 0), commands.length);
    const steps: KickoffCardStep[] = [];
    for (let i = 0; i < last; i += 1) {
      const command = commands[i];
      const before: Side = { ...side };
      if (command) readSide(command, side);
      const reports = reportsOf(command);
      const presentation = kickoffWeatherPresentation(this.context, reports, view(game, side), view(game, before));
      this.context = presentation.context;
      steps.push(stepFor(presentation, reports, game));
    }
    return steps;
  }

  /** Commandes déjà dépassées : on garde le camp qui botte et les prières en attente, pas les cartons. */
  private fold(commands: readonly ReplayCommand[], end: number, game: GameJson): void {
    this.reset();
    const side: Side = { turnMode: '', homePlaying: false };
    const last = Math.min(end, commands.length);
    for (let i = 0; i < last; i += 1) {
      const command = commands[i];
      if (!command) continue;
      const before: Side = { ...side };
      readSide(command, side);
      this.context = kickoffWeatherPresentation(
        this.context,
        reportsOf(command),
        view(game, side),
        view(game, before),
      ).context;
    }
  }
}

function stepFor(
  presentation: KickoffWeatherPresentation,
  reports: readonly Record<string, unknown>[],
  game: GameJson,
): KickoffCardStep {
  const step = cardsOf(presentation, game);
  const receive = receiveCard(reports, game);
  if (!receive) return step;
  const coinAt = step.afterWeather.reduce((found, card, index) => card.kind === 'coin' ? index : found, -1);
  step.afterWeather.splice(coinAt + 1, 0, receive);
  return step;
}

function receiveCard(reports: readonly Record<string, unknown>[], game: GameJson): KickoffReceiveCard | null {
  const report = reports.find((candidate) => String(candidate.reportId) === 'receiveChoice');
  if (!report) return null;
  const teamId = String(report.teamId ?? '');
  const home = teamId !== '' && teamId === String(game.teamHome.teamId ?? '');
  const away = teamId !== '' && teamId === String(game.teamAway.teamId ?? '');
  const team = home ? game.teamHome : away ? game.teamAway : null;
  return {
    kind: 'receive',
    team: String(team?.teamName ?? team?.coach ?? teamId),
    receive: report.receiveChoice !== false,
    side: home ? 'home' : away ? 'away' : null,
    dwellMs: COIN_MS,
  };
}

function cardsOf(presentation: KickoffWeatherPresentation, game: GameJson): KickoffCardStep {
  const beforeWeather: KickoffCard[] = [];
  const coins: KickoffCard[] = [];
  const chefs: KickoffCard[] = [];
  const prayers: KickoffCard[] = [];
  const rookies: KickoffCard[] = [];
  for (const cue of presentation.pregame) {
    const card = pregameCard(cue, game);
    if (!card) continue;
    if (card.kind === 'fans') beforeWeather.push(card);
    else if (card.kind === 'coin') coins.push(card);
    else if (card.kind === 'chef') chefs.push(card);
    else if (card.kind === 'prayer') prayers.push(card);
    else if (card.kind === 'rookies') rookies.push(card);
  }
  const event = eventCard(presentation, game);
  return {
    beforeWeather,
    afterWeather: [...coins, ...(event ? [event] : []), ...chefs, ...prayers, ...rookies],
  };
}

function pregameCard(cue: PregamePresentationCue, game: GameJson): KickoffCard | null {
  if (cue.kind === 'fanFactor') {
    const diff = Math.abs(cue.home.total - cue.away.total);
    const leader = cue.home.total === cue.away.total ? 'tie' : cue.home.total > cue.away.total ? 'home' : 'away';
    return {
      kind: 'fans',
      homeCoach: String(game.teamHome.coach ?? ''),
      awayCoach: String(game.teamAway.coach ?? ''),
      home: cue.home,
      away: cue.away,
      leader,
      diff,
      dwellMs: FANS_MS,
    };
  }
  if (cue.kind === 'coin') {
    return { kind: 'coin', result: cue.result, called: cue.called, coach: cue.coach, won: cue.won, dwellMs: COIN_MS };
  }
  if (cue.kind === 'masterChef') {
    return { kind: 'chef', team: cue.team, stolen: cue.stolen, rolls: [...cue.rolls], dwellMs: ROLLS_MS };
  }
  if (cue.kind === 'riotousRookies') {
    return { kind: 'rookies', coach: cue.coach, amount: cue.amount, rolls: [...cue.rolls], dwellMs: ROLLS_MS };
  }
  if (cue.kind === 'prayer') {
    return {
      kind: 'prayer',
      team: cue.team,
      name: cue.name,
      icon: cue.icon,
      text: cue.text,
      lines: [...cue.lines],
      dwellMs: PRAYER_MS,
    };
  }
  return null;
}

function eventCard(presentation: KickoffWeatherPresentation, game: GameJson): KickoffEventCard | null {
  const kickoff = presentation.kickoff;
  const victims = (presentation.victims?.victimIds ?? []).map((id) => nameOf(game, id));
  const sentOff = presentation.dodgySnack?.sentOff ?? [];
  const affected = presentation.dodgySnack?.players ?? [];
  if (kickoff && !isWeather(kickoff.result)) {
    return {
      kind: 'event',
      result: kickoff.result,
      image: splashUrl(kickoff.result, kickoff.palette),
      roll: [...kickoff.roll],
      outcome: kickoff.outcome?.text ?? null,
      side: kickoff.outcome?.side ?? kickoff.palette,
      affected,
      sentOff,
      victims,
      dwellMs: EVENT_MS,
    };
  }
  if (presentation.victims && victims.length > 0) {
    const result = presentation.victims.kind === 'officiousRef' ? 'Officious Ref' : 'Pitch Invasion';
    return {
      kind: 'event',
      result,
      image: splashUrl(result, null),
      roll: [],
      outcome: null,
      side: null,
      affected: [],
      sentOff: [],
      victims,
      dwellMs: EVENT_MS,
    };
  }
  if (presentation.dodgySnack && (affected.length > 0 || sentOff.length > 0)) {
    return {
      kind: 'event',
      result: 'Dodgy Snack',
      image: splashUrl('Dodgy Snack', null),
      roll: [],
      outcome: null,
      side: null,
      affected,
      sentOff,
      victims: [],
      dwellMs: EVENT_MS,
    };
  }
  return null;
}

function isWeather(result: string): boolean {
  const stem = SPLASH[normalize(result)];
  return !!stem && WEATHER_STEMS.has(stem);
}

function splashUrl(result: string, palette: 'home' | 'away' | 'neutral' | null): string | null {
  const stem = SPLASH[normalize(result)];
  if (!stem || !BANNERS.has(stem) || WEATHER_STEMS.has(stem)) return null;
  const suffix = SEAT_AWARE.has(stem) && palette ? `-${palette}` : '';
  return `/super-fumbbl-assets/kickoff/kick-off_${stem}${suffix}.png`;
}

function nameOf(game: GameJson, id: string): string {
  const players = [...(game.teamHome.playerArray ?? []), ...(game.teamAway.playerArray ?? [])];
  return players.find((player) => player.playerId === id)?.playerName || id;
}

function view(game: GameJson, side: Side): GameJson {
  return { ...game, turnMode: side.turnMode, homePlaying: side.homePlaying } as GameJson;
}

function readSide(command: ReplayCommand, side: Side): void {
  for (const change of changesOf(command)) {
    const id = String(change.modelChangeId ?? '');
    if (id === 'gameSetTurnMode' && typeof change.modelChangeValue === 'string') side.turnMode = change.modelChangeValue;
    if (id === 'gameSetHomePlaying' && typeof change.modelChangeValue === 'boolean') side.homePlaying = change.modelChangeValue;
  }
}

function changesOf(command: ReplayCommand): { modelChangeId?: unknown; modelChangeValue?: unknown }[] {
  const list = command.modelChangeList;
  const array = Array.isArray(list)
    ? list
    : list && typeof list === 'object'
      ? (list as { modelChangeArray?: unknown }).modelChangeArray
      : null;
  if (!Array.isArray(array)) return [];
  return array.filter((change): change is { modelChangeId?: unknown; modelChangeValue?: unknown } => !!change && typeof change === 'object');
}

function reportsOf(command: ReplayCommand | undefined): Record<string, unknown>[] {
  const list = command?.reportList;
  if (!list || typeof list !== 'object') return [];
  const reports = (list as { reports?: unknown }).reports;
  if (!Array.isArray(reports)) return [];
  return reports.filter((report): report is Record<string, unknown> => !!report && typeof report === 'object');
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}
