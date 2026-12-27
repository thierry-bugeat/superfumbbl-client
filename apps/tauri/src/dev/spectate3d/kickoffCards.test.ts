import { describe, expect, it } from 'vitest';
import type { GameJson } from '@fumbbl40k/ffb-protocol';
import type { ReplayCommand } from '../../game/replay/replayController';
import { KickoffCards } from './kickoffCards';

function match(over: Record<string, unknown> = {}): GameJson {
  return {
    turnMode: 'regular',
    homePlaying: false,
    teamHome: { teamId: 'home', teamName: 'Les Rouges', coach: 'Ada', playerArray: [] },
    teamAway: { teamId: 'away', teamName: 'Les Bleus', coach: 'Bea', playerArray: [] },
    fieldModel: { playerDataArray: [] },
    ...over,
  } as unknown as GameJson;
}

function command(
  reports: Record<string, unknown>[],
  changes: { modelChangeId: string; modelChangeValue: unknown }[] = [],
): ReplayCommand {
  return {
    commandNr: 1,
    netCommandId: 1,
    reportList: { reports },
    modelChangeList: { modelChangeArray: changes },
  } as unknown as ReplayCommand;
}

function setup(homeKicks: boolean): ReplayCommand {
  return command([], [
    { modelChangeId: 'gameSetTurnMode', modelChangeValue: 'setup' },
    { modelChangeId: 'gameSetHomePlaying', modelChangeValue: homeKicks },
  ]);
}

function kickoff(result: string, roll: number[] = [4, 3]): ReplayCommand {
  return command([{ reportId: 'kickoffResult', kickoffResult: result, kickoffRoll: roll }]);
}

const playing = () => match({ turnMode: 'kickoff', homePlaying: false });
const settingUp = () => match({ turnMode: 'setup', homePlaying: true });

