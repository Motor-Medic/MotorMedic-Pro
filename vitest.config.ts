import {configDefaults, defineConfig} from 'vitest/config';

/**
 * .test.tsx specs that are node-side source audits, not renders.
 *
 * Both read files through `fileURLToPath(new URL(..., import.meta.url))`,
 * which only works on a file:// module URL, and ArtifactDisclaimer also
 * asserts the no-window branch of confirmArtifactExport. They stay on the
 * node project even though their extension is .tsx.
 */
const NODE_RUNTIME_TSX_TESTS = [
  'src/components/ArtifactDisclaimer.test.tsx',
  'src/components/McaVisualPass.sliceVS9.test.tsx',
];

export default defineConfig({
  test: {
    hookTimeout: 30000,
    testTimeout: 15000,
    projects: [
      {
        extends: true as const,
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
          exclude: [...configDefaults.exclude, ...NODE_RUNTIME_TSX_TESTS],
          setupFiles: ['./src/test/setup/loadEnv.ts', './src/test/setup/jsdomStorage.ts'],
        },
      },
      {
        extends: true as const,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.ts', ...NODE_RUNTIME_TSX_TESTS],
          setupFiles: ['./src/test/setup/loadEnv.ts'],
        },
      },
    ],
  },
});
