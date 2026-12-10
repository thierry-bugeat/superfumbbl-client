import { describe, expect, it } from 'vitest';
import type { ReplayCommand } from '../../game/replay/replayController';
import { KickoffReveal } from './kickoffReveal';
import type { Square } from './throws';

function command(
  animation: Record<string, unknown> | null,
  reports: Record<string, unknown>[] = [],
  ball?: Square,
): ReplayCommand {
  const modelChangeList = ball
    ? { modelChangeArray: [{ modelChangeId: 'fieldModelSetBallCoordinate', modelChangeValue: ball }] }
    : undefined;
  return { animation, reportList: { reports }, modelChangeList } as unknown as ReplayCommand;
}

function kickoff(): ReplayCommand[] {
  const mode = command(null, []);
  mode.modelChangeList = {
    modelChangeArray: [{ modelChangeId: 'gameSetTurnMode', modelChangeValue: 'regular' }],
  };
  return [
    command(null, [{ reportId: 'kickoffScatter', scatterDirection: 'East', rollScatterDistance: 4 }], [16, 8]),
    command(null, [{ reportId: 'scatterBall', directionArray: ['EAST'] }], [17, 8]),
    mode,
    command({ animationType: 'kick', startCoordinate: [2, 7], endCoordinate: [13, 8] }, [], [17, 8]),
  ];
}

describe('coup d\'envoi', () => {
  it('fait partir l\'arc dès la dispersion, avant que le drive commence', () => {
    const reveal = new KickoffReveal();
    const commands = kickoff();

    const cue = reveal.cue(commands, 0, { ballBefore: null, ballAfter: [16, 8] }, false);
    expect(reveal.takeKickSound()).toBe('early');
    expect(cue).toEqual({
      kind: 'kick',
      from: [2, 7],
      to: [13, 8],
      then: [[14, 8], [15, 8], [16, 8], [17, 8]],
    });
    expect(reveal.hidingBall()).toBe(false);

    expect(reveal.cue(commands, 1, { ballBefore: [16, 8], ballAfter: [17, 8] }, false)).toBeNull();
    expect(reveal.cue(commands, 2, { ballAfter: [17, 8] }, false)).toBeNull();
    expect(reveal.cue(commands, 3, { ballAfter: [17, 8] }, false)).toBeNull();
    expect(reveal.takeKickSound()).toBe('skip');
  });

  it('masque le ballon et ne rebondit pas tant que le botté n\'est pas connu', () => {
    const reveal = new KickoffReveal();
    const commands = [
      command(null, [{ reportId: 'kickoffScatter' }], [16, 8]),
      command(null, [{ reportId: 'scatterBall', directionArray: ['EAST'] }], [17, 8]),
    ];
    expect(reveal.cue(commands, 0, { ballBefore: null, ballAfter: [16, 8] }, false)).toEqual({ kind: 'hold', at: null });
    expect(reveal.hidingBall()).toBe(true);
    expect(reveal.cue(commands, 1, { ballBefore: [16, 8], ballAfter: [17, 8] }, false)).toEqual({ kind: 'hold', at: null });

    commands.push(command({ animationType: 'kick', startCoordinate: [2, 7], endCoordinate: [13, 8] }, [], [17, 8]));
    expect(reveal.cue(commands, 2, { ballAfter: [17, 8] }, false)).toEqual({
      kind: 'kick',
      from: [2, 7],
      to: [13, 8],
      then: [[14, 8], [15, 8], [16, 8], [17, 8]],
    });
    expect(reveal.takeKickSound()).toBe('none');
  });

  it('rebondit encore une dispersion qui n\'appartient pas au coup d\'envoi', () => {
    const reveal = new KickoffReveal();
    const commands = kickoff();
    reveal.cue(commands, 0, { ballBefore: null, ballAfter: [16, 8] }, false);
    reveal.cue(commands, 1, { ballAfter: [17, 8] }, false);
    reveal.cue(commands, 2, { ballAfter: [17, 8] }, false);
    reveal.cue(commands, 3, { ballAfter: [17, 8] }, false);
    const later = command(null, [{ reportId: 'scatterBall', directionArray: ['NORTHEAST'] }], [8, 5]);
    commands.push(later);
    expect(reveal.cue(commands, 4, { ballAfter: [8, 5] }, false)).toEqual({
      kind: 'bounce',
      path: [[7, 6], [8, 5]],
    });
  });

  it('ne relance pas l\'arc quand on tombe au milieu du coup d\'envoi', () => {
    const reveal = new KickoffReveal();
    const commands = kickoff();
    expect(reveal.cue(commands, 1, { ballAfter: [17, 8] }, true)).toEqual({ kind: 'hold', at: null });
    expect(reveal.cue(commands, 2, { ballAfter: [17, 8] }, false)?.kind).toBe('kick');
  });
});
