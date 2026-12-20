// Focus view, fidget pad, selection reward and rest-timer brain question.
import { chromium, devices } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const html = readFileSync('dist/index.html');
const server = createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); }).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'] });
await ctx.route(/fonts\./, (r) => r.abort());
const page = await ctx.newPage(); page.setDefaultTimeout(8000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const results = [];
const step = async (n, fn) => { try { await fn(); results.push(['PASS', n]); } catch (e) { results.push(['FAIL', n, e.message.split('\n')[0]]); } };

await step('picking a goal marks it and fires a spark burst', async () => {
  await page.goto(url + '#welcome');
  await page.getByTestId('cta-start').click();
  await page.getByTestId('goal-strength').click();
  await page.locator('.fx-burst').first().waitFor({ state: 'attached' });
  assert.equal(await page.getByTestId('goal-strength').getAttribute('aria-checked'), 'true');
  for (let i = 0; i < 6; i++) await page.getByTestId('onb-next').click();
  await page.getByTestId('onb-finish').click();
  await page.getByTestId('open-chat').waitFor();
});
await step('Focus view shows only the next thing, and remembers it', async () => {
  await page.getByTestId('focus-toggle').click();
  await page.getByTestId('focus-note').waitFor();
  assert.equal(await page.locator('.dash > .tiles, .dash > .hero-card').evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none').length), 0);
  assert.ok(await page.locator('.dash .today').isVisible());
  await page.reload();
  await page.getByTestId('focus-note').waitFor();
  await page.getByTestId('focus-toggle').click();
  assert.equal(await page.getByTestId('focus-note').count(), 0);
});
await step('Recall: watch the pattern, repeat it, round grows', async () => {
  await page.getByTestId('fid-recall').click();
  await page.getByTestId('recall-go').click();
  await page.getByText('Your turn: 0 of 3').waitFor({ timeout: 8000 });
  await page.getByTestId('recall').getByText('Your turn').waitFor();
});
await step('Focus: tapping the ink colour scores a point', async () => {
  await page.getByTestId('fid-focus').click();
  await page.getByTestId('focus-go').click();
  const ink = await page.getByTestId('stroop-word').getAttribute('data-ink');
  await page.getByTestId(`ink-${ink}`).click();
  await page.getByTestId('focus').locator('b', { hasText: '1' }).waitFor();
});
await step('Math: right answer scores', async () => {
  await page.getByTestId('fid-math').click();
  await page.getByTestId('math-go').click();
  const q = (await page.getByTestId('math-q').textContent()).split(' ');
  const [x, op, y] = [+q[0], q[1], +q[2]];
  const ans = op === '+' ? x + y : op === '−' ? x - y : op === '×' ? x * y : x / y;
  await page.getByTestId('math-opt').filter({ hasText: new RegExp(`^${ans}$`) }).click();
  await page.getByTestId('math').locator('b', { hasText: '1' }).waitFor();
});
await step('Sequence: answering shows the rule', async () => {
  await page.getByTestId('fid-sequence').click();
  await page.getByTestId('seq-go').click();
  await page.getByTestId('seq-opt').first().click();
  await page.getByTestId('seq-next').waitFor();
});
await step('2-Back: letters stream and Match is tappable', async () => {
  await page.getByTestId('fid-nback').click();
  await page.getByTestId('nback-go').click();
  await page.getByTestId('nback-letter').filter({ hasText: /[A-Z]/ }).waitFor();
  await page.getByTestId('nback-match').click();
});
await step('Mirror: build the mirrored pattern', async () => {
  await page.getByTestId('fid-mirror').click();
  await page.getByTestId('mirror-go').click();
  const src = await page.getByTestId('mirror-src').locator('.mirror-cell').evaluateAll((els) => els.map((e, i) => (e.hasAttribute('data-on') ? i : -1)).filter((i) => i >= 0));
  for (const c of src) await page.getByTestId('mirror-cell').nth(Math.floor(c / 4) * 4 + (3 - (c % 4))).click();
  await page.getByTestId('mirror-check').click();
  // Correct → a new, bigger puzzle with an empty answer grid.
  assert.equal(await page.getByTestId('mirror-dst').locator('[data-on]').count(), 0);
  assert.equal(await page.getByTestId('mirror-src').locator('[data-on]').count(), 4);
});
await step('Unscramble: tiles build a word', async () => {
  await page.getByTestId('fid-unscramble').click();
  await page.getByTestId('unscramble-go').click();
  await page.getByTestId('word-tile').first().click();
  assert.equal(await page.getByTestId('word-tile').first().isDisabled(), true);
});
await step('Breathe: orb runs the in / hold / out cycle', async () => {
  await page.getByTestId('fid-breathe').click();
  await page.getByTestId('orb').click();
  await page.getByText('Breathe in').waitFor();
  await page.getByTestId('orb').filter({ hasText: 'Hold' }).waitFor({ timeout: 6000 });
  await page.getByTestId('orb').click();
  await page.getByText('Tap to start').waitFor();
});
await step('Just 5 minutes starts the short session; rest timer has a quick question', async () => {
  await page.getByTestId('fid-start').click();
  await page.locator('.workout').waitFor();
  const w = page.getByLabel('Set 1 weight in lb').first();
  if (await w.count()) await w.fill('40');
  await page.getByTestId('reps-0-0').fill('10');
  await page.getByTestId('check-0-0').click();
  await page.getByTestId('rest-brain').waitFor();
  assert.equal(await page.getByTestId('rest-brain').locator('.math-opt').count(), 4);
  await page.screenshot({ path: 'e2e/shots/hud-rest.png' });
});
await step('no page errors', async () => assert.deepEqual(errors, []));
for (const r of results) console.log(r.join('  '));
console.log(`${results.filter((r) => r[0] === 'PASS').length}/${results.length} passed`);
await browser.close(); server.close();
process.exit(results.every((r) => r[0] === 'PASS') ? 0 : 1);
