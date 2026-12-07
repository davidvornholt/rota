import type * as playwright from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  dayLink,
  keyboardFocus,
  mainTab,
  routeServerCall,
  scan,
} from './pages.ts';
import { signInTo } from './sign-in.ts';

const blueOxfordShirt = /^Blue Oxford shirt/u;
const viewportFitCover = /viewport-fit=cover/u;

// The app's frame and the pages around the wardrobe: signing in, the shell
// on phones, dialogs and tooltips, settings, and the administrator's pages.

/**
 * Every unauthenticated route carries the status, the landing path, and the
 * heading that identify it, because a scan of the wrong page still passes.
 * The not-found path has to prove it reached the themed not-found page with
 * an HTTP 404.
 */
const routes = [
  {
    name: 'Set up access',
    path: '/join',
    landsOn: '/join',
    status: 200,
    heading: 'Your wardrobe starts here',
  },
  {
    name: 'Sign in',
    path: '/login',
    landsOn: '/login',
    status: 200,
    heading: 'Rota',
  },
  {
    name: 'Home (redirects to /login)',
    path: '/',
    landsOn: '/login',
    status: 200,
    heading: 'Rota',
  },
  {
    name: 'Not found',
    path: '/this-page-does-not-exist',
    landsOn: '/this-page-does-not-exist',
    status: 404,
    heading: 'Page not found',
  },
] as const;

for (const route of routes) {
  test(`${route.name} has no automated WCAG 2.2 AA violations`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const response = await page.goto(route.path);
    expect(response?.status()).toBe(route.status);
    expect(new URL(page.url()).pathname).toBe(route.landsOn);
    await expect(
      page.getByRole('heading', { level: 1, name: route.heading }),
    ).toBeVisible();
    // A page gets exactly one main landmark. Duplicate-landmark rules are
    // axe best-practice rather than WCAG, so the scan cannot see a second one.
    await expect(page.locator('main')).toHaveCount(1);
    await scan(page);
  });
}

// A recent iPhone: in portrait the rounded corners and home indicator take the
// bottom 34 px; in landscape the notch takes 59 px on one side.
const portrait = { width: 390, height: 844 } as const;
const landscape = { width: 844, height: 390 } as const;
const bottomInset = 34;
const notchInset = 59;
const safeBottom = portrait.height - bottomInset;
// The narrowest width WCAG reflow asks for, and a comfortable thumb target.
const narrowPhone = { width: 320, height: 640 } as const;
const minimumTarget = 44;
const tabNames = [
  'Today',
  'Wardrobe',
  'Outfits',
  'Laundry',
  'History',
  'Settings',
] as const;

const emulateRoundedPhone = async (
  page: playwright.Page,
  viewport: { readonly width: number; readonly height: number },
  insets: { readonly bottom?: number; readonly right?: number },
) => {
  await page.setViewportSize(viewport);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
};

/**
 * Focuses a control as the keyboard would. A tooltip opens only on visible
 * focus, which the browser shows for a programmatic focus when the last input
 * came from the keyboard rather than the pointer that signed in.
 */
const bottomOf = async (locator: playwright.Locator) => {
  const box = await locator.boundingBox();
  return (box?.y ?? Number.POSITIVE_INFINITY) + (box?.height ?? 0);
};

test('the page opts into safe-area insets', async ({ page }) => {
  await page.goto('/login');
  expect(
    await page.evaluate(
      () =>
        [...document.querySelectorAll('meta')].find(
          (meta) => meta.name === 'viewport',
        )?.content,
    ),
  ).toMatch(viewportFitCover);
});

test('bottom navigation stays clear of rounded corners and the home indicator', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await emulateRoundedPhone(page, portrait, { bottom: bottomInset });
  const navigation = page.getByRole('navigation', { name: 'Main' });
  const tabBottoms = await Promise.all(
    tabNames.map((name) => bottomOf(navigation.getByRole('link', { name }))),
  );
  for (const bottom of tabBottoms) {
    expect(bottom).toBeLessThanOrEqual(safeBottom);
  }
  // The last of the page still scrolls clear of the taller navigation.
  const signOut = page
    .getByRole('contentinfo')
    .getByRole('button', { name: 'Sign out' });
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const navigationTop = (await navigation.boundingBox())?.y;
  expect(await bottomOf(signOut)).toBeLessThanOrEqual(navigationTop ?? 0);
});

test('bottom navigation fits every destination on a 320 px phone', async ({
  page,
}) => {
  await page.setViewportSize(narrowPhone);
  await signInTo(page, 'planned');
  const links = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link');
  await expect(links).toHaveText([...tabNames]);
  const boxes = await links.evaluateAll((elements) =>
    elements.map((element) => {
      // A label broken across lines does not overflow, so count its lines.
      const label = document.createRange();
      label.selectNodeContents(element.lastChild ?? element);
      const { left, right, height } = element.getBoundingClientRect();
      return {
        clipped: element.scrollWidth > element.clientWidth,
        lines: label.getClientRects().length,
        left,
        right,
        height,
      };
    }),
  );
  let previousRight = 0;
  for (const box of boxes) {
    expect(box.clipped).toBe(false);
    expect(box.lines).toBe(1);
    expect(box.left).toBeGreaterThanOrEqual(previousRight);
    expect(box.height).toBeGreaterThanOrEqual(minimumTarget);
    previousRight = box.right;
  }
  expect(previousRight).toBeLessThanOrEqual(narrowPhone.width);
});

