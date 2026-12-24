import { expect, test } from '@playwright/test';
import { dayLink, emptySlot, expectSaved, mainTab, scan } from './pages.ts';
import { signInTo } from './sign-in.ts';

// What the planning page says about a piece that needs washing or was worn
// since washing, on today and on tomorrow.

const whiteCottonShirt = /^White cotton shirt/u;
const blueOxfordShirt = /^Blue Oxford shirt/u;
const navyChinos = /^Navy chinos/u;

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

test('only today offers to wear a piece with a concern anyway', async ({
  page,
}) => {
  // The Blue Oxford shirt has been worn once since washing.
  await signInTo(page, 'worn');
  const wornShirt = page.getByText(
    'Blue Oxford shirt has been worn since washing.',
  );
  const anyway = page.getByRole('checkbox', {
    name: 'Wear these pieces anyway',
  });
  await page
    .getByRole('checkbox', { name: 'Freshly washed top today' })
    .check();
  await expect(wornShirt).toBeVisible();
  await expect(anyway).toBeVisible();

  // Today's plan gets another top, so today's wear doesn't send the shirt to
  // the wash before tomorrow.
  await page.getByRole('button', { name: 'Change Blue Oxford shirt' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: whiteCottonShirt })
    .click();
  await expectSaved(page);
  await dayLink(page, 'Tomorrow').click();
  await expect(
    page.getByRole('heading', { name: 'Tomorrow starts here.' }),
  ).toBeVisible();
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
  await page
    .getByRole('checkbox', { name: 'Freshly washed top tomorrow' })
    .check();
  await expect(wornShirt).toBeVisible();
  await expect(anyway).toHaveCount(0);
});
