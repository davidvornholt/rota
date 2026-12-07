import { expect, test } from '@playwright/test';
import { keyboardFocus, scan } from './pages.ts';
import { becomeAdmin, seedWardrobe, signInTo } from './sign-in.ts';

// What an administrator sees: the people of the family and their access,
// the footer shortcuts, and the usage estimates.

const blueOxfordShirt = /^Blue Oxford shirt/u;
const personPage = /^\/people\/[0-9a-f-]{36}$/u;

test('the People shortcut opens your own editable wardrobe, and other administrators stay read-only', async ({
  page,
}) => {
  const { memberId } = await signInTo(page, 'planned');
  await becomeAdmin(page, memberId);
  await page.goto('/people');
  const own = page.getByRole('link', { name: 'Open my wardrobe' });
  await expect(own).toHaveAttribute('href', '/wardrobe');
  await expect(
    page.getByRole('link', { name: 'View Sam’s wardrobe' }),
  ).toHaveAttribute('href', personPage);
  await keyboardFocus(own);
  await expect(page.getByRole('tooltip')).toHaveText('Open my wardrobe');
  await scan(page);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/wardrobe');
  await expect(page.getByRole('link', { name: blueOxfordShirt })).toBeVisible();
});

test('access controls stay in a disclosure and keep explicit actions', async ({
  page,
}) => {
  const { memberId } = await signInTo(page, 'planned');
  // A family member without administrator rights, whose access can change.
  const name = `Robin ${crypto.randomUUID().slice(0, 8)}`;
  await seedWardrobe(page, 'empty', { name });
  await becomeAdmin(page, memberId);
  await page.goto('/people');
  const person = page.getByRole('listitem').filter({
    has: page.getByRole('link', { name: `View ${name}’s wardrobe` }),
  });
  // Robin hasn't joined yet, so a new invitation stands in for recovery.
  const recover = person.getByRole('button', { name: 'Replace invitation' });
  await expect(recover).not.toBeVisible();
  await person.getByText('Manage access', { exact: true }).click();
  await expect(recover).toBeVisible();
  await expect(
    person.getByRole('button', { name: 'Suspend access' }),
  ).toBeVisible();
  await scan(page);
});

test('footer shortcuts expose names and tooltips to keyboard users', async ({
  page,
}) => {
  const { memberId } = await signInTo(page, 'planned');
  await becomeAdmin(page, memberId);
  await page.reload();
  const footer = page.getByRole('contentinfo');
  // The People shortcut appears once the page knows who is signed in.
  await expect(footer.getByRole('link', { name: 'People' })).toBeVisible();
  const passkeys = footer.getByRole('link', { name: 'Passkeys' });
  // The server's page shows the shortcuts before they can explain
  // themselves, so focus them again until the page has taken over.
  await expect(async () => {
    await passkeys.blur();
    await keyboardFocus(passkeys);
    await expect(page.getByRole('tooltip')).toHaveText('Passkeys', {
      timeout: 1000,
    });
  }).toPass();
  await page.keyboard.press('Tab');
  await expect(footer.getByRole('link', { name: 'People' })).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText('People');
  await page.keyboard.press('Tab');
  await expect(footer.getByRole('button', { name: 'Sign out' })).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText('Sign out');
  await scan(page);
});

test('usage explains its estimates without editable price controls', async ({
  page,
}) => {
  const { memberId } = await signInTo(page, 'planned');
  await becomeAdmin(page, memberId);
  await page.goto('/people');
  await expect(
    page.getByText('Estimates use published rates defined in code', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save prices' })).toHaveCount(
    0,
  );
  await page.getByLabel('Period').selectOption('7');
  await expect(page.getByLabel('Period')).toHaveValue('7');
  await scan(page);
});
