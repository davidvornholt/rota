import { expect, test } from '@playwright/test';
import { addDays, localDate } from '../src/shared/time/local-date.ts';
import {
  dayLink,
  dayMonth,
  emptySlot,
  expectSaved,
  mainTab,
  scan,
} from './pages.ts';
import { signInTo } from './sign-in.ts';

const whiteCottonShirt = /^White cotton shirt/u;
const blueOxfordShirt = /^Blue Oxford shirt/u;
const whiteTrainers = /^White trainers/u;
const tanLeatherBag = /^Tan leather bag/u;
const navyChinos = /^Navy chinos/u;
const greenLinenDress = /^Green linen dress/u;

const suggested = /Outfit suggested/u;

test('today puts wearing first, keeps chosen pieces through a suggestion, and completes the outfit', async ({
  page,
}) => {
  await signInTo(page, 'worn');
  const wear = page.getByRole('button', { name: 'Wear this', exact: true });
  await expect(wear.locator('..').getByRole('button').first()).toHaveText(
    'Wear this',
  );
  await expect(
    page.getByRole('button', { name: 'Suggest another', exact: true }),
  ).toBeVisible();
  for (const hidden of ['Save for later today', 'Save for tomorrow']) {
    await expect(
      page.getByRole('button', { name: hidden, exact: true }),
    ).toHaveCount(0);
  }
  await expect(page.getByText('More options', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: 'Save as a reusable outfit',
      exact: true,
    }),
  ).toBeVisible();
  // The forecast hours fit the screen.
  await expect(
    page.getByRole('listitem').filter({ hasText: '05:00–20:00 local time' }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await scan(page);

  // The picker shows the alternatives as pictures with their last wear.
  await page.getByRole('button', { name: 'Change Blue Oxford shirt' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Choose top' }),
  ).toBeFocused();
  const white = dialog.getByRole('button', { name: whiteCottonShirt });
  await expect(white).toContainText('never worn');
  await expect(
    dialog.getByRole('button', { name: blueOxfordShirt }),
  ).toContainText('chosen');
  await scan(page);
  await white.click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeFocused();
  // Once it isn't the choice, the blue shirt shows when it was last worn.
  await page.getByRole('button', { name: 'Change White cotton shirt' }).click();
  await expect(
    dialog.getByText('Ready to wear', { exact: true }),
  ).toBeVisible();
  const blue = dialog.getByRole('button', { name: blueOxfordShirt });
  await expect(blue).toContainText('2 days ago');
  await blue.click();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeFocused();

  // A chosen piece is kept, and a suggestion fills in around it. Without the
  // kept shirt, the stand-in for Claude would pick the white one.
  const keep = page
    .getByRole('region', { name: 'Top', exact: true })
    .getByRole('checkbox', { name: 'Keep when suggesting' });
  await expect(keep).toBeChecked();
  await expect(
    page.getByText(
      'Checked pieces stay in your next suggestion. Keeping a piece does not record wear.',
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Remove bottom', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Suggest around kept pieces' })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  for (const piece of [
    'Blue Oxford shirt',
    'Navy chinos',
    'White trainers',
    'Tan leather bag',
  ]) {
    await expect(
      page.getByRole('button', { name: `Change ${piece}` }),
    ).toBeVisible();
  }
  await expectSaved(page);

  // Keeping resets on reopening; the suggested outfit stays.
  await page.reload();
  await expect(keep).not.toBeChecked();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeVisible();
});

test('optional pieces come back after removal, and a suggestion with nothing kept replaces the plan', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  const dialog = page.getByRole('dialog');
  const wear = page.getByRole('button', { name: 'Wear this', exact: true });
  await page.getByRole('button', { name: 'Add shoes' }).click();
  await dialog.getByRole('button', { name: whiteTrainers }).click();
  await page.getByRole('button', { name: 'Add bag' }).click();
  await dialog.getByRole('button', { name: tanLeatherBag }).click();
  await expectSaved(page);
  // Shoes and a bag are optional, so removing them offers to add them again.
  await page.reload();
  await page.getByRole('button', { name: 'Remove shoes', exact: true }).click();
  await page.getByRole('button', { name: 'Remove bag', exact: true }).click();
  await page.getByRole('button', { name: 'Add shoes' }).click();
  await dialog.getByRole('button', { name: whiteTrainers }).click();
  await page.getByRole('button', { name: 'Add bag' }).click();
  await dialog.getByRole('button', { name: tanLeatherBag }).click();
  await expectSaved(page);
  await scan(page);

  // Pieces added by hand are kept; a suggestion without kept pieces
  // replaces the whole outfit, and the new outfit is the day's plan.
  const kept = page.getByRole('checkbox', {
    name: 'Keep when suggesting',
    checked: true,
  });
  await expect(kept).toHaveCount(2);
  while ((await kept.count()) > 0) {
    await kept.first().uncheck();
  }
  await page.getByRole('button', { name: 'Suggest another' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  await expectSaved(page);
  // With nothing kept, the stand-in for Claude answers with the first top
  // it is offered, which replaces the planned shirt.
  const white = page.getByRole('button', { name: 'Change White cotton shirt' });
  await expect(white).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toHaveCount(0);
  await page.reload();
  await expect(white).toBeVisible();
  await expect(wear).toBeEnabled();
});

test('incomplete and empty plans survive a reload, and wearing records the day', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await page.getByRole('button', { name: 'Remove top', exact: true }).click();
  await expectSaved(page);
  await page.reload();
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
  await expect(page.getByRole('button', { name: 'Wear this' })).toHaveCount(0);
  await expect(page.getByText('Worn today', { exact: true })).toHaveCount(0);
  await scan(page);

  await emptySlot(page, 'top').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: blueOxfordShirt })
    .click();
  await emptySlot(page, 'bottom').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: navyChinos })
    .click();
  await page.getByRole('button', { name: 'Wear this', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Today, dressed.' }),
  ).toBeVisible();
  await expect(dayLink(page, 'Today')).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(page.getByText('Worn today', { exact: true })).toBeVisible();
});

