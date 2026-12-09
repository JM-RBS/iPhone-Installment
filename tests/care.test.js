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

// ข้อความ OCR จริงจากหน้า "สัญญาเสร็จสมบูรณ์" (เปลี่ยนชื่อ/เบอร์เป็นข้อมูลสมมติ): ตัวไทยมีช่องว่างแทรก ป้ายเพี้ยน ทศนิยม .00
const REAL_OCR_IPAD = `ร า ย ก า ร ค ํ า ขอ
เล ข ท ี ่ ใบ ค ํ า ขอ : REQ-2026-12-00001
เล ข ท ี ่ ส ั ณ ญ ญ ณา : 12600000001
ชื ่ อ ล ู ก ค ้ า : น า ย ท ด ส อ บ
เบ อ ร ์ โท ร ศั พ ท ์ : 0800000000
iPad Gen 11 Wi-Fi (128GB)
IMEI: GX00000AB1
ร า ย ก า ร เช ่ า ซื ้ อ
ร า ค า เง ิ น ส ด : 19,900.00 บ า ท
ร า ค า เช ่ า ซื ้ อ : 25 698.00 บ า ท
Mobile Care Plus : 1,600.00 บ า ท
ย อ ด ส ุ ท ธิ ส ิ น เช ื ่ อ : 19,728.00 บ า ท`;

test('parseContractText: real iPad contract screen (spaced Thai, garbled label, .00 decimals)', async () => {
  const r = await ev(t => parseContractText(t, true), REAL_OCR_IPAD);
  assert.deepStrictEqual(r, { contractNo: '12600000001', deviceId: 'GX00000AB1', cashPrice: 19900, careFee: 1600 });
});

test('parseContractText: fee with odd separators and decimals', async () => {
  const r = await ev(() => ['Mobile Care Plus : 1600.00 บาท', 'Care Plus 1.600.00 บาท', 'Mobile Care Plus 1,600 บาท'].map(x => parseContractText(x, false).careFee));
  assert.deepStrictEqual(r, [1600, 1600, 1600]);
});

test('parseMoney keeps thousands, drops satang', async () => {
  const r = await ev(() => [parseMoney('19,900.00'), parseMoney('1600.00'), parseMoney('52,900'), parseMoney('')]);
  assert.deepStrictEqual(r, [19900, 1600, 52900, null]);
});

test('parseContractText: contract no. fallback ignores phone numbers and REQ numbers', async () => {
  const r = await ev(() => parseContractText('REQ-2026-12-00001\nโทร 0800000000\nรหัส 12600000001', false));
  assert.strictEqual(r.contractNo, '12600000001');
});

test('getCareTierByFee: image numbers follow the contract fee row of the poster table', async () => {
  const r = await ev(() => [getCareTierByFee(1600), getCareTierByFee(3600), getCareTierByFee(1700), getCareTierByFee(null)]);
  assert.deepStrictEqual(r[0], { fee: 1600, repair: 700, swap: 1200, index: 1 });
  assert.deepStrictEqual(r[1], { fee: 3600, repair: 2000, swap: 3000, index: 6 });
  assert.strictEqual(r[2], null);
  assert.strictEqual(r[3], null);
});

// ป้ายค่าประกันอ่านเพี้ยน / ตัวเลขคนละบรรทัด: ใช้ยอดที่ตรงกับตารางค่าบริการ
const OCR_FEE_GARBLED = `เลขที่สัญญา : 12610000001
IMEI: 356789012345678
ราคาเงินสด : 52,900.00 บาท
ราคาเช่าซื้อ : 76,014.00 บาท
ยอดสุทธิเงินดาวน์ : 15,870.00 บาท
Mobile Care Pius
3,600.00 บาท
ส่วนลด : 0.00 บาท
ยอดสุทธิสินเชื่อ : 60,144.00 บาท
ค่าบริการแพลตฟอร์ม 300.00 บาท`;

test('parseContractText: care fee label garbled, value on next line', async () => {
  const r = await ev(t => parseContractText(t, false), OCR_FEE_GARBLED);
  assert.strictEqual(r.careFee, 3600);
  assert.strictEqual(r.contractNo, '12610000001');
  assert.strictEqual(r.deviceId, '356789012345678');
});

test('parseContractText: care fee found by table amount when label is unreadable', async () => {
  const r = await ev(() => [
    parseContractText('ราคาเงินสด 52,900.00\nxxxx 3.600.00 บาท\n300.00 บาท\n15,870.00', false).careFee,
    parseContractText('ราคาเงินสด 19,900.00\nyyy 1 600.00 บาท\n5,970.00', false).careFee,
    parseContractText('ยอด 76,014.00 บาท 60,144.00 บาท', false).careFee,
  ]);
  assert.deepStrictEqual(r, [3600, 1600, null]);
});
