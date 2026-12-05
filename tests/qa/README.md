# Independent acceptance checks

Run against a disposable, freshly seeded demo server on loopback. The API harness changes stock for EK-915 and creates fictional customers and orders. Start with an empty isolated database for each full run. Use different databases for the server runtime suite and browser server.

```sh
npm ci --prefix server
# Configure TEST_DB_HOST, TEST_DB_PORT, TEST_DB_USER, TEST_DB_PASSWORD,
# and a fresh TEST_DB_NAME beginning with eyekart_test.
NODE_ENV=test EYEKART_MODE=demo STORAGE_PROVIDER=DISABLED MPESA_ENVIRONMENT=DISABLED \
  HOST=127.0.0.1 PORT=3324 CORS_ORIGIN=http://127.0.0.1:3324 node server/src/server.js --seed
```

In another terminal, install Playwright and axe-core into a disposable tool directory and install its Chromium. Set QA_CHROMIUM to use an existing compatible Chromium.

```sh
node --test tests/qa/api.test.cjs
NODE_PATH=/path/to/qa-tools/node_modules node --test tests/qa/browser.test.cjs
```

Set QA_ORIGIN if the port differs. The harness checks loopback, demo mode and readiness before writes. Run `npm test` separately on an isolated test database for repository-owned API, migrations, inventory, payment, admin and clinical checks. See [QA_REGISTER.md](../../docs/enterprise/QA_REGISTER.md) for the exact tested revisions and outstanding gates.

For QA-04, point the live-mode harness at a separate disposable loopback PostgreSQL instance or database. Start the application with production and live mode, strict database TLS, simulated QA-only configuration values, providers disabled and fresh migrations. Do not seed that database. The test creates a fictional account and checks the disabled payment paths.

```sh
QA_LIVE_ORIGIN=http://127.0.0.1:3327 node --test tests/qa/live.test.cjs
```

For a repeatable mobile homepage lab sample, run the local Lighthouse CLI on the same isolated demo instance.

```sh
CHROME_PATH=/path/to/chromium lighthouse http://127.0.0.1:3324/ \
  --only-categories=performance --output=json --output-path=/tmp/eyekart-home-lab.json \
  --chrome-flags="--headless --no-sandbox --disable-dev-shm-usage"
```

For desktop add `--preset=desktop`. Use a fresh browser profile and record the application revision, form factor, LCP, CLS, TBT, transfer size and run count. These are lab observations.

To review a standalone storefront branch before integration, serve that checkout on loopback with its static server and set QA_STOREFRONT_ORIGIN. These checks cover navigation behavior without making commerce claims.

```sh
QA_STOREFRONT_ORIGIN=http://127.0.0.1:3330 NODE_PATH=/path/to/qa-tools/node_modules \
  node --test tests/qa/navigation.test.cjs
```

To exercise the enabled upload workflow, start a separate fresh demo instance with `STORAGE_PROVIDER=LOCAL` and a disposable `STORAGE_UPLOAD_DIR`. Select just that test, since the normal suite expects storage to be disabled.

```sh
QA_ENABLED_STORAGE=1 QA_ORIGIN=http://127.0.0.1:3331 NODE_PATH=/path/to/qa-tools/node_modules \
  node --test --test-name-pattern='enabled local storage' tests/qa/browser.test.cjs
```

For the integrated camera lifecycle and mobile accessibility checks, use a demo with local storage, then run the following. The camera test uses Chromium’s simulated camera.

```sh
QA_ORIGIN=http://127.0.0.1:3000 NODE_PATH=/path/to/qa-tools/node_modules \
  node --test tests/qa/vto-consent.test.cjs tests/qa/storefront-accessibility.test.cjs
```

For C01, start the local demo with migration 012 and a private `DEMO_RESET_MAILBOX` outside the checkout. Set the same mailbox path for the test process. The test creates a disposable synthetic customer and verifies the recovery form through sign-in with the replacement password.

```sh
QA_ORIGIN=http://127.0.0.1:3000 NODE_PATH=/path/to/qa-tools/node_modules \
  node --test tests/qa/password-recovery.test.cjs
```