test('a garment starting point replaces the plan and stays on today after wearing', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await mainTab(page, 'Wardrobe').click();
  await page.getByRole('link', { name: whiteCottonShirt }).click();
  await page.getByRole('link', { name: 'Build an outfit' }).click();
  await page
    .getByRole('button', { name: 'Suggest around kept pieces', exact: true })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
  await expectSaved(page);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change Navy chinos' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Wear this', exact: true }).click();
  await expect(page.getByText('Worn today', { exact: true })).toBeVisible();
  await expect(dayLink(page, 'Today')).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(page.getByText('Worn today', { exact: true })).toBeVisible();
});

test('tomorrow keeps its own plan across day changes and never records wear', async ({
  page,
}) => {
  const { today } = await signInTo(page, 'planned');
  await dayLink(page, 'Tomorrow').click();
  await expect(dayLink(page, 'Today')).toContainText(dayMonth(today));
  await expect(dayLink(page, 'Tomorrow')).toContainText(
    dayMonth(addDays(localDate(today), 1)),
  );
  await expect(page.getByRole('button', { name: 'Wear this' })).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Suggest an outfit', exact: true })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  await expectSaved(page);
  await scan(page);

  // A manual change saves on its own and leaves today alone.
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Remove shoes', exact: true }).click();
  await expectSaved(page);
  await expect(page.getByRole('button', { name: 'Wear this' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Add shoes' })).toBeVisible();
  await dayLink(page, 'Today').click();
  await expect(page.getByRole('button', { name: 'Wear this' })).toBeVisible();
  await expect(page.getByText('Worn today', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White trainers' }),
  ).toHaveCount(0);
  await dayLink(page, 'Tomorrow').click();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add shoes' })).toBeVisible();
  await mainTab(page, 'Outfits').click();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
  await expect(
    page.getByRole('heading', { name: 'Blue and navy' }),
  ).toBeVisible();
});

test('tomorrow explains a piece that today’s planned wear sends to the wash', async ({
  page,
}) => {
  await signInTo(page, 'projected');
  await dayLink(page, 'Tomorrow').click();
  await expect(
    page.getByText(
      'A piece will need washing after today’s planned wear. Choose another for tomorrow.',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'Use these pieces anyway' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Suggest another', exact: true }),
  ).toBeEnabled();
  await scan(page);
  await mainTab(page, 'Laundry').click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Laundry' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Back clean: Blue Oxford shirt' }),
  ).toHaveCount(0);
});

test('a dress takes the place of the top and bottom and saves as a whole outfit', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await page.getByRole('button', { name: 'Wear a dress' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Choose dress' }),
  ).toBeFocused();
  await dialog.getByRole('button', { name: greenLinenDress }).click();
  await expect(
    page.getByRole('button', { name: 'Change Green linen dress' }),
  ).toBeFocused();
  for (const slot of ['Top', 'Bottom']) {
    await expect(
      page.getByRole('region', { name: slot, exact: true }),
    ).toHaveCount(0);
  }
  await expect(page.getByRole('button', { name: 'Add top' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add bottom' })).toBeVisible();
  await scan(page);
  await page.getByRole('button', { name: 'Save as a reusable outfit' }).click();
  await dialog
    .getByRole('textbox', { name: 'Outfit name' })
    .fill('Linen dress day');
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(
    page.getByText('Saved to your outfits.', { exact: true }),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Remove dress', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(emptySlot(page, 'bottom')).toBeFocused();
  await expect(emptySlot(page, 'top')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Wear a dress' }),
  ).toBeVisible();
  await mainTab(page, 'Outfits').click();
  await expect(
    page.getByRole('heading', { name: 'Linen dress day' }),
  ).toBeVisible();
});
