import { gaianPreviewEnabled } from '../preview';

const configured = {
  GAIAN_QR_PREVIEW: '1',
  NEXTAUTH_URL: 'http://localhost:3100',
  DATABASE_URL: 'postgresql://test-db/sorocart_test?schema=public',
};

test('allows the simulation on the isolated local test app', () => {
  expect(gaianPreviewEnabled(configured)).toBe(true);
});

test.each([
  { GAIAN_QR_PREVIEW: undefined },
  { NEXTAUTH_URL: 'https://sorocart.example.com' },
  { DATABASE_URL: 'postgresql://local-db/sorocart' },
  { DATABASE_URL: 'invalid' },
])('keeps the simulation unavailable outside its local opt-in environment (%j)', (env) => {
  expect(gaianPreviewEnabled({ ...configured, ...env })).toBe(false);
});
