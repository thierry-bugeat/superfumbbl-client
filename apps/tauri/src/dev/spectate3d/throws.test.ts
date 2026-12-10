import { describe, expect, it } from 'vitest';
import type { ReplayCommand } from '../../game/replay/replayController';
import { kickLoft, throwCue } from './throws';

function command(animation: Record<string, unknown> | null, reports: Record<string, unknown>[] = []): ReplayCommand {
  return { animation, reportList: { reports } } as unknown as ReplayCommand;
}

describe('vol du ballon', () => {
  it('fait partir le coup d\'envoi du botteur, puis rebondir vers la case du modèle', () => {
    const cue = throwCue(command(
      { animationType: 'kick', startCoordinate: [2, 7], endCoordinate: [13, 8] },
    ), { ballAfter: [16, 8] });
    expect(cue).toEqual({
      kind: 'kick',
      from: [2, 7],
      to: [13, 8],
      then: [[14, 8], [15, 8], [16, 8]],
    });
    expect(kickLoft()).toBeGreaterThan(1);
  });

  it('borne les rebonds du coup d\'envoi à six cases', () => {
    const cue = throwCue(command(
      { animationType: 'kick', startCoordinate: [1, 7], endCoordinate: [8, 7] },
    ), { ballAfter: [20, 7] });
    expect(cue?.kind).toBe('kick');
    if (cue?.kind !== 'kick') return;
    expect(cue.then).toEqual([[9, 7], [10, 7], [11, 7], [12, 7], [13, 7], [14, 7]]);
  });

  it('garde le ballon hors de la case d\'arrivée tant que le coup d\'envoi n\'est pas botté', () => {
    const cue = throwCue(command(null, [{
      reportId: 'kickoffScatter',
      scatterDirection: 'East',
      rollScatterDistance: 4,
    }]), { ballBefore: null, ballAfter: [18, 7] });
    expect(cue).toEqual({ kind: 'hold', at: null });
  });

  it('rebondit une dispersion, même d\'une seule case', () => {
    const cue = throwCue(command(null, [{
      reportId: 'scatterBall',
      directionArray: ['NORTHEAST'],
    }]), { ballAfter: [8, 5] });
    expect(cue).toEqual({ kind: 'bounce', path: [[7, 6], [8, 5]] });
  });

  it('rebondit la remise en jeu case par case', () => {
    const cue = throwCue(command(
      { animationType: 'pass', startCoordinate: [0, 7], endCoordinate: [3, 7] },
      [{ reportId: 'throwIn' }],
    ));
    expect(cue).toEqual({ kind: 'bounce', path: [[0, 7], [1, 7], [2, 7], [3, 7]] });
  });

  it('hausse le punt, et laisse une passe à hauteur normale', () => {
    const punt = throwCue(command(
      { animationType: 'pass', startCoordinate: [6, 7], endCoordinate: [12, 7] },
      [{ reportId: 'puntDistanceRoll', roll: 6 }],
    ));
    const pass = throwCue(command(
      { animationType: 'pass', startCoordinate: [6, 7], endCoordinate: [12, 7] },
      [{ reportId: 'passRoll', roll: 4 }],
    ));
    expect(punt).toMatchObject({ kind: 'pass', loft: 1.45, then: [] });
    expect(pass).toMatchObject({ kind: 'pass', loft: 1, then: [] });
  });

  it('lance la pierre depuis le public, et le tonneau depuis le joueur', () => {
    const rock = throwCue(command({ animationType: 'throwARock', endCoordinate: [4, 2] }));
    expect(rock).toEqual({ kind: 'rock', from: [4, -2], to: [4, 2] });
    const keg = throwCue(command({
      animationType: 'throwKeg',
      startCoordinate: [10, 8],
      endCoordinate: [14, 6],
    }));
    expect(keg).toEqual({ kind: 'keg', from: [10, 8], to: [14, 6] });
  });
});
