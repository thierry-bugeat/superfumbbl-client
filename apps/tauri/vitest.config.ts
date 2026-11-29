import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/dev/spectate3d/**/*.test.ts'],
  },
});
