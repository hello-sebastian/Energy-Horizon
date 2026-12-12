import { defineConfig } from "vitest/config";

/**
 * Verification-only Vitest config for the issue #80 benchmark
 * (`update-skip.bench.ts` in this bug directory). The bench is deliberately
 * NOT named `*.test.ts` / `*.spec.ts`, so the repo's default Vitest include
 * never picks it up and `npm test` stays unaffected. Run it with:
 *
 *   TZ=UTC npx vitest run --config .specify/bugs/update-skip-reserialization/vitest.bench.config.ts
 */
export default defineConfig({
  test: {
    include: [".specify/bugs/update-skip-reserialization/*.bench.ts"],
    testTimeout: 120000
  }
});
