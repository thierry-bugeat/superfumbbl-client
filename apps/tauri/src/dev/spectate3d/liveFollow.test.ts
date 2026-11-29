import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLiveFollow, LIVE_CATCHUP_LIMIT, STEP_MS } from './liveFollow';

afterEach(() => { vi.useRealTimers(); });

describe('suivi du direct', () => {
  it('espace une rafale d\'un pas de marche', async () => {
    vi.useFakeTimers();
    let behind = 5;
    const steps: number[] = [];
    const follow = createLiveFollow({
      behind: () => behind,
      stepForward: async () => {
        steps.push(performance.now());
        behind -= 1;
      },
      jumpToLatest: async () => { behind = 0; },
      isPlaying: () => false,
      seedUpcomingStep: () => {},
    });
    follow.start();
    await vi.runAllTimersAsync();
    expect(steps).toHaveLength(5);
    for (let i = 1; i < steps.length; i += 1) {
      expect(steps[i]! - steps[i - 1]!).toBe(STEP_MS);
    }
  });

  it('saute à la dernière commande quand le retard dépasse la limite', async () => {
    vi.useFakeTimers();
    let behind = LIVE_CATCHUP_LIMIT + 1;
    let steps = 0;
    let jumps = 0;
    const follow = createLiveFollow({
      behind: () => behind,
      stepForward: async () => { steps += 1; behind -= 1; },
      jumpToLatest: async () => { jumps += 1; behind = 0; },
      isPlaying: () => false,
      seedUpcomingStep: () => {},
    });
    follow.start();
    await vi.runAllTimersAsync();
    expect(jumps).toBe(1);
    expect(steps).toBe(0);
  });

  it('s\'arrête à la commande en cours si la lecture manuelle reprend', async () => {
    vi.useFakeTimers();
    let behind = 5;
    let playing = false;
    let steps = 0;
    const follow = createLiveFollow({
      behind: () => behind,
      stepForward: async () => {
        steps += 1;
        behind -= 1;
        if (steps === 2) playing = true;
      },
      jumpToLatest: async () => { behind = 0; },
      isPlaying: () => playing,
      seedUpcomingStep: () => {},
    });
    follow.start();
    await vi.runAllTimersAsync();
    expect(steps).toBe(2);
    expect(behind).toBe(3);
  });
});
