const test = require('node:test');
const assert = require('node:assert');
const { openApp } = require('./helpers');

let app;
test.before(async () => { app = await openApp(); });
test.after(async () => { await app.close(); });

const ev = (fn, arg) => app.page.evaluate(fn, arg);

test('parseContractText: contract no. + IMEI by label', async () => {
  const r = await ev(() => parseContractText('สัญญาเสร็จสมบูรณ์\nเลขที่สัญญา 2512340012\nIMEI 356789012345678', false));
  assert.strictEqual(r.contractNo, '2512340012');
  assert.strictEqual(r.deviceId, '356789012345678');
});

test('parseContractText: phone number is never taken as contract no.', async () => {
  const r = await ev(() => parseContractText('โทร 0812345678\nIMEI 356789012345678', false));
  assert.strictEqual(r.contractNo, '');
});

test('parseContractText: ambiguous unlabeled 15-digit numbers are left empty', async () => {
  const r = await ev(() => parseContractText('356789012345678 356789012345679', false));
  assert.strictEqual(r.deviceId, '');
});

test('parseContractText: iPad serial', async () => {
  const r = await ev(() => parseContractText('Serial Number F9XQ2LM3KD', true));
  assert.strictEqual(r.deviceId, 'F9XQ2LM3KD');
});

test('parseContractText: price and care fee, Thai digits', async () => {
  const r = await ev(() => parseContractText('ราคาเครื่อง ๑๙,๙๐๐ บาท\nค่าบริการ Mobile Care Plus 1,600', false));
  assert.strictEqual(r.cashPrice, 19900);
  assert.strictEqual(r.careFee, 1600);
});

test('parseContractText: garbage text gives empty result', async () => {
  const r = await ev(() => parseContractText('', false));
  assert.deepStrictEqual(r, { contractNo: '', deviceId: '', cashPrice: null, careFee: null });
});

test('getCareTier: boundaries', async () => {
  const t = await ev(() => ({
    a: getCareTier(15000).index, b: getCareTier(15001), c: getCareTier(19900), d: getCareTier(22000),
    e: getCareTier(22001).index, z: getCareTier(0), n: getCareTier(NaN), top: getCareTier(1e9), t100: getCareTier(100000).index, t101: getCareTier(100001).index
  }));
  assert.strictEqual(t.a, 0);
  assert.deepStrictEqual(t.b, { fee: 1600, repair: 700, swap: 1200, index: 1 });
  assert.deepStrictEqual(t.c, { fee: 1600, repair: 700, swap: 1200, index: 1 });
  assert.deepStrictEqual(t.d, { fee: 1600, repair: 700, swap: 1200, index: 1 });
  assert.strictEqual(t.e, 2);
  assert.strictEqual(t.z, null);
  assert.strictEqual(t.n, null);
  assert.deepStrictEqual(t.top, { fee: 5000, repair: 3000, swap: 4500, index: 9 });
  assert.strictEqual(t.t100, 8);
  assert.strictEqual(t.t101, 9);
});

test('CARE_TIERS matches the poster table', async () => {
  const rows = await ev(() => CARE_TIERS.map(t => [t.fee, t.repair, t.swap]));
  assert.deepStrictEqual(rows, [[1200,500,1000],[1600,700,1200],[2000,900,1400],[2400,1100,1600],[2800,1300,2000],[3200,1500,2500],[3600,2000,3000],[4000,2200,3500],[4400,2500,4000],[5000,3000,4500]]);
});

test('checkCareFee', async () => {
  const r = await ev(() => [checkCareFee(19900, 1600), checkCareFee(19900, 1500), checkCareFee(19900, null)]);
  assert.deepStrictEqual(r[0], { ok: true, expectedFee: 1600 });
  assert.deepStrictEqual(r[1], { ok: false, expectedFee: 1600 });
  assert.strictEqual(r[2].ok, true);
});

test('renderCareImage: 1280x1280 PNG, not blank', async () => {
  const r = await ev(async () => {
    const url = await renderCareImage({ deviceLabel: 'iPhone 18 Pro (256GB)', cashPrice: 59900, fee: 3600, repair: 2000, swap: 3000 });
    const img = new Image(); await new Promise(res => { img.onload = res; img.src = url; });
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const px = (a, b) => Array.from(x.getImageData(a, b, 1, 1).data.slice(0, 3));
    return { prefix: url.slice(0, 22), w: img.width, h: img.height, corner: px(5, 5), ticket: px(640, 200) };
  });
  assert.strictEqual(r.prefix, 'data:image/png;base64,');
  assert.strictEqual(r.w, 1280); assert.strictEqual(r.h, 1280);
  assert.deepStrictEqual(r.corner, [227, 27, 35]);     // frame red
  assert.deepStrictEqual(r.ticket, [255, 255, 255]);   // ticket white
});

test('retention: staff signature expires after 90 days', async () => {
  const r = await ev(() => {
    saveStaffSig('data:image/png;base64,AAA');
    const fresh = loadStaffSig();
    safeStorageSet('jaymart_staff_saved_sig_at', String(Date.now() - 91 * 86400000));
    const old = loadStaffSig();
    const left = [safeStorageGet('jaymart_staff_saved_sig'), safeStorageGet('jaymart_staff_saved_sig_at')];
    safeStorageSet('jaymart_staff_saved_sig', 'data:image/png;base64,BBB'); safeStorageRemove('jaymart_staff_saved_sig_at');
    const legacy = loadStaffSig();
    return { fresh, old, left, legacy };
  });
  assert.strictEqual(r.fresh, 'data:image/png;base64,AAA');
  assert.strictEqual(r.old, null);
  assert.deepStrictEqual(r.left, [null, null]);
  assert.strictEqual(r.legacy, null);
});