test('a dialog sheet keeps its actions above the home indicator', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await emulateRoundedPhone(page, portrait, { bottom: bottomInset });
  await page.getByRole('button', { name: 'Save as a reusable outfit' }).click();
  const save = page.getByRole('dialog').getByRole('button', {
    name: 'Save outfit',
  });
  await save.scrollIntoViewIfNeeded();
  expect(await bottomOf(save)).toBeLessThanOrEqual(safeBottom);
});

test('an enlarged picture keeps its close button clear of the notch', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await emulateRoundedPhone(page, landscape, { right: notchInset });
  await page.goto('/wardrobe');
  await page.getByRole('link', { name: blueOxfordShirt }).click();
  await page
    .getByRole('button', { name: 'Show Blue Oxford shirt large' })
    .first()
    .click();
  const close = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true });
  await expect(close).toBeVisible();
  const box = await close.boundingBox();
  expect(
    (box?.x ?? Number.POSITIVE_INFINITY) + (box?.width ?? 0),
  ).toBeLessThanOrEqual(landscape.width - notchInset);
});

test('an icon button names itself, opens a dialog, and gets focus back when the dialog closes', async ({
  page,
}) => {
  await signInTo(page, 'dressed');
  const save = page.getByRole('button', { name: 'Save as a reusable outfit' });
  await keyboardFocus(save);
  await expect(page.getByRole('tooltip')).toHaveText(
    'Save as a reusable outfit',
  );
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  const close = dialog.getByRole('button', { name: 'Close' });
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText('Close');
  await scan(page);
  // The first Escape hides the tooltip, the second closes the dialog.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(save).toBeFocused();
});

test('a compact dialog locks the page without a scroll area of its own, and a tooltip adds no overflow', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  // A plan that could not be saved asks before the page is left.
  await routeServerCall(page, 'planningChange', (route) =>
    route.fulfill({ status: 502, body: '' }),
  );
  await page.getByRole('button', { name: 'Remove top', exact: true }).click();
  await expect(page.getByLabel('Plan saving status')).toContainText(
    'Could not save',
  );
  await dayLink(page, 'Tomorrow').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
  await keyboardFocus(dialog.getByRole('button', { name: 'Close' }));
  await expect(page.getByRole('tooltip')).toBeVisible();
  expect(
    await dialog.evaluate((element) => ({
      overflows: element.scrollHeight > element.clientHeight,
      nested: [...element.querySelectorAll('*')].some(
        (child) => getComputedStyle(child).overflowY === 'auto',
      ),
    })),
  ).toEqual({ overflows: false, nested: false });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
});

test('reduced motion turns off the dialog animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signInTo(page, 'planned');
  await page.getByRole('button', { name: 'Save as a reusable outfit' }).click();
  await expect(
    page.getByRole('dialog').locator(':scope > div').first(),
  ).toHaveCSS('animation-name', 'none');
});

test('a tooltip stays while the pointer moves onto it', async ({ page }) => {
  await signInTo(page, 'dressed');
  await page.getByRole('button', { name: 'Save as a reusable outfit' }).hover();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toBeVisible();
  await tooltip.hover();
  await expect(tooltip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);
});

test('rotation settings save the clean-top start, offer no wash budgets for accessories, and keep the style note', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await mainTab(page, 'Settings').click();
  const duration = page.getByRole('spinbutton', {
    name: 'Laundry usually takes (days)',
  });
  await duration.fill('3');
  const start = page.getByLabel('Clean top every other day, starting');
  await start.fill('2026-12-19');
  const note = page.getByRole('textbox', { name: 'Your style (optional)' });
  await note.fill('Smart casual most days.');
  const save = page.getByRole('button', { name: 'Save rotation settings' });
  await save.click();
  await expect(page.getByRole('status')).toHaveText('Saved');
  await expect(
    page.getByRole('spinbutton', { name: 'Trousers', exact: true }),
  ).toBeVisible();
  for (const accessory of ['Shoes', 'Handbag', 'Cap', 'Scarf']) {
    await expect(
      page.getByRole('spinbutton', { name: accessory, exact: true }),
    ).toHaveCount(0);
  }
  await scan(page);
  await page.reload();
  await expect(duration).toHaveValue('3');
  await expect(start).toHaveValue('2026-12-19');
  await expect(note).toHaveValue('Smart casual most days.');
  await start.fill('');
  await save.click();
  await expect(page.getByRole('status')).toHaveText('Saved');
  await page.reload();
  await expect(start).toHaveValue('');
});

test('a refresh of the settings page keeps the rotation settings being typed', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await mainTab(page, 'Settings').click();
  const repeats = page.getByRole('spinbutton', {
    name: 'Preferred days between repeats',
  });
  await expect(repeats).not.toHaveValue('9');
  await repeats.fill('9');
  // Following the Settings tab again reloads the page's data in place.
  const reloaded = page.waitForResponse((response) =>
    response.url().includes('/_serverFn/'),
  );
  await mainTab(page, 'Settings').click();
  await reloaded;
  await expect(repeats).toHaveValue('9');
});
