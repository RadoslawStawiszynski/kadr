import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'target', 'src/wasm', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { setTimeout: 'readonly', console: 'readonly', performance: 'readonly', process: 'readonly', document: 'readonly', window: 'readonly' } },
    rules: { '@typescript-eslint/no-non-null-assertion': 'off', 'no-undef': 'off' },
  },
);
