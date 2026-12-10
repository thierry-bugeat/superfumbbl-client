import soundEventIds from '../../game/soundEventIds.json';
import type { ReplayCommand } from '../../game/replay/replayController';
import { readSettingsBlob } from './liveCredentials';
import { throwCue } from './throws';

/** Même défaut que les réglages 2D quand la clé n'est pas dans le blob. */
const DEFAULT_SOUND_VOLUME = 20;

/**
 * Ces deux fichiers sont ceux de la page. Ils ne passent pas par `playSound` :
 * ce chemin lirait `assets/sounds/`, où le client 2D range ses sons sous licence.
 */
const PAGE_SOUND_URLS = import.meta.glob<string>('./sounds/*.ogg', {
  eager: true,
  query: '?url',
  import: 'default',
});
const PAGE_SOUNDS: Record<string, string | undefined> = {
  block: PAGE_SOUND_URLS['./sounds/block.ogg'],
  explode: PAGE_SOUND_URLS['./sounds/explode.ogg'],
};
if (!PAGE_SOUNDS.block || !PAGE_SOUNDS.explode) {
  console.warn('[spectate3d] block.ogg ou explode.ogg manque dans spectate3d/sounds');
}

const pageAudio = new Map<string, HTMLAudioElement>();

type Sounds = typeof import('../../game/sounds');
let soundPlayback: Sounds | null = null;

/** Appelé une fois la scène affichée : le catalogue sonore n'est pas utile au premier terrain. */
export function preloadActionSounds(): void {
  void import('../../game/sounds').then((loaded) => { soundPlayback = loaded; });
}

const KNOWN_SOUNDS = new Set<string>(soundEventIds);

/** Indices du catalogue qui ne viennent jamais du fil : ce sont des sons d'interface. */
const INTERFACE_SOUNDS = new Set([
  'plannerWaypoint',
  'actionCancel',
  'turnClockMinute',
  'turnClockCountdown',
  'chatToast',
  'setupPlace',
  'rollFailed',
]);

let blunderTimer = 0;

/** Un saut dans le replay ne doit pas laisser partir le second temps d'un Trickster. */
export function silencePendingActionSounds(): void {
  window.clearTimeout(blunderTimer);
  blunderTimer = 0;
}

/**
 * Sons d'action du client 2D. Le fil porte l'identifiant (`block`, `ko`, `catch`…).
 * Quelques-uns sont ajoutés par le client, jamais par le serveur : le lancer, le
 * coup d'envoi, l'explosion, le touchdown. Un saut n'en joue aucun.
 */
export interface ActionSoundOptions {
  /** L'arc du coup d'envoi part avant la commande `kick` : le son part avec lui. */
  kick?: boolean;
  /** Cette commande est le `kick` déjà montré : ne pas rejouer le son. */
  skipKick?: boolean;
}

export function playActionSounds(
  command: ReplayCommand | null,
  weather: string | null | undefined,
  jumped: boolean,
  options: ActionSoundOptions = {},
): void {
  silencePendingActionSounds();
  soundPlayback?.setSoundWeather(weather);
  if (jumped || !command) return;
  const played = new Set<string>();
  const wire = typeof command.sound === 'string' ? command.sound : '';
  if (wire && KNOWN_SOUNDS.has(wire) && !INTERFACE_SOUNDS.has(wire)) hear(wire, played);
  for (const id of clientSounds(command, options)) hear(id, played);
  if (options.kick) hear('kick', played);
}

/** Le même sting que la bannière de turnover du client 2D. */
export function playTurnoverSound(): void {
  soundPlayback?.playSound('sad_trombone');
}

function hear(id: string, played: Set<string>): void {
  if (played.has(id)) return;
  const own = PAGE_SOUNDS[id];
  if (own) {
    played.add(id);
    playPageSound(id, own);
    return;
  }
  if (!KNOWN_SOUNDS.has(id) || !soundPlayback) return;
  played.add(id);
  soundPlayback.playSound(id);
}

function playPageSound(id: string, src: string): void {
  const volume = pageVolume();
  if (volume === 0 || typeof Audio === 'undefined') return;
  let audio = pageAudio.get(id);
  if (!audio) {
    audio = new Audio(src);
    pageAudio.set(id, audio);
  }
  audio.volume = volume;
  audio.currentTime = 0;
  void audio.play().catch(() => {});
}

function pageVolume(): number {
  const raw = readSettingsBlob().soundVolume;
  const volume = typeof raw === 'number' && Number.isFinite(raw) ? raw : DEFAULT_SOUND_VOLUME;
  return Math.max(0, Math.min(100, volume)) / 100;
}

function clientSounds(command: ReplayCommand, options: ActionSoundOptions): string[] {
  const sounds: string[] = [];
  const cue = throwCue(command);
  if (cue?.kind === 'mate') sounds.push('woooaaah');
  else if (cue?.kind === 'pass' || cue?.kind === 'bomb' || cue?.kind === 'rock' || cue?.kind === 'keg') sounds.push('throw');

  const animation = command.animation as { animationType?: unknown } | null | undefined;
  const type = String(animation?.animationType ?? '');
  if (type === 'bombExplosion') sounds.push('explode');
  if (type === 'spellFireball') sounds.push('fireball');
  if (type === 'spellZap' || type === 'spellLightning') sounds.push('zap');
  if (type === 'thenIStartedBlastin') sounds.push('blunder');
  if (type === 'kick' && !options.skipKick) sounds.push('kick');
  if (type === 'trickster') {
    sounds.push('hypno');
    blunderTimer = window.setTimeout(() => soundPlayback?.playSound('blunder'), 600);
  }

  for (const report of reportsOf(command)) {
    const id = String(report.reportId ?? '');
    if (id === 'turnEnd' && typeof report.playerIdTouchdown === 'string' && report.playerIdTouchdown) sounds.push('touchdown');
    if (id === 'leapRoll') sounds.push('boing');
    if (id === 'steadyFootingRoll' && report.successful === true) sounds.push('angel');
  }
  return sounds;
}

function reportsOf(command: ReplayCommand): Record<string, unknown>[] {
  const list = command.reportList;
  if (!list || typeof list !== 'object') return [];
  const reports = (list as { reports?: unknown }).reports;
  if (!Array.isArray(reports)) return [];
  return reports.filter((report): report is Record<string, unknown> => !!report && typeof report === 'object');
}
