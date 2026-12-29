import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import type * as playwright from '@playwright/test';
import { expect } from '@playwright/test';
import {
  addDays,
  formatDayMonth,
  type LocalDate,
  localDate,
} from '../src/shared/time/local-date.ts';

/** Fails on any automated WCAG 2.2 AA violation, at the page's width and a phone's. */
export const scan = async (page: playwright.Page) => {
  expect(await scanWcag22AaViolations(page)).toEqual([]);
};

/** A date as the app shows it in short, such as "7 Dec". */
export const dayMonth = (date: string) => formatDayMonth(localDate(date));

/** A tab in the app shell's main navigation. */
export const mainTab = (page: playwright.Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name, exact: true });

/** The Today or Tomorrow link of the planning page's day switcher. */
export const dayLink = (page: playwright.Page, name: 'Today' | 'Tomorrow') =>
  page
    .getByRole('navigation', { name: 'Outfit day' })
    .getByRole('link', { name, exact: true });

/**
 * An outfit slot with nothing picked yet. Its name is the two lines it shows:
 * the prompt and the "Add" caption.
 */
export const emptySlot = (
  scope: playwright.Locator | playwright.Page,
  slot: 'top' | 'bottom',
) =>
  scope.getByRole('button', {
    name: `Choose a piece Add ${slot}`,
    exact: true,
  });

/** Picks one of an outfit card's actions from its More actions menu. */
export const chooseOutfitAction = async (
  page: playwright.Page,
  outfit: string,
  action: 'Edit' | 'Share as picture' | 'Delete',
) => {
  await page
    .getByRole('button', { name: `More actions for ${outfit}`, exact: true })
    .click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
};

/** Swaps the piece in a slot of the outfit on screen for another one. */
export const swapPiece = async (
  page: playwright.Page,
  from: string,
  to: string,
) => {
  await page.getByRole('button', { name: `Change ${from}` }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp(`^${to}`, 'u') })
    .click();
};

/** The planning page's autosave status once the latest edit is stored. */
export const expectSaved = (page: playwright.Page) =>
  expect(page.getByLabel('Plan saving status')).toContainText('Saved for');

/**
 * The server functions the journeys hold back or fail, told apart by the
 * names of the arguments they send.
 */
const serverCalls = {
  planningChange: '["date","change"]',
  suggestionStart: '["date","entries","requestId"]',
  suggestionStatus: '["date","requestId"]',
  garmentCare: '["id","care"]',
  dayLog: '["date","entries","source"]',
} as const;

export type ServerCall = keyof typeof serverCalls;

/**
 * Routes one server function's requests to `handler`, to force a failure or a
 * slow answer, and lets every other request through. `route.continue()` in
 * the handler sends the request on to the real server.
 */
export const routeServerCall = (
  page: playwright.Page,
  call: ServerCall,
  handler: (route: playwright.Route) => Promise<void> | void,
) =>
  page.route('**/_serverFn/**', async (route) => {
    const request = route.request();
    const payload =
      request.method() === 'GET'
        ? (new URL(request.url()).searchParams.get('payload') ?? '')
        : (request.postData() ?? '');
    if (payload.includes(`"k":${serverCalls[call]}`)) {
      await handler(route);
    } else {
      await route.fallback();
    }
  });

/** A promise with its resolver, to hold a routed request until the test lets it go. */
export const gate = () => {
  let release: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { opened, release };
};

const uuids = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gu;

/** The request id a suggestion start sends, its last argument. */
export const suggestionRequestId = (route: playwright.Route) => {
  const request = route.request();
  const payload =
    request.method() === 'GET'
      ? (new URL(request.url()).searchParams.get('payload') ?? '')
      : (request.postData() ?? '');
  return payload.match(uuids)?.at(-1) ?? '';
};

/**
 * Focuses a control as the keyboard would. A tooltip opens on focus only when
 * the focus is visible, which a pointer sign-in leaves off until a key goes down.
 */
export const keyboardFocus = async (control: playwright.Locator) => {
  await control.page().keyboard.press('Shift');
  await control.focus();
};

/**
 * Lets a page load as it would have the evening before: until the page's
 * routes are removed, the server answers as if yesterday were its day.
 */
export const showEveningBefore = (page: playwright.Page, today: LocalDate) => {
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);
  const dayLater = (text: string) =>
    text.replaceAll(today, tomorrow).replaceAll(yesterday, today);
  const dayEarlier = (text: string) =>
    text.replaceAll(today, yesterday).replaceAll(tomorrow, today);
  return page.route('**/_serverFn/**', async (route) => {
    const request = route.request();
    const postData = request.postData();
    const response = await route.fetch({
      url: dayLater(request.url()),
      ...(postData === null ? {} : { postData: dayLater(postData) }),
    });
    await route.fulfill({ response, body: dayEarlier(await response.text()) });
  });
};

/** What a tab does when the wearer returns to it. */
export const lookAgain = (page: playwright.Page) =>
  page.evaluate(() => globalThis.dispatchEvent(new Event('visibilitychange')));
