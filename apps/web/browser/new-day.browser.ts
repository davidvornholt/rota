import type * as playwright from '@playwright/test';
import { expect, test } from '@playwright/test';
import { addDays, todayIn } from '../src/shared/time/local-date.ts';
import { fallbackTimeZone } from '../src/shared/time/wardrobe-clock.ts';
import {
  dayLink,
  dayMonth,
  emptySlot,
  expectSaved,
  gate,
  lookAgain,
  mainTab,
  scan,
  showEveningBefore,
} from './pages.ts';
import { signInTo } from './sign-in.ts';

// Pages left open overnight. Laundry's is in laundry.browser.ts.

const today = todayIn(fallbackTimeZone);
const yesterday = addDays(today, -1);
const tomorrow = addDays(today, 1);

const sameAs = /^Same as /u;
const topSlot = /^Top/u;
const topBlueOxfordShirt = /^Top Blue Oxford shirt/u;
const topWhiteCottonShirt = /^Top White cotton shirt/u;
const navyChinos = /^Navy chinos/u;
const whiteCottonShirt = /^White cotton shirt/u;

test('today’s plan left open overnight becomes the new day’s, once nothing on it is unsaved', async ({
  page,
}) => {
  await showEveningBefore(page, today);
  await signInTo(page, 'planned');
  await dayLink(page, 'Today').click();
  await expect(page).toHaveURL(`/?date=${yesterday}`);
  await page.unrouteAll({ behavior: 'wait' });

  // Waking without a connection leaves the page as it was.
  await page.route('**/_serverFn/**', (route) => route.abort());
  const failed = page.waitForEvent('requestfailed');
  await lookAgain(page);
  await failed;
  await expect(dayLink(page, 'Today')).toContainText(dayMonth(yesterday));
  await page.unrouteAll({ behavior: 'wait' });

  // An unsaved note holds the page, also one typed while the new day loads.
  const loading = gate();
  await page.route('**/_serverFn/**', async (route) => {
    await loading.opened;
    await route.continue();
  });
  const asked = page.waitForRequest('**/_serverFn/**');
  await lookAgain(page);
  await asked;
  const note = page.getByRole('textbox', {
    name: 'Plans for the day (optional)',
  });
  await note.fill('Dinner out');
  loading.release();
  const over = page.getByRole('alert').filter({
    hasText: `${dayMonth(yesterday)} is over`,
  });
  await expect(over).toBeVisible();
  await expect(note).toHaveValue('Dinner out');
  await scan(page);
  await note.fill('');
  await expect(dayLink(page, 'Today')).toContainText(dayMonth(today));
  await expect(dayLink(page, 'Today')).toHaveAttribute('aria-current', 'page');
  await expect(over).toHaveCount(0);
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('button', { name: 'Wear this', exact: true }).click();
  await expect(page.getByText('Worn today', { exact: true })).toBeVisible();
  await expect(page).toHaveURL('/');

  await page.goto(`/?date=${yesterday}`);
  await expect(page).toHaveURL('/');
  await expect(page.getByText('Worn today', { exact: true })).toBeVisible();
});

