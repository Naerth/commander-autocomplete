import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        globals: true,
        include: ['src/**/*.test.ts'],
        coverage: {
            enabled: true,
            provider: 'v8',
            include: ['src/**/*.ts'],
            exclude: ['src/**/*.test.ts', 'src/**/*.d.ts', 'src/index.ts', 'src/types.ts'],
            reportsDirectory: 'coverage',
            reporter: ['text', 'html', 'json-summary'],
        },
    },
});
