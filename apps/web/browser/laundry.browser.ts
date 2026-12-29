import type * as playwright from '@playwright/test';
import { expect, test } from '@playwright/test';
import { addDays, todayIn } from '../src/shared/time/local-date.ts';
import { fallbackTimeZone } from '../src/shared/time/wardrobe-clock.ts';
import {
  dayMonth,
  emptySlot,
  expectSaved,
  gate,
  mainTab,
  routeServerCall,
  scan,
  swapPiece,
} from './pages.ts';
import { signInTo } from './sign-in.ts';

const expectedBack = /^Expected /u;
const navyChinos = /^Navy chinos/u;
const blueOxfordShirt = /^Blue Oxford shirt/u;

const blueShirt = /^Blue Oxford shirt/u;
const accessories = /White trainers|Tan leather bag/u;
const backFromWash = /^In laundry · back /u;

const openEarlyLaundry = async (page: playwright.Page) => {
  await mainTab(page, 'Laundry').click();
  const laundry = page.getByRole('main');
  await laundry
    .getByText('Send a piece to laundry early', { exact: true })
    .click();
  return laundry;
};

const pictureLoaded = (picture: playwright.Locator) =>
  expect
    .poll(() =>
      picture.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);

test('early laundry offers photos before selection, restores focus, and resets after sending', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  const laundry = await openEarlyLaundry(page);
  const choose = laundry.getByRole('button', {
    name: 'Choose a piece',
    exact: true,
  });
  const putInBasket = laundry.getByRole('button', { name: 'Put in basket' });
  await expect(putInBasket).toBeDisabled();
  await choose.click();
  const picker = page.getByRole('dialog', {
    name: 'Choose a piece',
    exact: true,
  });
  const shirt = picker.getByRole('button', { name: blueShirt });
  await pictureLoaded(shirt.locator('img'));
  await expect(picker.getByRole('button', { name: accessories })).toHaveCount(
    0,
  );
  await scan(page);
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(choose).toBeFocused();
  await expect(putInBasket).toBeDisabled();
  await choose.click();
  await shirt.click();
  const change = laundry.getByRole('button', {
    name: 'Change piece',
    exact: true,
  });
  await expect(change).toBeFocused();
  await expect(laundry.getByRole('region', { name: 'In laundry' })).toHaveCount(
    0,
  );
  await change.click();
  await expect(shirt).toHaveAttribute('aria-current', 'true');
  await picker.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(change).toBeFocused();
  await expect(
    laundry.getByRole('img', { name: 'Blue Oxford shirt', exact: true }),
  ).toBeVisible();
  await scan(page);
  await putInBasket.click();
  await expect(choose).toBeVisible();
  await expect(putInBasket).toBeDisabled();
  await expect(
    laundry.getByRole('button', { name: 'Back clean: Blue Oxford shirt' }),
  ).toBeVisible();
  await choose.click();
  await expect(shirt).toHaveCount(0);
  await picker.getByRole('button', { name: 'Close', exact: true }).click();
  await mainTab(page, 'Today').click();
  await expect(emptySlot(page, 'top')).toBeVisible();
});

test('the laundry picker explains when no washable pieces remain', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  const laundry = await openEarlyLaundry(page);
  const picker = page.getByRole('dialog', {
    name: 'Choose a piece',
    exact: true,
  });
  const send = async (name: string) => {
    await laundry
      .getByRole('button', { name: 'Choose a piece', exact: true })
      .click();
    await picker.getByRole('button', { name, exact: false }).click();
    await laundry.getByRole('button', { name: 'Put in basket' }).click();
    await expect(
      laundry.getByRole('button', { name: `Back clean: ${name}`, exact: true }),
    ).toBeVisible();
  };
  await send('Navy chinos');
  await send('Blue Oxford shirt');
  await send('White cotton shirt');
  await send('Green linen dress');
  await laundry
    .getByRole('button', { name: 'Choose a piece', exact: true })
    .click();
  await expect(
    picker.getByText('No pieces available to send to laundry.', {
      exact: true,
    }),
  ).toBeVisible();
  await scan(page);
  await page.keyboard.press('Escape');
  await expect(
    laundry.getByRole('button', { name: 'Put in basket' }),
  ).toBeDisabled();
});

