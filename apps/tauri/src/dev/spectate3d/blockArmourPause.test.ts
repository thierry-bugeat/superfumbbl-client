import { beforeAll, describe, expect, it } from 'vitest';
import { BlockDice, NumberDice, numberDiceWaitForBlock, type NumberDiceSpec } from '@fumbbl40k/ffb-pitch3d';

/** Durées de `dBlock.ts` et `d6.ts`. */
const BLOCK_ROLL_MS = 650;
const BLOCK_HOLD_MS = 600;
const NUMBER_ROLL_MS = 700;
const NUMBER_HOLD_MS = 600;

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

function scene(): never {
  return { add() {} } as never;
}

function faces(dice: NumberDice): number[] {
  return dice.group.children.flatMap((spot) => spot.children
    .map((die) => die.userData.result)
    .filter((value): value is number => typeof value === 'number'));
}

describe('blocage, puis armure, puis blessure', () => {
  it('laisse l\'armure partir après la pose du bloc et les 600 ms', () => {
    const block = new BlockDice(scene());
    const numbers = new NumberDice(scene());
    const queued: NumberDiceSpec[] = [];
    const armour: NumberDiceSpec = {
      key: 'blessure',
      x: 1,
      z: 2,
      rolls: [[4, 2], [1, 3]],
      injury: [false, true],
    };
    const offer = (now: number) => {
      if (numberDiceWaitForBlock(block, now)) {
        if (!queued.some((item) => item.key === armour.key)) queued.push(armour);
        return;
      }
      for (const spec of queued.splice(0)) numbers.show(spec);
      numbers.show(armour);
    };

    const start = 1_000;
    block.show({
      key: 'bloc',
      x: 0,
      z: 0,
      faces: [1, 1],
      color: 0x222222,
      chosen: null,
      awaitingChoice: false,
    });
    block.tick(start);
    offer(start + 220);
    expect(queued).toHaveLength(1);
    expect(faces(numbers)).toEqual([]);

    block.tick(start + BLOCK_ROLL_MS);
    offer(start + BLOCK_ROLL_MS + BLOCK_HOLD_MS - 1);
    expect(faces(numbers)).toEqual([]);

    const armourAt = start + BLOCK_ROLL_MS + BLOCK_HOLD_MS;
    block.tick(armourAt);
    offer(armourAt);
    numbers.tick(armourAt);
    expect(faces(numbers)).toEqual([4, 2]);

    numbers.tick(armourAt + NUMBER_ROLL_MS);
    numbers.tick(armourAt + NUMBER_ROLL_MS + NUMBER_HOLD_MS - 1);
    expect(faces(numbers)).toEqual([4, 2]);
    numbers.tick(armourAt + NUMBER_ROLL_MS + NUMBER_HOLD_MS);
    expect(faces(numbers)).toEqual([1, 3]);
  });

  it('attend aussi le choix d\'un dé', () => {
    const block = new BlockDice(scene());
    const start = 2_000;
    block.show({
      key: 'bloc',
      x: 0,
      z: 0,
      faces: [6, 1],
      color: 0x222222,
      chosen: null,
      awaitingChoice: true,
    });
    block.tick(start);
    block.tick(start + BLOCK_ROLL_MS);
    expect(numberDiceWaitForBlock(block, start + BLOCK_ROLL_MS + BLOCK_HOLD_MS)).toBe(true);

    block.show({
      key: 'bloc',
      x: 0,
      z: 0,
      faces: [6, 1],
      color: 0x222222,
      chosen: 0,
      awaitingChoice: false,
    });
    const choiceAt = start + BLOCK_ROLL_MS + 40;
    block.tick(choiceAt);
    expect(numberDiceWaitForBlock(block, choiceAt + BLOCK_HOLD_MS - 1)).toBe(true);
    expect(numberDiceWaitForBlock(block, choiceAt + BLOCK_HOLD_MS)).toBe(false);
  });
});
