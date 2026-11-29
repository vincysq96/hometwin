import config from '@hometwin/eslint-config';

export default [
  ...config,
  {
    // The core must stay framework-free (ADR 0009).
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: ['react', 'react-*', 'three', 'three/*', '@react-three/*', 'zustand'] },
      ],
    },
  },
];
