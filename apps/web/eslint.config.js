import config from '@hometwin/eslint-config';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default [
  ...config,
  { ignores: ['dist/**', 'playwright-report/**', 'test-results/**'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.strict.rules,
    },
  },
  {
    // React Three Fiber: mutating three.js objects inside useFrame is the idiomatic, per-frame
    // escape hatch from React rendering; the compiler's immutability rule cannot model it.
    files: ['src/features/viewer/**/*.tsx', 'src/features/editor/Scene3D.tsx'],
    rules: { 'react-hooks/immutability': 'off' },
  },
];