describe('cartons de coup d\'envoi', () => {
  it('montre le Blitz du camp qui botte, et Récupérer l\'arbitre sans camp', () => {
    const cards = new KickoffCards();
    const blitz = cards.at([setup(true), kickoff('Blitz')], 2, playing(), settingUp(), false);
    expect(blitz.beforeWeather).toEqual([]);
    expect(blitz.afterWeather[0]).toMatchObject({
      kind: 'event',
      result: 'Blitz',
      image: '/super-fumbbl-assets/kickoff/kick-off_blitz-home.png',
      roll: [4, 3],
      outcome: 'Les Rouges blitzes!',
      side: 'home',
    });

    const ref = new KickoffCards().at([setup(true), kickoff('Get the Ref')], 2, playing(), settingUp(), false);
    expect(ref.afterWeather[0]).toMatchObject({
      kind: 'event',
      image: '/super-fumbbl-assets/kickoff/kick-off_get_the_ref.png',
      outcome: null,
      side: null,
    });
  });

  it('donne le Quick Snap au camp qui reçoit', () => {
    const step = new KickoffCards().at([setup(true), kickoff('Quick Snap')], 2, playing(), settingUp(), false);
    expect(step.afterWeather[0]).toMatchObject({
      image: '/super-fumbbl-assets/kickoff/kick-off_quick_snap-away.png',
      outcome: 'Les Bleus quick snaps',
      side: 'away',
    });
  });

  it('attend le vainqueur du Coaching génial', () => {
    const cards = new KickoffCards();
    const commands = [
      setup(true),
      kickoff('Brilliant Coaching'),
      command([{ reportId: 'extraReRoll', teamId: 'home' }]),
    ];
    expect(cards.at(commands, 2, playing(), settingUp(), false).afterWeather).toEqual([]);
    expect(cards.at(commands, 3, playing(), playing(), false).afterWeather[0]).toMatchObject({
      image: '/super-fumbbl-assets/kickoff/kick-off_brilliant_coaching-home.png',
      outcome: 'Les Rouges wins',
      side: 'home',
    });
  });

  it('laisse la météo changeante au bandeau météo', () => {
    const step = new KickoffCards().at(
      [setup(true), kickoff('Changing Weather')],
      2,
      playing(),
      settingUp(),
      false,
    );
    expect(step.beforeWeather).toEqual([]);
    expect(step.afterWeather).toEqual([]);
  });

  it('réaffiche le carton seulement si le saut tombe dessus', () => {
    const cards = new KickoffCards();
    const commands = [setup(true), kickoff('Blitz'), command([])];
    const landed = cards.at(commands, 2, playing(), null, true);
    expect(landed.afterWeather[0]).toMatchObject({
      image: '/super-fumbbl-assets/kickoff/kick-off_blitz-home.png',
    });
    expect(cards.at(commands, 3, playing(), null, true).afterWeather).toEqual([]);
  });

  it('met les fans avant la météo, puis pile ou face', () => {
    const step = new KickoffCards().at([command([
      { reportId: 'fanFactor', teamId: 'home', dedicatedFans: 3, dedicatedFansRoll: 2 },
      { reportId: 'fanFactor', teamId: 'away', dedicatedFans: 1, dedicatedFansRoll: 1 },
      { reportId: 'coinThrow', coinThrowHeads: true, coinChoiceHeads: true, coach: 'Ada' },
    ])], 1, match(), null, false);
    expect(step.beforeWeather[0]).toMatchObject({
      kind: 'fans',
      homeCoach: 'Ada',
      awayCoach: 'Bea',
      leader: 'home',
      diff: 3,
      home: { fans: 3, roll: 2, total: 5 },
      away: { fans: 1, roll: 1, total: 2 },
    });
    expect(step.afterWeather.map((card) => card.kind)).toEqual(['coin']);
    expect(step.afterWeather[0]).toMatchObject({ result: 'heads', called: 'heads', coach: 'Ada', won: true });
  });

  it('montre le Maître queux, les recrues et la prière sur leur rapport', () => {
    const chef = new KickoffCards().at([command([
      { reportId: 'masterChefRoll', teamId: 'home', reRollsStolen: 2, masterChefRoll: [6, 1] },
    ])], 1, match(), null, false);
    expect(chef.afterWeather[0]).toMatchObject({ kind: 'chef', team: 'Les Rouges', stolen: 2, rolls: [6, 1] });

    const none = new KickoffCards().at([command([
      { reportId: 'masterChefRoll', teamId: 'home', reRollsStolen: 0, masterChefRoll: [1] },
    ])], 1, match(), null, false);
    expect(none.afterWeather).toEqual([]);

    const rookies = new KickoffCards().at([command([
      { reportId: 'riotousRookies', teamId: 'away', riotousAmount: 3, riotousRoll: [2] },
    ])], 1, match(), null, false);
    expect(rookies.afterWeather[0]).toMatchObject({ kind: 'rookies', coach: 'Bea', amount: 3, rolls: [2] });

    const prayer = new KickoffCards().at([command([
      { reportId: 'prayerRoll', roll: 2, teamName: 'Les Rouges' },
    ])], 1, match(), null, false);
    const prayers = prayer.afterWeather.filter((card) => card.kind === 'prayer');
    expect(prayers).toHaveLength(2);
    expect(prayers[0]).toMatchObject({ name: 'Friends with the Ref', team: 'Les Rouges', icon: '🤝' });
  });

  it('rejoue les fans, le tirage et le choix de recevoir dépassés par l\'alignement', () => {
    const cards = new KickoffCards();
    const commands = [
      command([
        { reportId: 'fanFactor', teamId: 'home', dedicatedFans: 1, dedicatedFansRoll: 1, dedicatedFansResult: 2 },
        { reportId: 'fanFactor', teamId: 'away', dedicatedFans: 1, dedicatedFansRoll: 3, dedicatedFansResult: 4 },
      ]),
      command([{ reportId: 'weather', weather: 'Nice Weather', weatherRoll: [6, 4] }]),
      command([{ reportId: 'coinThrow', coach: 'sebvdw', coinThrowHeads: false, coinChoiceHeads: true }]),
      command([{ reportId: 'receiveChoice', teamId: 'away', receiveChoice: true }]),
      command([]),
    ];
    const landed = cards.at(commands, 5, match(), null, true);
    expect(landed.beforeWeather).toEqual([]);
    expect(landed.afterWeather).toEqual([]);

    const steps = new KickoffCards().roll(commands, 5, match());
    expect(steps[0]?.beforeWeather[0]).toMatchObject({ kind: 'fans', leader: 'away', diff: 2 });
    expect(steps[1]?.beforeWeather).toEqual([]);
    expect(steps[1]?.afterWeather).toEqual([]);
    expect(steps[2]?.afterWeather[0]).toMatchObject({ kind: 'coin', coach: 'sebvdw', won: false, result: 'tails' });
    expect(steps[3]?.afterWeather[0]).toMatchObject({
      kind: 'receive',
      team: 'Les Bleus',
      receive: true,
      side: 'away',
    });
  });

  it('nomme les joueurs touchés par l\'arbitre zélé sur le même carton', () => {
    const state = match({
      teamHome: {
        teamId: 'home',
        teamName: 'Les Rouges',
        coach: 'Ada',
        playerArray: [{ playerId: 'p1', playerName: 'Grok' }],
      },
    });
    const step = new KickoffCards().at([command([
      { reportId: 'kickoffResult', kickoffResult: 'Officious Ref', kickoffRoll: [5, 6] },
      { reportId: 'kickoffOfficiousRef', playerIdsHit: ['p1'] },
    ])], 1, state, null, false);
    expect(step.afterWeather[0]).toMatchObject({
      kind: 'event',
      image: '/super-fumbbl-assets/kickoff/kick-off_officious_ref.png',
      victims: ['Grok'],
      roll: [5, 6],
    });
  });
});