test('navigation waits for early laundry, keeps a failure on the page, and autosave cannot bring the piece back', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  let held = gate();
  let fail = true;
  await routeServerCall(page, 'planningChange', async (route) => {
    await held.opened;
    await (fail ? route.fulfill({ status: 502, body: '' }) : route.continue());
  });
  const laundry = await openEarlyLaundry(page);
  await laundry
    .getByRole('button', { name: 'Choose a piece', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: blueShirt })
    .click();
  const send = laundry.getByRole('button', { name: 'Put in basket' });
  await send.click();
  await expect(send).toBeDisabled();
  await mainTab(page, 'Today').click();
  held.release();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Laundry', exact: true }),
  ).toBeVisible();
  await expect(send).toBeEnabled();
  await scan(page);

  fail = false;
  held = gate();
  await send.click();
  await expect(send).toBeDisabled();
  await mainTab(page, 'Today').click();
  held.release();
  await expect(emptySlot(page, 'top')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change Navy chinos' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Remove bottom', exact: true })
    .click();
  await expectSaved(page);
  await page.reload();
  await expect(emptySlot(page, 'top')).toBeVisible();
  await expect(emptySlot(page, 'bottom')).toBeVisible();
});

test('laundry shows photos, colour swatches and return dates, and handles late returns and early washing', async ({
  page,
}) => {
  const { today } = await signInTo(page, 'returned');
  await mainTab(page, 'Laundry').click();
  const laundry = page.getByRole('main');
  const returned = laundry.getByRole('region', { name: 'Back from laundry' });
  await expect(
    returned.getByText(`Counted as back on ${dayMonth(today)}`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(returned.locator('img')).toHaveAttribute('alt', '');
  await pictureLoaded(returned.locator('img'));
  await scan(page);

  // A late return goes back to the laundry list with a new date.
  await returned
    .getByRole('button', { name: 'Still in laundry: Blue Oxford shirt' })
    .click();
  await expect(returned).toHaveCount(0);
  const waiting = laundry.getByRole('region', { name: 'In laundry' });
  await pictureLoaded(waiting.locator('img'));
  await expect(waiting.getByText(expectedBack)).toBeVisible();
  await scan(page);
  await mainTab(page, 'Today').click();
  await expect(page.getByRole('button', { name: 'Wear this' })).toBeDisabled();

  // A piece without a photo shows its colour.
  await page
    .getByRole('button', { name: 'Send Navy chinos to laundry', exact: true })
    .click();
  await expect(emptySlot(page, 'bottom')).toBeVisible();
  await mainTab(page, 'Laundry').click();
  await expect(
    waiting.getByRole('listitem').filter({ hasText: 'Navy chinos' }),
  ).toBeVisible();
  await expect(waiting.locator('svg rect')).toHaveAttribute('fill', '#24364b');
  await waiting
    .getByRole('button', { name: 'Back clean: Blue Oxford shirt' })
    .click();
  await expect(
    waiting.getByRole('listitem').filter({ hasText: 'Blue Oxford shirt' }),
  ).toHaveCount(0);
  await waiting
    .getByRole('button', { name: 'Back clean: Navy chinos', exact: true })
    .click();
  await expect(waiting).toHaveCount(0);
  await mainTab(page, 'Today').click();
  await emptySlot(page, 'bottom').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: navyChinos })
    .click();
  await expect(page.getByRole('button', { name: 'Wear this' })).toBeEnabled();
});

test('sending a planned piece keeps the other choices and leaves its replacement to you', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await swapPiece(page, 'Blue Oxford shirt', 'White cotton shirt');
  await page
    .getByRole('button', { name: 'Send Navy chinos to laundry', exact: true })
    .click();
  await expect(emptySlot(page, 'bottom')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
  await page.reload();
  await expect(emptySlot(page, 'bottom')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Suggest another', exact: true }),
  ).toBeVisible();
  await scan(page);
});

