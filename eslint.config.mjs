import { defineConfig, globalIgnores } from 'eslint/config';
import coreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypeScript from 'eslint-config-next/typescript';

export default defineConfig([
  ...coreWebVitals,
  ...nextTypeScript,
  {
    // Preserve the previous hook lint baseline while the compiler is disabled.
    // Enabling these new diagnostics requires a separate effect and ref review.
    rules: {
      'react-hooks/immutability': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  globalIgnores(['.next-e2e/**']),
]);
