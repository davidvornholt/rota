import { readFile } from 'node:fs/promises';
import type * as playwright from '@playwright/test';
import { expect, test } from '@playwright/test';
import { gate, mainTab, scan } from './pages.ts';
import { signInTo } from './sign-in.ts';

const oneWaiting = /· 1 waiting/u;
const pasteShortcut = /^(?:Control|Meta)\+V$/u;

// Photos go to the real upload endpoint. The stand-in for Claude never
// answers a photo, so an accepted photo stays at "Looking at the photo".
// Routing the upload only forces a slow answer or a failure.

const uploads = '**/api/garments/upload';
const picturePath = new URL('./garment.png', import.meta.url).pathname;
const tooLarge = 413;
const seeOther = 303;
const linkMessage =
  'That is a link to a picture, not the picture itself. Copy the image, then paste it here.';
const looking = 'Looking at the photo …';

const openWardrobe = async (
  page: playwright.Page,
  scenario: 'planned' | 'empty',
) => {
  await signInTo(page, scenario);
  await mainTab(page, 'Wardrobe').click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Wardrobe' }),
  ).toBeVisible();
};

/** The garment picture as base64, for building files inside the page. */
const pictureBase64 = async () =>
  (await readFile(picturePath)).toString('base64');

/** Puts the garment picture on the system clipboard. */
const copyPicture = async (page: playwright.Page) =>
  page.evaluate(
    async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      await navigator.clipboard.write([
        new ClipboardItem({
          'image/png': new Blob([bytes], { type: 'image/png' }),
        }),
      ]);
    },
    await pictureBase64(),
  );

/** Sends a drag of the garment picture over the page, as a file manager would. */
const drag = async (
  page: playwright.Page,
  type: 'dragenter' | 'drop',
  mime: string,
) =>
  page.evaluate(
    (sent) => {
      const bytes = Uint8Array.from(atob(sent.base64), (char) =>
        char.charCodeAt(0),
      );
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], 'garment', { type: sent.mime }));
      document.body.dispatchEvent(
        new DragEvent(sent.type, {
          dataTransfer: transfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { type, mime, base64: await pictureBase64() },
  );

const pasteText = (page: playwright.Page, text: string) =>
  page.evaluate((pasted) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', pasted);
    document.body.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('a picture pasted with the keyboard joins the queue at once', async ({
  page,
}) => {
  await openWardrobe(page, 'planned');
  const held = gate();
  await page.route(uploads, async (route) => {
    await held.opened;
    await route.continue();
  });
  await copyPicture(page);
  await page.keyboard.press('ControlOrMeta+V');

  const queue = page.getByRole('region', { name: 'Waiting to join' });
  await expect(queue.getByRole('listitem')).toHaveCount(1);
  await expect(queue.getByRole('status')).toHaveText('Sending the photo …');
  await expect(page.getByText(oneWaiting)).toBeVisible();
  await scan(page);

  held.release();
  await expect(queue.getByRole('status')).toHaveText(looking);
  await expect(queue.getByRole('listitem')).toHaveCount(1);
  // The photo is the server's now, so it is still waiting after a reload.
  await page.reload();
  await expect(queue.getByRole('status')).toHaveText(looking);
});

test('the paste button reads the clipboard and names its shortcut', async ({
  page,
}) => {
  await openWardrobe(page, 'planned');
  const paste = page.getByRole('button', { name: 'Paste', exact: true });
  await expect(paste).toHaveAttribute('aria-keyshortcuts', pasteShortcut);

  await page.evaluate(() => navigator.clipboard.writeText('Navy wool coat'));
  await paste.click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'no picture in it' }),
  ).toBeVisible();

  await copyPicture(page);
  await paste.click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Waiting to join' }).getByRole('status'),
  ).toHaveText(looking);
});

