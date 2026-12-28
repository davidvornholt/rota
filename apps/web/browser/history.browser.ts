import { expect, test } from '@playwright/test';
import {
  addDays,
  formatLongDate,
  formatWeekday,
  type LocalDate,
  localDate,
} from '../src/shared/time/local-date.ts';
import { gate, mainTab, routeServerCall, scan } from './pages.ts';
import { signInTo } from './sign-in.ts';

const todayPage = /\/(?:\?.*)?$/u;
const navyChinosWhiteCotton = /: Navy chinos, White cotton shirt\./u;
const bottomNavyChinos = /^Bottom Navy chinos/u;
const topWhiteCottonShirt = /^Top White cotton shirt/u;
const topNotLogged = /^Top Not logged/u;
const topBlueOxfordShirt = /^Top Blue Oxford shirt/u;
const topSlot = /^Top/u;
const blueOxfordShirt = /^Blue Oxford shirt/u;
const whiteCottonShirt = /^White cotton shirt/u;
const bottomNotLogged = /^Bottom Not logged/u;

/**
 * A day's long date as the page shows it. Chromium's en-GB long date carries
 * a comma after the weekday; Node's does not.
 */
const dayName = (date: LocalDate) => {
  const [weekday, ...rest] = formatLongDate(date).replace(',', '').split(' ');
  return new RegExp(`^${weekday},? ${rest.join(' ')}$`, 'u');
};

test('blank days copy from the day before and save together, leaving cleared days blank', async ({
  page,
}) => {
  const { today } = await signInTo(page, 'gap');
  const logged = addDays(localDate(today), -4);
  const first = addDays(logged, 1);
  const second = addDays(logged, 2);
  await page.goto('/history/catch-up');
  await expect(
    page.getByRole('heading', { level: 1, name: '3 days without a log' }),
  ).toBeVisible();
  const firstDay = page.getByRole('group', { name: dayName(first) });
  const secondDay = page.getByRole('group', { name: dayName(second) });
  await expect(firstDay.getByText('Occasion: Team offsite')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  const sameAsFirst = secondDay.getByRole('button', {
    name: `Same as ${formatWeekday(first)}`,
  });
  await expect(sameAsFirst).toBeDisabled();
  await scan(page);

  await firstDay
    .getByRole('button', { name: `Same as ${formatWeekday(logged)}` })
    .click();
  await expect(
    firstDay.getByRole('button', { name: bottomNavyChinos }),
  ).toBeVisible();
  await expect(
    firstDay.getByRole('button', { name: topBlueOxfordShirt }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save 1 day' })).toBeEnabled();

  await sameAsFirst.click();
  const secondTop = secondDay.getByRole('button', { name: topSlot });
  await secondTop.click();
  const picker = page.getByRole('dialog');
  await expect(picker.getByRole('heading', { name: 'Top' })).toBeFocused();
  await expect(picker.getByText(dayName(second))).toBeVisible();
  await expect(
    picker.getByRole('button', { name: blueOxfordShirt }),
  ).toHaveAttribute('aria-current', 'true');
  await expect(
    picker.getByRole('button', { name: 'Not logged' }),
  ).not.toHaveAttribute('aria-current', 'true');
  await scan(page);
  await picker.getByRole('button', { name: whiteCottonShirt }).click();
  await expect(picker).toHaveCount(0);
  await expect(secondTop).toHaveAccessibleName(topWhiteCottonShirt);
  await expect(secondTop).toBeFocused();
  await expect(page.getByRole('button', { name: 'Save 2 days' })).toBeVisible();

  await firstDay.getByRole('button', { name: 'Clear' }).click();
  await expect(
    firstDay.getByRole('button', { name: bottomNotLogged }),
  ).toBeVisible();
  await expect(sameAsFirst).toBeDisabled();
  await page.getByRole('button', { name: 'Save 1 day' }).click();
  await expect(page).toHaveURL(todayPage);

  // The second day is logged with the chinos and the white shirt, so only
  // the day after it is left to catch up on.
  await page.goto('/history/catch-up');
  await expect(
    page.getByRole('heading', { level: 1, name: 'A day without a log' }),
  ).toBeVisible();
  await expect(page.getByText(navyChinosWhiteCotton)).toContainText(
    `You last logged ${formatWeekday(second)}`,
  );
  await page.goto(`/history/${second}`);
  await expect(
    page.getByRole('button', { name: bottomNavyChinos }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: topWhiteCottonShirt }),
  ).toBeVisible();
  await page.goto(`/history/${first}`);
  await expect(page.getByRole('button', { name: topNotLogged })).toBeVisible();
});

for (const { scenario, says } of [
  { scenario: 'planned', says: 'Nothing is logged yet.' },
  { scenario: 'projected', says: 'Every day up to yesterday is logged.' },
] as const) {
  test(`a wardrobe with nothing to catch up on says “${says}”`, async ({
    page,
  }) => {
    await signInTo(page, scenario);
    await page.goto('/history/catch-up');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Nothing to catch up on' }),
    ).toBeVisible();
    await expect(page.getByText(says)).toBeVisible();
    await scan(page);
  });
}

test('saving a worn day as an outfit leaves the day as it was', async ({
  page,
}) => {
  const { today } = await signInTo(page, 'dressed');
  await page.goto(`/history/${today}`);
  await page.getByRole('button', { name: 'Save as a reusable outfit' }).click();
  await page.getByLabel('Outfit name').fill('A favourite day');
  await scan(page);
  await page.getByRole('button', { name: 'Save outfit', exact: true }).click();
  await expect(
    page.getByText('Saved to your outfits.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Save the day' }),
  ).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole('button', { name: topBlueOxfordShirt }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Save the day' }),
  ).toBeDisabled();
  await mainTab(page, 'Outfits').click();
  await expect(
    page.getByRole('heading', { name: 'A favourite day' }),
  ).toBeVisible();
});

