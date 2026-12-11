import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    coverage: {
      provider: "v8",
      // КТ-1 / Часть 2 п.5: покрытие бизнес-логики сервиса подписок
      include: ["src/server/**/*.ts"],
      exclude: ["src/server/index.ts", "src/server/env.ts"],
      thresholds: {
        statements: 90,
        branches: 80,
        functions: 90,
        lines: 90,
      },
    },
  },
});
