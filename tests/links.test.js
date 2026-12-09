const test = require('node:test');
const assert = require('node:assert');
const { openApp } = require('./helpers');

const display = (app, id) => app.page.evaluate(i => getComputedStyle(document.getElementById(i)).display, id);

test('plain link: customer page only, staff button hidden, saved staff session ignored', async () => {
  const preload = () => { try { localStorage.setItem('jaymart_mdm_session_v1', JSON.stringify({ sessionToken: 'x', expiresAt: Date.now() + 1e7, staffName: 'A', staffId: '1' })); } catch (e) {} };
  const app = await openApp('', preload);
  const verifyCalls = [];
  app.page.on('request', r => { if ((r.postData() || '').includes('verifySession')) verifyCalls.push(1); });
  await app.page.waitForTimeout(1500);
  assert.strictEqual(verifyCalls.length, 0);          // ไม่ตรวจ/ไม่เปิด session พนักงานบนลิงก์ปกติ
  assert.strictEqual(await display(app, 'navBtn'), 'none');
  assert.notStrictEqual(await display(app, 'deviceSelectSection'), 'none');
  assert.strictEqual(await display(app, 'staffLoginBox'), 'none');
  assert.strictEqual(await display(app, 'staffDashboard'), 'none');
  await app.close();
});

test('staff link (?staff=1): opens the staff-ID login directly', async () => {
  const app = await openApp('?staff=1');
  await app.page.waitForTimeout(1800);
  assert.notStrictEqual(await display(app, 'staffLoginBox'), 'none');
  assert.notStrictEqual(await display(app, 'navBtn'), 'none');
  assert.strictEqual(await display(app, 'deviceSelectSection'), 'none');
  await app.close();
});

test('case link (?ref=..&row=..): opens the staff login, then the case', async () => {
  const app = await openApp('?ref=MDM-A&row=5');
  await app.page.waitForTimeout(1800);
  assert.notStrictEqual(await display(app, 'staffLoginBox'), 'none');
  assert.deepStrictEqual(await app.page.evaluate(() => window.redirectAfterLogin), { ref: 'MDM-A', row: '5' });
  await app.close();
});
