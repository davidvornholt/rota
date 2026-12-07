import { expect, test } from '@playwright/test';
import {
  expectSaved,
  routeServerCall,
  scan,
  suggestionRequestId,
  swapPiece,
} from './pages.ts';
import { claudeCalls, claudeWill, signInTo } from './sign-in.ts';

// Suggestions run as background jobs on the server, which asks the suite's
// stand-in for Claude. The journeys hold or fail its answer, or the
// browser's requests to the server.

const choosing = /Choosing an outfit/u;
const suggested = /Outfit suggested/u;

test('a slow suggestion announces progress and resumes after reload without starting another job', async ({
  page,
}) => {
  const { memberId } = await signInTo(page, 'planned');
  await claudeWill(page, memberId, 'hold');
  let starts = 0;
  await routeServerCall(page, 'suggestionStart', (route) => {
    starts += 1;
    return route.continue();
  });
  await page.getByRole('button', { name: 'Suggest another' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: choosing }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeVisible();
  await scan(page);
  await page.reload();
  await expect(
    page.getByRole('status').filter({ hasText: choosing }),
  ).toBeVisible();
  await claudeWill(page, memberId, 'answer');
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White trainers' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wear this' })).toBeEnabled();
  expect(starts).toBe(1);
  expect(await claudeCalls(page, memberId)).toBe(1);
});

test('a lost start response retries the same request and generates once', async ({
  page,
}) => {
  const { memberId } = await signInTo(page, 'planned');
  const ids: Array<string> = [];
  await routeServerCall(page, 'suggestionStart', async (route) => {
    ids.push(suggestionRequestId(route));
    if (ids.length === 1) {
      // The server starts the job, but its answer never arrives.
      await route.fetch();
      await route.abort('connectionreset');
    } else {
      await route.continue();
    }
  });
  await page.getByRole('button', { name: 'Suggest another' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  expect(ids).toHaveLength(2);
  expect(ids[0]).not.toBe('');
  expect(new Set(ids).size).toBe(1);
  await expect(
    page.getByRole('button', { name: 'Change White trainers' }),
  ).toBeVisible();
  expect(await claudeCalls(page, memberId)).toBe(1);
});

test('a lost status check retries without another generation', async ({
  page,
}) => {
  const { memberId } = await signInTo(page, 'planned');
  let checks = 0;
  await routeServerCall(page, 'suggestionStatus', (route) => {
    checks += 1;
    return checks === 1 ? route.abort('connectionreset') : route.continue();
  });
  await page.getByRole('button', { name: 'Suggest another' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  expect(checks).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('button', { name: 'Wear this' })).toBeEnabled();
  expect(await claudeCalls(page, memberId)).toBe(1);
});

test('a failed suggestion keeps the chosen pieces and can be tried again', async ({
  page,
}) => {
  const { memberId } = await signInTo(page, 'planned');
  await claudeWill(page, memberId, 'fail');
  await swapPiece(page, 'Blue Oxford shirt', 'White cotton shirt');
  await expectSaved(page);
  const suggest = page.getByRole('button', {
    name: 'Suggest around kept pieces',
  });
  await suggest.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White trainers' }),
  ).toHaveCount(0);
  await expect(suggest).toBeEnabled();
  await scan(page);
  await claudeWill(page, memberId, 'answer');
  await suggest.click();
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White trainers' }),
  ).toBeVisible();
  await expect(page.getByText('Worn today', { exact: true })).toHaveCount(0);
});

for (const status of [502, 424]) {
  test(`a suggestion the server refuses with ${status} keeps the outfit and can be tried again`, async ({
    page,
  }) => {
    await signInTo(page, 'planned');
    let refuse = true;
    await routeServerCall(page, 'suggestionStart', (route) =>
      refuse ? route.fulfill({ status, body: '' }) : route.continue(),
    );
    await page.getByRole('button', { name: 'Suggest another' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Wear this' })).toBeEnabled();
    await scan(page);
    refuse = false;
    await page.getByRole('button', { name: 'Suggest another' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: suggested }),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

test('recovering a finished suggestion keeps an outfit chosen after it', async ({
  page,
}) => {
  const { memberId, today } = await signInTo(page, 'planned');
  let requestId = '';
  await routeServerCall(page, 'suggestionStart', (route) => {
    requestId = suggestionRequestId(route);
    return route.continue();
  });
  await page.getByRole('button', { name: 'Suggest another' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  expect(requestId).not.toBe('');
  await swapPiece(page, 'White cotton shirt', 'Blue Oxford shirt');
  await expectSaved(page);
  // The tab still remembers the finished job, as after a lost answer.
  await page.evaluate(
    ([key, id]) => sessionStorage.setItem(key, id),
    [`rota-suggestion-${today}`, requestId],
  );
  await page.reload();
  // The page finds the finished job again, and keeps the later choice.
  await expect(
    page.getByRole('status').filter({ hasText: suggested }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toHaveCount(0);
  expect(await claudeCalls(page, memberId)).toBe(1);
});
