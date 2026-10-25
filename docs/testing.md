# Testing Guidelines for SoroCart Development

This document describes how to write and run tests for **every new feature** in the SoroCart codebase. It is referenced from the branching strategy and should be kept up‑to‑date.

---

## General Principles
- **Test‑driven development** is encouraged. Write the failing test first, then implement the feature to make it pass.
- Tests must run on the CI pipeline (GitHub Actions) and **must pass** before a PR can be merged.
- Use **Jest** as the test runner and **React Testing Library** for UI components.
- Keep tests fast; avoid real network calls. Mock external services (e.g., Stellar SDK, Prisma) when needed.

---

## Project Test Setup
The repository already includes the following dev dependencies in `package.json`:
```json
"devDependencies": {
  "jest": "^29.0.0",
  "@testing-library/react": "^14.0.0",
  "@testing-library/jest-dom": "^6.0.0",
  "ts-jest": "^29.0.0",
  "babel-jest": "^29.0.0"
}
```
Add a `jest.config.js` at the project root:
```js
module.exports = {
  testEnvironment: 'jsdom',
  transform: { '^.+\\.[tj]sx?$': 'ts-jest' },
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
};
```
Create `jest.setup.js`:
```js
import '@testing-library/jest-dom';
```
Run tests locally with:
```
npm test
```
---

## Example: Testing the Drag‑and‑Drop Canvas
### Passing Test
```tsx
// src/components/builder/__tests__/Canvas.test.tsx
import { render, screen } from '@testing-library/react';
import { Canvas } from '@/components/builder/Canvas';
import { useStoreLayout } from '@/hooks/useStoreLayout';

jest.mock('@/hooks/useStoreLayout', () => ({
  useStoreLayout: jest.fn().mockReturnValue({
    components: [{ id: '1', type: 'HERO', props: { title: 'Test Store' }, position: 0 }],
    setComponents: jest.fn(),
    theme: { primaryColor: '#ff0000', backgroundColor: '#fff', textColor: '#000', fontFamily: 'Inter' },
    setTheme: jest.fn(),
    saveStore: jest.fn(),
    isLoading: false,
  }),
}));

test('renders hero component with title', () => {
  render(<Canvas publicKey="GABC123" />);
  expect(screen.getByText('Test Store')).toBeInTheDocument();
});
```
**Why it passes:** The mocked layout contains a HERO component whose title is `Test Store`. The component renders that title, satisfying the assertion.

### Failing Test (shows a bug)
```tsx
test('renders hero component with title', () => {
  render(<Canvas publicKey="GABC123" />);
  expect(screen.getByText('Wrong Title')).toBeInTheDocument();
});
```
**Why it fails:** The canvas renders `Test Store`, not `Wrong Title`. The failing test highlights the mismatch, prompting a fix.
---

## Example: Testing the Theme Editor
### Passing Test
```tsx
import { render, fireEvent } from '@testing-library/react';
import { ThemeEditor } from '@/components/builder/ThemeEditor';

const mockSave = jest.fn();

test('calls saveTheme when primary color changes', () => {
  const theme = { primaryColor: '#000000', backgroundColor: '#fff', textColor: '#000', fontFamily: 'Inter' };
  const { getByLabelText } = render(
    <ThemeEditor theme={theme} setTheme={() => {}} saveTheme={mockSave} />,
  );
  const input = getByLabelText('Primary Color') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '#ff0000' } });
  expect(mockSave).toHaveBeenCalled();
});
```
### Failing Test (detects regression)
```tsx
test('does not call saveTheme when color unchanged', () => {
  const theme = { primaryColor: '#000000', backgroundColor: '#fff', textColor: '#000', fontFamily: 'Inter' };
  const { getByLabelText } = render(
    <ThemeEditor theme={theme} setTheme={() => {}} saveTheme={mockSave} />,
  );
  const input = getByLabelText('Primary Color') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '#000000' } });
  expect(mockSave).not.toHaveBeenCalled(); // currently fails because implementation always calls saveTheme
});
```
---

## Example: Testing API Endpoints (Layout Persistence)
```ts
// src/app/api/store/layout/route.test.ts
import { GET, POST } from '@/app/api/store/layout/route';
import { createRequest } from 'node-mocks-http';
import { prisma } from '@/lib/db/prisma';

jest.mock('@/lib/db/prisma', () => ({
  user: { upsert: jest.fn() },
  store: { upsert: jest.fn(), findFirst: jest.fn() },
}));

test('GET returns empty layout for unknown user', async () => {
  (prisma.store.findFirst as jest.Mock).mockResolvedValue(null);
  const req = createRequest({ method: 'GET', url: '/api/store/layout?publicKey=GABC' });
  const res = await GET(req);
  const json = await res.json();
  expect(json.layout).toEqual([]);
});
```
A failing counterpart would mock `findFirst` to return a layout but assert an empty array, causing the test to fail and surface an issue.
---

## How to Run the Full Test Suite
```bash
npm test                # runs Jest in watch mode locally
npm run test:ci        # runs once (used in CI)
```
Add the following scripts to `package.json` if they are missing:
```json
"scripts": {
  "test": "jest",
  "test:ci": "jest --runInBand"
}
```
---

## Checklist for Feature Branches
- [ ] Added/updated unit tests for new components or hooks.
- [ ] Added/updated integration tests for API routes.
- [ ] All tests pass locally (`npm test`).
- [ ] CI pipeline runs the tests and reports success.
- [ ] Documented test cases (both passing and intentionally failing examples) in this file.

Following this guide ensures every new feature is well‑tested, reducing regressions and keeping the codebase reliable.
