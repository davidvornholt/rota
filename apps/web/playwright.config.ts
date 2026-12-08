import { createBrowserTestConfig } from '@davidvornholt/browser-testing/playwright-config';
import { appOrigin } from './browser/addresses.ts';

const config = createBrowserTestConfig({
  baseUrl: appOrigin,
  webServerCommand: 'bun --env-file=.env.local browser/serve.ts',
});

// Trial of davidvornholt/standards#650: a quarter more workers than cores on CI.
export default {
  ...config,
  ...(config.workers === undefined ? {} : { workers: '125%' }),
};
