import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NumberDice } from '@fumbbl40k/ffb-pitch3d';

/** Mêmes durées que `d6.ts` : le lancer, puis la pose avant le jet suivant. */
const ROLL_MS = 700;
const HOLD_MS = 600;

const hadDocument = 'document' in globalThis;

beforeAll(() => {
  const canvas = () => ({
    width: 128,
    height: 128,
    getContext: () => null,
  });
  Object.assign(globalThis, {
    document: {
      createElement: (tag: string) => (tag === 'canvas' ? canvas() : { style: {} }),
    },
  });
});

afterAll(() => {
  if (!hadDocument) delete (globalThis as { document?: unknown }).document;
});

function results(dice: NumberDice): number[] {
  return dice.group.children.flatMap((spot) => spot.children
    .map((die) => die.userData.result)
    .filter((value): value is number => typeof value === 'number'));
}

describe('relance d\'un dé', () => {
  it('part après la pose du premier jet et les 600 ms', () => {
    const dice = new NumberDice({ add() {} } as never);
    const start = 1_000;
    dice.show({ key: 'rate', x: 3, z: 4, rolls: [[2]] });
    dice.tick(start);
    dice.show({ key: 'relance', x: 3, z: 4, rolls: [[6]] });
    dice.show({ key: 'relance', x: 3, z: 4, rolls: [[6]] });

    dice.tick(start + ROLL_MS - 1);
    expect(results(dice)).toEqual([2]);
    expect(dice.group.children).toHaveLength(1);

    dice.tick(start + ROLL_MS);
    dice.tick(start + ROLL_MS + HOLD_MS - 1);
    expect(results(dice)).toEqual([2]);

    dice.tick(start + ROLL_MS + HOLD_MS);
    expect(results(dice)).toEqual([6]);
    expect(dice.group.children).toHaveLength(1);
  });

  it('part tout de suite si le premier jet a déjà disparu', () => {
    const dice = new NumberDice({ add() {} } as never);
    dice.show({ key: 'rate', x: 3, z: 4, rolls: [[2]] });
    dice.tick(1_000);
    dice.tick(1_000 + ROLL_MS);
    dice.tick(1_000 + ROLL_MS + HOLD_MS);
    expect(results(dice)).toEqual([]);
    dice.show({ key: 'relance', x: 3, z: 4, rolls: [[6]] });
    dice.tick(3_000);
    expect(results(dice)).toEqual([6]);
  });

  it('laisse un autre jet, ailleurs, partir tout de suite', () => {
    const dice = new NumberDice({ add() {} } as never);
    dice.show({ key: 'ici', x: 1, z: 1, rolls: [[3]] });
    dice.tick(1_000);
    dice.show({ key: 'ailleurs', x: 8, z: 1, rolls: [[5]] });
    dice.tick(1_050);
    expect(results(dice).sort()).toEqual([3, 5]);
    expect(dice.group.children).toHaveLength(2);
  });

  it('donne l\'heure de lecture du dé encore affiché', () => {
    const dice = new NumberDice({ add() {} } as never);
    const start = 1_000;
    expect(dice.resultReadAt(start)).toBeNull();
    dice.show({ key: 'rush', x: 1, z: 1, rolls: [[4]] });
    dice.tick(start);
    expect(dice.resultReadAt(start + 200)).toBe(start + ROLL_MS + HOLD_MS);
    dice.tick(start + ROLL_MS);
    expect(dice.resultReadAt(start + ROLL_MS)).toBe(start + ROLL_MS + HOLD_MS);
    dice.tick(start + ROLL_MS + HOLD_MS);
    expect(dice.resultReadAt(start + ROLL_MS + HOLD_MS)).toBeNull();
  });
});