test('a garment picked while the day is being saved stays picked', async ({
  page,
}) => {
  const { today } = await signInTo(page, 'dressed');
  await page.goto(`/history/${today}`);
  const saving = gate();
  await routeServerCall(page, 'dayLog', async (route) => {
    await saving.opened;
    await route.continue();
  });
  const picker = page.getByRole('dialog');
  await page.getByRole('button', { name: topBlueOxfordShirt }).click();
  await picker.getByRole('button', { name: whiteCottonShirt }).click();
  const save = page.getByRole('button', { name: 'Save the day' });
  await save.click();
  await expect(page.getByRole('button', { name: 'Saving …' })).toBeVisible();
  await page.getByRole('button', { name: bottomNavyChinos }).click();
  await picker.getByRole('button', { name: 'Not logged' }).click();
  saving.release();

  await expect(save).toBeEnabled();
  await expect(
    page.getByRole('button', { name: bottomNotLogged }),
  ).toBeVisible();
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);
  await save.click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole('button', { name: topWhiteCottonShirt }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: bottomNotLogged }),
  ).toBeVisible();
});

test('picks on the catch-up page stay when its days refresh', async ({
  page,
  context,
}) => {
  const { today } = await signInTo(page, 'gap');
  const first = addDays(localDate(today), -3);
  const second = addDays(localDate(today), -2);
  await page.goto('/history/catch-up');
  await page.getByRole('link', { name: 'Back to today' }).click();
  await expect(page).toHaveURL(todayPage);

  const otherTab = await context.newPage();
  await otherTab.goto(`/history/${first}`);
  await otherTab.getByRole('button', { name: topNotLogged }).click();
  await otherTab
    .getByRole('dialog')
    .getByRole('button', { name: blueOxfordShirt })
    .click();
  await otherTab.getByRole('button', { name: 'Save the day' }).click();
  await expect(otherTab.getByText('Saved', { exact: true })).toBeVisible();

  const refresh = gate();
  await page.route('**/_serverFn/**', async (route) => {
    const response = await route.fetch();
    if ((await response.text()).includes('lastLogged')) {
      await refresh.opened;
    }
    await route.fulfill({ response });
  });
  await page.goBack();
  await expect(
    page.getByRole('heading', { level: 1, name: '3 days without a log' }),
  ).toBeVisible();
  const secondDay = page.getByRole('group', { name: dayName(second) });
  await secondDay.getByRole('button', { name: topSlot }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: whiteCottonShirt })
    .click();
  refresh.release();

  await expect(
    page.getByRole('heading', { level: 1, name: '2 days without a log' }),
  ).toBeVisible();
  await expect(
    secondDay.getByRole('button', { name: topWhiteCottonShirt }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save 1 day' })).toBeEnabled();
});
