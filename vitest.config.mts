import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    // TypeORM keeps entity metadata in a global store; one fork per file keeps runs independent.
    pool: 'forks',
  },
});
