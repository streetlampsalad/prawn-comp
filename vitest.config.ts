import { configDefaults, defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    environment: 'node',
    // Agent worktrees live inside the main checkout; each runs its own tests.
    exclude: [...configDefaults.exclude, '.claude/**'],
    coverage: {
      provider: 'v8',
      // Only the modules that are meant to be unit tested. Files with no test still
      // count, as 0%.
      include: ['src/lib/{competition,auth,gemini,claude}/**/*.ts'],
      exclude: ['src/lib/gemini/adapter.ts', '**/*.test.ts'],
      reporter: ['text', 'text-summary'],
      // A floor set at the level when the gate was added. Raise it as coverage
      // grows; never lower it to get a change through.
      thresholds: {
        'src/lib/auth/**': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/lib/competition/**': { statements: 89, branches: 74, functions: 95, lines: 92 },
        'src/lib/claude/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
        'src/lib/gemini/**': { statements: 93, branches: 89, functions: 92, lines: 94 },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
