import AxeBuilder from '@axe-core/playwright';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Where a scan runs. An exception only applies on the kinds of page it lists. */
export type ScanPage = 'builder' | 'storefront' | 'preview';

/** One known failing element: a CSS selector the element matches, plus its exact text when the selector alone is too broad. */
export interface KnownElement {
  selector: string;
  text?: string | RegExp;
}

/**
 * A known, reported accessibility failure.
 * - `document`: a page-level rule (e.g. meta-viewport). The rule is disabled on the listed pages.
 * - `element`: only nodes matching `element` are accepted for `rule` on the listed pages; any other
 *   node failing the same rule still fails the scan.
 */
export type A11yException = {
  id: string;
  rule: string;
  pages: ScanPage[];
  reason: string;
  fix: string;
} & ({ scope: 'document' } | { scope: 'element'; element: KnownElement });

export interface AxeNode {
  target: unknown[];
  html: string;
}

export interface AxeViolation {
  id: string;
  impact?: string | null;
  help: string;
  nodes: AxeNode[];
}

/** One readable line per violation: rule id, impact, summary and the offending nodes' selectors and markup. */
export function formatViolations(violations: AxeViolation[]): string[] {
  return violations.map((v) => {
    const targets = v.nodes
      .map((n) => `${n.target.map(String).join(' >> ')} ${n.html.replace(/\s+/g, ' ').slice(0, 100)}`)
      .join(' | ');
    return `${v.id} [${v.impact ?? 'unknown'}] ${v.help}: ${targets}`;
  });
}

const textPattern = (text: string | RegExp | undefined): { source: string; flags: string; exact: boolean } | null =>
  text === undefined ? null : typeof text === 'string' ? { source: text, flags: '', exact: true } : { source: text.source, flags: text.flags, exact: false };

/** True when the node axe reported is exactly an element described by `element` (selector and text). */
export async function nodeIs(page: Page, node: AxeNode, element: KnownElement): Promise<boolean> {
  // Our pages have no iframes or shadow roots, so a target is one selector string.
  if (node.target.length !== 1 || typeof node.target[0] !== 'string') return false;
  return page.evaluate(
    ([target, selector, text]) => {
      const el = document.querySelector(target);
      if (!el || !el.matches(selector)) return false;
      if (!text) return true;
      const content = (el.textContent ?? '').trim();
      return text.exact ? content === text.source : new RegExp(text.source, text.flags).test(content);
    },
    [node.target[0], element.selector, textPattern(element.text)] as const,
  );
}

async function analyze(page: Page, configure: (b: AxeBuilder) => AxeBuilder): Promise<AxeViolation[]> {
  const results = await configure(new AxeBuilder({ page })).analyze();
  if (results.violations.length > 0) {
    await test.info().attach('axe-violations.json', { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  }
  return results.violations;
}

/** WCAG 2.1 A/AA violations left after removing the known exceptions that apply to this kind of page. */
export async function unexpectedViolations(page: Page, kind: ScanPage, exceptions: A11yException[]): Promise<AxeViolation[]> {
  const applicable = exceptions.filter((e) => e.pages.includes(kind));
  const disabled = applicable.filter((e) => e.scope === 'document').map((e) => e.rule);
  const violations = await analyze(page, (b) => {
    const tagged = b.withTags(WCAG_TAGS);
    return disabled.length > 0 ? tagged.disableRules(disabled) : tagged;
  });
  const remaining: AxeViolation[] = [];
  for (const v of violations) {
    const known = applicable.flatMap((e) => (e.scope === 'element' && e.rule === v.id ? [e.element] : []));
    const nodes: AxeNode[] = [];
    for (const node of v.nodes) {
      let accepted = false;
      for (const element of known) if (!accepted && (await nodeIs(page, node, element))) accepted = true;
      if (!accepted) nodes.push(node);
    }
    if (nodes.length > 0) remaining.push({ ...v, nodes });
  }
  return remaining;
}

/**
 * Stale-exception check: scans with only the exceptions' rules and no filtering, and returns the ids
 * of exceptions that no longer find anything (fixed in the app, so they should be removed).
 */
export async function staleExceptions(page: Page, exceptions: A11yException[]): Promise<string[]> {
  const rules = exceptions.map((e) => e.rule).filter((r, i, all) => all.indexOf(r) === i);
  const violations = await analyze(page, (b) => b.withRules(rules));
  const stale: string[] = [];
  for (const e of exceptions) {
    const v = violations.find((x) => x.id === e.rule);
    let found = false;
    if (v && e.scope === 'document') found = true;
    if (v && e.scope === 'element') {
      for (const node of v.nodes) if (!found && (await nodeIs(page, node, e.element))) found = true;
    }
    if (!found) stale.push(`${e.id} (${e.rule}${e.scope === 'element' ? ` on ${e.element.selector}` : ''}) no longer fails: remove it from KNOWN_EXCEPTIONS`);
  }
  return stale;
}
