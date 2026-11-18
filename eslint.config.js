import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // The pack-rewrite golden files are sample game files (input and POC output), not source code.
  { ignores: ['dist', 'coverage', 'node_modules', '.specify', '.claude', 'src/**/__tests__/fixtures/pack-rewrites/**'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      // Express identifies error handlers by arity, so unused `_next` params are required.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  { files: ['eslint.config.js'], ...tseslint.configs.disableTypeChecked },
);
