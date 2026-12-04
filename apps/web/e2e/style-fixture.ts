// Helpers for the visual style preference (ADR-0100, M8 9a; Professional added by ADR-0113). `withStyle` seeds the `tonnage.ui` store before the app
// loads, exactly as a returning user's saved preference would be, so the first paint already carries `data-style`.
import { expect, type Locator, type Page } from '@playwright/test';

export type Style = 'drafting' | 'instrument' | 'workshop' | 'professional';
export const STYLES: readonly Style[] = ['drafting', 'instrument', 'workshop', 'professional'];

/** Call before `page.goto`: the next page loads in `style` (and `theme`, when given). Later reloads keep the app's own saved value. */
export async function withStyle(page: Page, style: Style, theme?: 'light' | 'dark'): Promise<void> {
  await page.addInitScript(
    ([s, t]) => {
      // Seed once per tab, so a reload after the user changes the style in Settings is not overwritten.
      if (sessionStorage.getItem('e2e-style-seeded')) return;
      sessionStorage.setItem('e2e-style-seeded', '1');
      let saved: { state?: Record<string, unknown>; version?: number };
      try {
        saved = JSON.parse(localStorage.getItem('tonnage.ui') ?? '{}') ?? {};
      } catch {
        saved = {};
      }
      saved.state = { ...(saved.state ?? {}), style: s, ...(t ? { theme: t } : {}) };
      saved.version = 1;
      localStorage.setItem('tonnage.ui', JSON.stringify(saved));
    },
    [style, theme ?? ''] as const,
  );
}

export async function expectStyle(page: Page, style: Style): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('data-style', style);
}

/** Choose a style in Settings → Appearance (a radio card per style since ADR-0113). Settings must be open. */
export async function chooseStyle(page: Page, name: string): Promise<void> {
  await page.getByRole('group', { name: 'Style' }).getByRole('radio', { name, exact: true }).check();
}

/** The checked radio of the Style picker in Settings; its value is the style id. */
export function checkedStyle(page: Page): Locator {
  return page.getByRole('group', { name: 'Style' }).getByRole('radio', { checked: true });
}