test('sending a worn piece keeps the recorded outfit through a reload', async ({
  page,
}) => {
  await signInTo(page, 'dressed');
  await page
    .getByRole('button', {
      name: 'Send Blue Oxford shirt to laundry',
      exact: true,
    })
    .click();
  await expect(page.getByText(backFromWash)).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Today, dressed.' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', {
      name: 'Send Blue Oxford shirt to laundry',
      exact: true,
    }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeDisabled();
  await expect(page.getByText(backFromWash)).toBeVisible();
  await scan(page);
});

test('a failed laundry request keeps the plan, blocks repeats while busy, and can be retried', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  const held = gate();
  await routeServerCall(page, 'planningChange', async (route) => {
    await held.opened;
    await route.fulfill({ status: 502, body: '' });
  });
  const send = page.getByRole('button', {
    name: 'Send Blue Oxford shirt to laundry',
    exact: true,
  });
  await send.click();
  await expect(send).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeDisabled();
  held.release();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(send).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeEnabled();
  await page.unrouteAll({ behavior: 'wait' });
  await send.click();
  await expect(emptySlot(page, 'top')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('laundry lists pieces worn since washing, the longest rested first, sends one to the basket or counts it washed, and opens a piece', async ({
  page,
}) => {
  await signInTo(page, 'worn');
  await mainTab(page, 'Laundry').click();
  const laundry = page.getByRole('main');
  const worn = laundry.getByRole('region', { name: 'Worn since washing' });
  await expect(worn.getByRole('listitem')).toHaveText([
    blueOxfordShirt,
    navyChinos,
  ]);
  await expect(
    worn.getByRole('listitem').filter({ hasText: 'Navy chinos' }),
  ).toContainText('1 of 4 wears · last worn yesterday');
  await scan(page);
  await worn
    .getByRole('button', { name: 'Put in basket: Navy chinos', exact: true })
    .click();
  await expect(worn.getByRole('listitem')).toHaveCount(1);
  const waiting = laundry.getByRole('region', { name: 'In laundry' });
  await expect(
    waiting.getByRole('button', {
      name: 'Back clean: Navy chinos',
      exact: true,
    }),
  ).toBeVisible();
  await worn
    .getByRole('button', { name: 'Washed: Blue Oxford shirt', exact: true })
    .click();
  await expect(worn).toHaveCount(0);
  await expect(laundry.getByRole('status')).toHaveText('Laundry updated.');
  await expect(waiting.getByRole('listitem')).toHaveCount(1);
  await expect(waiting.getByRole('listitem')).toContainText('Navy chinos');

  // A row opens its garment, which counts the past week's wears too.
  await waiting.getByRole('link', { name: 'Navy chinos', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: 'Name', exact: true }),
  ).toHaveValue('Navy chinos');
  await expect(
    page.getByText('Last 7 days', { exact: true }).locator('..'),
  ).toContainText('1×');
  await scan(page);
});

test('a laundry page left open overnight names days from the new day, also after waking without a connection', async ({
  page,
}) => {
  const today = todayIn(fallbackTimeZone);
  const yesterday = addDays(today, -1);
  const lookAtPage = () =>
    page.evaluate(() =>
      globalThis.dispatchEvent(new Event('visibilitychange')),
    );
  // The evening before: the server answers as if yesterday were its day.
  await page.route('**/_serverFn/**', async (route) => {
    const response = await route.fetch({
      url: route.request().url().replaceAll(yesterday, today),
    });
    await route.fulfill({
      response,
      body: (await response.text()).replaceAll(today, yesterday),
    });
  });
  await signInTo(page, 'worn');
  await mainTab(page, 'Laundry').click();
  const chinos = page
    .getByRole('region', { name: 'Worn since washing' })
    .getByRole('listitem')
    .filter({ hasText: 'Navy chinos' });
  await expect(chinos).toContainText('last worn today');
  await page.unrouteAll({ behavior: 'wait' });

  await page.route('**/_serverFn/**', (route) => route.abort());
  const failed = page.waitForEvent('requestfailed');
  await lookAtPage();
  await failed;
  await expect(chinos).toContainText('last worn today');
  await page.unrouteAll({ behavior: 'wait' });

  await lookAtPage();
  await expect(chinos).toContainText('last worn yesterday');
});
