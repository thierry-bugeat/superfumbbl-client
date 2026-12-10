import { describe, expect, it } from 'vitest';
import type { GameJson } from '@fumbbl40k/ffb-protocol';
import { squareToWorld } from '@fumbbl40k/ffb-pitch3d';
import type { ReplayCommand } from '../../game/replay/replayController';
import { numberRollAt } from './numberRoll';

function game(): GameJson {
  return {
    teamHome: { teamId: 'home' },
    teamAway: { teamId: 'away' },
    actingPlayer: { playerId: 'p1' },
    fieldModel: {
      playerDataArray: [
        { playerId: 'p1', playerCoordinate: [5, 4] },
        { playerId: 'p2', playerCoordinate: [18, 10] },
        { playerId: 'p3', playerCoordinate: [23, 2] },
      ],
    },
  } as unknown as GameJson;
}

function step(reports: Record<string, unknown>[]): ReplayCommand {
  return { reportList: { reports } } as unknown as ReplayCommand;
}

function beside(x: number, y: number): { x: number; z: number } {
  const point = squareToWorld(x, y);
  const shift = x >= 22 ? -0.95 : 0.95;
  return { x: point.x + shift, z: point.z };
}

describe('jets posés sur le terrain', () => {
  it('pose le dé d\'un trait négatif à côté du joueur', () => {
    const roll = numberRollAt([step([{ reportId: 'confusionRoll', playerId: 'p1', roll: 2, confusionSkill: 'Bone Head' }])], 1, game());
    const spot = beside(5, 4);
    expect(roll?.rolls).toEqual([[2]]);
    expect(roll?.x).toBeCloseTo(spot.x);
    expect(roll?.z).toBeCloseTo(spot.z);
    expect(roll?.injury).toBeUndefined();
  });

  it('garde l\'esquive, le ramassage et l\'armure là où ils étaient', () => {
    const state = game();
    const dodge = numberRollAt([step([{ reportId: 'dodgeRoll', roll: 4 }])], 1, state);
    expect(dodge?.rolls).toEqual([[4]]);
    expect(dodge?.x).toBeCloseTo(beside(5, 4).x);

    const pickup = numberRollAt([step([{ reportId: 'pickUpRoll', playerId: 'p2', roll: 6 }])], 1, state);
    expect(pickup?.rolls).toEqual([[6]]);
    expect(pickup?.x).toBeCloseTo(beside(18, 10).x);

    const injury = numberRollAt([step([{
      reportId: 'injury',
      playerId: 'p1',
      defenderId: 'p2',
      armorRoll: [3, 4],
      injuryRoll: [5, 1],
    }])], 1, state);
    expect(injury?.rolls).toEqual([[3, 4], [5, 1]]);
    expect(injury?.injury).toEqual([false, true]);
    expect(injury?.playerId).toBe('p2');

    const twin = numberRollAt([step([
      { reportId: 'injury', defenderId: 'p2', armorRoll: [3, 4], injuryRoll: [5, 1], skipInjuryParts: 'NONE' },
      { reportId: 'injury', defenderId: 'p2', armorRoll: [3, 4], injuryRoll: [5, 1], skipInjuryParts: 'CAS' },
    ])], 1, state);
    expect(twin?.rolls).toEqual([[3, 4], [5, 1]]);
    expect(twin?.injury).toEqual([false, true]);
    expect(injury?.x).toBeCloseTo(beside(18, 10).x);
  });

  it('enchaîne la régénération après la blessure, et la garde pendant la suite', () => {
    const commands = [
      step([{ reportId: 'injury', defenderId: 'p2', armorRoll: [2, 2], injuryRoll: [6, 6] }]),
      step([{ reportId: 'regenerationRoll', playerId: 'p2', roll: 4, successful: true }]),
      step([{ reportId: 'skillUse', playerId: 'p2' }]),
    ];
    const state = game();
    expect(numberRollAt(commands, 2, state)?.rolls).toEqual([[4]]);
    expect(numberRollAt(commands, 3, state)?.rolls).toEqual([[4]]);
    expect(numberRollAt(commands, 3, state)?.injury).toBeUndefined();
  });

  it('laisse l\'armure visible quand l\'apothicaire refuse, et montre le D6 de séquelle', () => {
    const state = game();
    const injury = step([{ reportId: 'injury', defenderId: 'p1', armorRoll: [1, 1], injuryRoll: [4, 4] }]);
    expect(numberRollAt([
      injury,
      step([{ reportId: 'apothecaryRoll', playerId: 'p1', casualtyRoll: [] }]),
    ], 2, state)?.rolls).toEqual([[1, 1], [4, 4]]);

    const treated = numberRollAt([step([{
      reportId: 'apothecaryRoll',
      playerId: 'p1',
      casualtyRoll: [14, 3],
    }])], 1, state);
    expect(treated?.rolls).toEqual([[3]]);
    expect(treated?.x).toBeCloseTo(beside(5, 4).x);
  });

  it('pose les jets d\'équipe sur la moitié concernée, et le casse-croûte des deux côtés au centre', () => {
    const state = game();
    const chef = numberRollAt([step([{
      reportId: 'masterChefRoll',
      teamId: 'home',
      masterChefRoll: [4, 5, 2],
    }])], 1, state);
    expect(chef?.rolls).toEqual([[4, 5], [2]]);
    expect(chef?.x).toBeCloseTo(squareToWorld(3, 7).x);
    expect(chef?.z).toBeCloseTo(squareToWorld(3, 7).z);

    const rookies = numberRollAt([step([{
      reportId: 'riotousRookies',
      teamId: 'away',
      riotousRoll: [1, 3],
    }])], 1, state);
    expect(rookies?.rolls).toEqual([[1, 3]]);
    expect(rookies?.x).toBeCloseTo(squareToWorld(22, 7).x);

    const blitz = numberRollAt([step([{ reportId: 'blitzRoll', teamId: 'away', roll: 2 }])], 1, state);
    expect(blitz?.rolls).toEqual([[2]]);
    expect(blitz?.x).toBeCloseTo(squareToWorld(22, 7).x);

    const snack = numberRollAt([step([{ reportId: 'kickoffDodgySnack', rollHome: 6, rollAway: 1 }])], 1, state);
    expect(snack?.rolls).toEqual([[6, 1]]);
    expect(snack?.x).toBe(0);
    expect(snack?.z).toBe(0);

    const ref = numberRollAt([step([{ reportId: 'kickoffOfficiousRef', rollHome: 3, rollAway: 5 }])], 1, state);
    expect(ref?.rolls).toEqual([[3, 5]]);
    expect(ref?.x).toBe(0);
  });

  it('lit les champs qui ne s\'appellent pas roll', () => {
    const state = game();
    const direction = numberRollAt([step([{ reportId: 'puntDirectionRoll', playerId: 'p3', directionRoll: 4 }])], 1, state);
    expect(direction?.rolls).toEqual([[4]]);
    expect(direction?.x).toBeCloseTo(beside(23, 2).x);
    const distance = numberRollAt([step([{ reportId: 'puntDistanceRoll', roll: 5 }])], 1, state);
    expect(distance?.rolls).toEqual([[5]]);
    expect(distance?.x).toBeCloseTo(beside(5, 4).x);
    expect(numberRollAt([step([{ reportId: 'kickTeamMateRoll', playerId: 'p1', rolls: [2, 6] }])], 1, state)?.rolls).toEqual([[2, 6]]);
    expect(numberRollAt([step([{ reportId: 'throwTeamMateRoll', playerId: 'p1', thrownPlayerId: 'p2', roll: 3 }])], 1, state)?.x)
      .toBeCloseTo(beside(5, 4).x);
    expect(numberRollAt([step([{ reportId: 'spellEffectRoll', playerId: 'p2', roll: 0, specialEffect: 'fireball' }])], 1, state)).toBeNull();
    expect(numberRollAt([step([{ reportId: 'decayRoll', playerId: 'p2', roll: 1 }])], 1, state)?.rolls).toEqual([[1]]);
  });

  it('s\'arrête quand la commande suivante n\'est plus le jet', () => {
    const commands = [
      step([{ reportId: 'standUpRoll', playerId: 'p1', roll: 4 }]),
      step([{ reportId: 'playerAction', playerId: 'p1' }]),
    ];
    expect(numberRollAt(commands, 1, game())?.rolls).toEqual([[4]]);
    expect(numberRollAt(commands, 2, game())).toBeNull();
  });
});