test('a photo that did not go through can be sent again or removed', async ({
  page,
}) => {
  await openWardrobe(page, 'planned');
  // The connection drops, then the photo goes through; the next is refused
  // as too large; the last meets an expired session, which the route guard
  // sends to sign in.
  const answers: Array<'drop' | 'send' | typeof tooLarge | typeof seeOther> = [
    'drop',
    'send',
    tooLarge,
    seeOther,
  ];
  const sent = gate();
  await page.route(uploads, async (route) => {
    const answer = answers.shift();
    if (answer === 'drop') {
      await route.abort('internetdisconnected');
    } else if (answer === tooLarge) {
      await route.fulfill({
        status: tooLarge,
        body: 'That photo is too large.',
        contentType: 'text/plain; charset=utf-8',
      });
    } else if (answer === seeOther) {
      await route.fulfill({
        status: seeOther,
        body: '',
        headers: { location: '/login' },
      });
    } else {
      await sent.opened;
      await route.continue();
    }
  });
  const queue = page.getByRole('region', { name: 'Waiting to join' });
  const queueHeading = page.getByRole('heading', { name: 'Waiting to join' });
  const choose = page.getByLabel('Choose photos');

  await choose.setInputFiles(picturePath);
  await expect(queue.getByRole('alert')).toHaveText(
    'The photo could not be sent. Check the connection and try again.',
  );
  await scan(page);
  await queue.getByRole('button', { name: 'Try again' }).click();
  await expect(queue.getByRole('status')).toBeFocused();
  await expect(queue.getByRole('status')).toHaveText('Sending the photo …');
  // The server's card replaces the sent photo's; focus stays in the queue.
  sent.release();
  await expect(queueHeading).toBeFocused();
  await expect(queue.getByRole('status')).toHaveText(looking);

  await choose.setInputFiles(picturePath);
  const refused = queue
    .getByRole('listitem')
    .filter({ hasText: 'That photo is too large.' });
  await expect(refused).toBeVisible();
  await scan(page);
  // Sending a refused photo again would be refused again.
  await expect(refused.getByRole('button', { name: 'Try again' })).toHaveCount(
    0,
  );
  await refused.getByRole('button', { name: 'Remove' }).click();
  await expect(refused).toHaveCount(0);
  await expect(queueHeading).toBeFocused();
  await expect(queue.getByRole('listitem')).toHaveCount(1);

  await choose.setInputFiles(picturePath);
  const signedOut = queue
    .getByRole('listitem')
    .filter({ hasText: 'You were signed out' });
  await expect(signedOut).toBeVisible();
  await expect(
    signedOut.getByRole('button', { name: 'Try again' }),
  ).toHaveCount(0);
  await scan(page);
  expect(answers).toHaveLength(0);
});

test('pictures dragged over the page can be dropped anywhere', async ({
  page,
}) => {
  await openWardrobe(page, 'planned');
  const overlay = page.getByText('Drop to add');

  await drag(page, 'dragenter', 'image/png');
  await expect(overlay).toBeVisible();
  await scan(page);
  await drag(page, 'drop', 'image/png');
  await expect(overlay).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Waiting to join' }).getByRole('status'),
  ).toHaveText(looking);

  await drag(page, 'dragenter', 'application/pdf');
  await drag(page, 'drop', 'application/pdf');
  await expect(page.getByRole('alert')).toHaveText(
    'Only pictures can be added to the wardrobe. Paste or drop a photo of the garment.',
  );
});

test('a pasted link explains itself, and a paste into a text field stays there', async ({
  page,
}) => {
  await openWardrobe(page, 'empty');
  await expect(page.getByText('or paste or drop a picture')).toBeVisible();

  await pasteText(page, 'https://shop.example/oxford-shirt.jpg');
  const notice = page.getByRole('alert');
  await expect(notice).toHaveText(linkMessage);
  await scan(page);
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Wardrobe' })).toBeFocused();

  // The wardrobe page has no text field of its own today, so the test adds
  // one: a paste into a field must stay the field's.
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.setAttribute('aria-label', 'A text field');
    document.querySelector('main')?.append(field);
  });
  await page.evaluate(() =>
    navigator.clipboard.writeText('https://shop.example/oxford-shirt.jpg'),
  );
  const field = page.getByRole('textbox', { name: 'A text field' });
  await field.focus();
  await page.keyboard.press('ControlOrMeta+V');
  await expect(field).toHaveValue('https://shop.example/oxford-shirt.jpg');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Waiting to join' }),
  ).toHaveCount(0);
});
