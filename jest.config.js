const nextJest = require('next/jest');

const createJestConfig = nextJest({ dir: './' });

/** @type {import('jest').Config} */
const customConfig = {
  // jsdom by default; API route tests opt into Node with a
  // `@jest-environment node` docblock at the top of the file.
  testEnvironment: 'jest-environment-jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
  testPathIgnorePatterns: ['/node_modules/', '/.next/'],
};

// The locked Stellar SDK uses ESM crypto dependencies. Exercise real signature
// verification in Node tests rather than mocking the cryptographic boundary.
module.exports = async () => {
  const config = await createJestConfig(customConfig)();
  config.transformIgnorePatterns = config.transformIgnorePatterns.map((pattern) =>
    pattern.replace(
      /^\/node_modules\//,
      '/node_modules/(?!(?:@stellar/stellar-sdk|@noble|uint8array-extras|@exodus/bytes)/)',
    ),
  );
  return config;
};