test('a passed plan with unsaved work saves its outfit and opens today when asked', async ({
  page,
}) => {
  await showEveningBefore(page, today);
  await signInTo(page, 'planned');
  await dayLink(page, 'Today').click();
  await expect(page).toHaveURL(`/?date=${yesterday}`);
  await page
    .getByRole('textbox', { name: 'Plans for the day (optional)' })
    .fill('Dinner out');
  await page.getByRole('button', { name: 'Save as a reusable outfit' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Outfit name' }).fill('Evening');
  await page.unrouteAll({ behavior: 'wait' });
  await lookAgain(page);
  const openToday = page.getByRole('button', {
    name: 'Open today',
    includeHidden: true,
  });
  await expect(openToday).toBeAttached();
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(
    page.getByText('Saved to your outfits.', { exact: true }),
  ).toBeVisible();
  await expect(openToday).toBeVisible();

  // The notice already warns about the plan change, so nothing asks again.
  await page.getByRole('button', { name: 'Remove top', exact: true }).click();
  await expect(page.getByLabel('Plan saving status')).toContainText(
    'Could not save',
  );
  // Without a connection the page stays, and says so.
  await page.route('**/_serverFn/**', (route) => route.abort());
  await openToday.click();
  await expect(page.getByText('Could not load today.')).toBeVisible({
    timeout: 20_000,
  });
  await page.unrouteAll({ behavior: 'wait' });

  // What is typed while today loads holds the page again.
  const loading = gate();
  await page.route('**/_serverFn/**', async (route) => {
    await loading.opened;
    await route.continue();
  });
  await openToday.click();
  await expect(
    page.getByRole('button', { name: 'Opening today …' }),
  ).toBeDisabled();
  const note = page.getByRole('textbox', {
    name: 'Plans for the day (optional)',
  });
  await note.fill('Dinner out at eight');
  const loaded = page.waitForResponse('**/_serverFn/**');
  loading.release();
  await loaded;
  await expect(openToday).toBeEnabled();
  await expect(note).toHaveValue('Dinner out at eight');
  await page.unrouteAll({ behavior: 'wait' });
  await openToday.click();
  await expect(note).toHaveValue('');
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeVisible();
  await expect(dayLink(page, 'Today')).toHaveAttribute('aria-current', 'page');
  await mainTab(page, 'Outfits').click();
  await expect(page.getByRole('heading', { name: 'Evening' })).toBeVisible();
});

test('an outfit chosen from the day before is planned for the day its button says', async ({
  page,
}) => {
  await showEveningBefore(page, today);
  await signInTo(page, 'collages');
  await mainTab(page, 'Outfits').click();
  const plain = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Plain' }) });
  await expect(plain).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
  const choose = plain.getByRole('link', { name: 'Choose for tomorrow' });
  const address = (await choose.getAttribute('href')) ?? '';
  await choose.click();
  await expect(
    page.getByRole('heading', { name: 'Tomorrow starts here.' }),
  ).toBeVisible();
  await expect(page.getByText('Based on Plain')).toBeVisible();
  await expectSaved(page);
  await expect(page).toHaveURL(`/?date=${tomorrow}`);

  // An address for a passed day leaves today's plan alone.
  await page.goto(address.replace('date=tomorrow', `date=${yesterday}`));
  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeVisible();
});

test('history follows the day and keeps what is being filled in', async ({
  page,
  context,
}) => {
  await showEveningBefore(page, today);
  await signInTo(page, 'gap');
  await page.getByRole('link', { name: 'Fill in 3 days' }).click();
  const title = page.getByRole('heading', {
    level: 1,
    name: '3 days without a log',
  });
  await expect(title).toBeVisible();
  const picker = page.getByRole('dialog');
  await page.getByRole('button', { name: topSlot }).first().click();
  await picker.getByRole('button', { name: whiteCottonShirt }).click();
  await page.unrouteAll({ behavior: 'wait' });

  // Another tab logs yesterday, which leaves no days to catch up on.
  const otherTab = await context.newPage();
  await otherTab.goto(`/history/${yesterday}`);
  await otherTab.getByRole('button', { name: topSlot }).click();
  await otherTab
    .getByRole('dialog')
    .getByRole('button', { name: whiteCottonShirt })
    .click();
  await otherTab.getByRole('button', { name: 'Save the day' }).click();
  await expect(otherTab.getByText('Saved', { exact: true })).toBeVisible();

  const checked = page.waitForResponse('**/_serverFn/**');
  await lookAgain(page);
  await checked;
  await expect(title).toBeVisible();
  await page.getByRole('button', { name: 'Save 1 day' }).click();
  await expect(dayLink(page, 'Today')).toContainText(dayMonth(today));
});

test('a day in history left open overnight stops being today and keeps its picks', async ({
  page,
}) => {
  await showEveningBefore(page, today);
  await signInTo(page, 'dressed');
  await page.getByRole('link', { name: 'Edit what you wore' }).click();
  const neighbour = page
    .getByRole('navigation', { name: 'Neighbouring days' })
    .getByRole('link', { name: `${dayMonth(today)} →` });
  await expect(neighbour).toHaveCount(0);
  await page.getByRole('button', { name: topBlueOxfordShirt }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: whiteCottonShirt })
    .click();
  await page.unrouteAll({ behavior: 'wait' });

  // The connection drops between asking for the day and loading its data.
  await page.route('**/_serverFn/**', (route) =>
    route.request().url().includes(yesterday)
      ? route.abort()
      : route.continue(),
  );
  const failed = page.waitForEvent('requestfailed');
  await lookAgain(page);
  await failed;
  await expect(
    page.getByRole('button', { name: topWhiteCottonShirt }),
  ).toBeVisible();
  await expect(neighbour).toHaveCount(0);
  await page.unrouteAll({ behavior: 'wait' });

  await lookAgain(page);
  await expect(neighbour).toBeVisible();
  await expect(
    page.getByRole('button', { name: topWhiteCottonShirt }),
  ).toBeVisible();
});

test('filling in a day after midnight keeps an unsaved note', async ({
  page,
  context,
}) => {
  await signInTo(page, 'gap');
  const otherTab = await context.newPage();
  await otherTab.goto(`/history/${addDays(today, -2)}`);
  await otherTab.getByRole('button', { name: topSlot }).click();
  await otherTab
    .getByRole('dialog')
    .getByRole('button', { name: whiteCottonShirt })
    .click();
  await otherTab.getByRole('button', { name: 'Save the day' }).click();
  await expect(otherTab.getByText('Saved', { exact: true })).toBeVisible();

  await mainTab(page, 'Outfits').click();
  await expect(
    page.getByRole('heading', { name: 'Blue and navy' }),
  ).toBeVisible();
  await showEveningBefore(page, today);
  await mainTab(page, 'Today').click();
  await expect(dayLink(page, 'Today')).toContainText(dayMonth(yesterday));
  const note = page.getByRole('textbox', {
    name: 'Plans for the day (optional)',
  });
  await note.fill('Dinner out');
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('button', { name: sameAs }).click();
  await expect(page.getByRole('button', { name: 'Open today' })).toBeVisible();
  await expect(note).toHaveValue('Dinner out');
});

const pickPiece = async (
  page: playwright.Page,
  slot: 'top' | 'bottom',
  piece: RegExp,
) => {
  await emptySlot(page, slot).click();
  await page.getByRole('dialog').getByRole('button', { name: piece }).click();
};

/** Tomorrow with another outfit than the server has, and an unsaved note, after midnight. */
const holdTomorrow = async (page: playwright.Page) => {
  await showEveningBefore(page, today);
  await signInTo(page, 'planned');
  await dayLink(page, 'Tomorrow').click();
  await expect(
    page.getByRole('heading', { name: 'Tomorrow starts here.' }),
  ).toBeVisible();
  await pickPiece(page, 'top', whiteCottonShirt);
  await pickPiece(page, 'bottom', navyChinos);
  await expectSaved(page);
  const note = page.getByRole('textbox', {
    name: 'Plans for the day (optional)',
  });
  await note.fill('Dinner out');
  await page.unrouteAll({ behavior: 'wait' });
  await lookAgain(page);
  await expect(
    page.getByRole('alert').filter({ hasText: `It is ${dayMonth(today)} now` }),
  ).toBeVisible();
  await expect(note).toHaveValue('Dinner out');
  await expect(dayLink(page, 'Tomorrow')).toContainText(dayMonth(tomorrow));
  return note;
};

test('tomorrow’s plan left open overnight becomes today’s latest plan once its note is saved', async ({
  page,
}) => {
  const note = await holdTomorrow(page);
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Wear this', exact: true }),
  ).toBeEnabled();
  await expect(note).toHaveValue('Dinner out');
});

test('an unsaved note stays when its day was logged elsewhere and its outfit is saved', async ({
  page,
  context,
}) => {
  const note = await holdTomorrow(page);
  const otherTab = await context.newPage();
  await otherTab.goto('/');
  await otherTab
    .getByRole('button', { name: 'Wear this', exact: true })
    .click();
  await expect(otherTab.getByText('Worn today', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Save as a reusable outfit' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Outfit name' }).fill('Evening');
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(
    page.getByText('Saved to your outfits.', { exact: true }),
  ).toBeVisible();
  await expect(note).toHaveValue('Dinner out');
  await page.getByRole('button', { name: 'Open today' }).click();
  await expect(page.getByText('Worn today', { exact: true })).toBeVisible();
});
