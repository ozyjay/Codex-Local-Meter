import js from '@eslint/js';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import { defineConfig } from 'eslint/config';

export default defineConfig({
    files: ['src/**/*.ts'],
    extends: [js.configs.recommended, tsPlugin.configs['flat/recommended']],
    languageOptions: {
        parser: tsParser,
        parserOptions: {
            ecmaVersion: 2020,
            project: './tsconfig.json',
            tsconfigRootDir: import.meta.dirname,
        },
    },
    rules: {
        '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
        '@typescript-eslint/no-explicit-any': 'warn',
        '@typescript-eslint/explicit-function-return-type': 'off',
        '@typescript-eslint/no-floating-promises': 'error',
        'no-console': 'off',
    },
});
