const test = require('node:test');
const assert = require('node:assert');
const { openApp } = require('./helpers');

let app;
test.beforeEach(async () => {
  app = await openApp();
  await app.page.evaluate(() => {
    GLOBAL_DATA.staffList = ['พนักงาน ทดสอบ'];
    GLOBAL_DATA.pendingCases = [
      { rowIndex: 5, refId: 'MDM-A', dateTh: '09/12/2569', fullName: 'สมชาย ใจดี', idCard: '1234567890123', phone: '0812345678', email: 'a@example.com', model: 'iPhone 16 (128GB)', device: 'iPhone', price: '24900', custSig: '', daysPending: 1 },
      { rowIndex: 6, refId: 'MDM-B', dateTh: '09/12/2569', fullName: 'กัญญา สุขสม', idCard: '1234567890124', phone: '0891234567', email: 'b@example.com', model: 'iPad Gen 11 Wi-Fi (128GB)', device: 'iPad', price: '19900', custSig: '', daysPending: 0 }
    ];
    changeView('staffDashboard'); renderPendingCases();
  });
  await app.page.waitForTimeout(900);
});
test.afterEach(async () => { await app.close(); });

const ev = (fn, arg) => app.page.evaluate(fn, arg);
const formVisible = () => ev(() => getComputedStyle(document.getElementById('mainFormSection')).display !== 'none' && CURRENT_MODE === 'STAFF_PROCESS');
const scanOk = { thumbDataUrl: '', contractNo: '2512340012', deviceId: '356789012345678', cashPrice: 24900, careFee: 2000 };

test('queue button calls startProcessCase', async () => {
  const html = await ev(() => document.getElementById('pendingListContainer').innerHTML);
  assert.match(html, /startProcessCase\(0\)/);
  assert.doesNotMatch(html, /openProcessCase\(/);
});

test('gate: shows camera + file inputs and does not open the form', async () => {
  await ev(() => startProcessCase(0));
  await app.page.waitForSelector('#gateCam', { state: 'attached' });
  assert.strictEqual(await app.page.locator('#gateCam[capture]').count(), 1);
  assert.strictEqual(await app.page.locator('#gateFile').count(), 1);
  assert.strictEqual(await formVisible(), false);
  await app.page.click('.swal2-cancel');                 // กลับไปคิวงาน
  await app.page.waitForTimeout(300);
  assert.strictEqual(await formVisible(), false);
  assert.strictEqual(await ev(() => CONTRACT_SCAN), null);
});

test('gate: openProcessCase without a scan is redirected to the gate', async () => {
  await ev(() => openProcessCase(0));
  await app.page.waitForSelector('#gateCam', { state: 'attached' });
  assert.strictEqual(await formVisible(), false);
});

test('after a scan the form opens with fields prefilled', async () => {
  await ev(s => applyContractScan(0, s), scanOk);
  await app.page.waitForTimeout(1200);
  assert.strictEqual(await formVisible(), true);
  assert.strictEqual(await ev(() => document.getElementById('verifyContractNo').value), '2512340012');
  assert.strictEqual(await ev(() => document.getElementById('custImei').value), '356789012345678');
  assert.strictEqual(await ev(() => document.getElementById('verifyCareFee').value), '2,000');
});

test('scan from case A is not reused for case B', async () => {
  await ev(s => applyContractScan(0, s), scanOk);
  await app.page.waitForTimeout(1200);
  await ev(() => backToDash());
  await app.page.waitForTimeout(900);
  assert.strictEqual(await ev(() => CONTRACT_SCAN), null);
  await ev(() => startProcessCase(1));
  await app.page.waitForSelector('#gateCam', { state: 'attached' });
  assert.strictEqual(await formVisible(), false);
});

test('OCR found nothing: fields empty, system price flagged, submit blocked', async () => {
  await ev(() => applyContractScan(0, { thumbDataUrl: '', contractNo: '', deviceId: '', cashPrice: null, careFee: null }));
  await app.page.waitForTimeout(1200);
  assert.strictEqual(await ev(() => document.getElementById('verifyContractNo').value), '');
  assert.match(await ev(() => document.getElementById('careWarn').textContent), /ราคาจากระบบ/);
  const v = await ev(() => validateStaffProcess());
  assert.strictEqual(v.ok, false);
});

test('validateStaffProcess rules', async () => {
  await ev(s => applyContractScan(0, s), scanOk);
  await app.page.waitForTimeout(1200);
  const set = (id, val) => ev(([i, x]) => { document.getElementById(i).value = x; refreshCareCheck(); }, [id, val]);
  assert.strictEqual((await ev(() => validateStaffProcess())).ok, true);   // fee 2,000 matches 24,900
  await set('verifyContractNo', '12ab');
  assert.strictEqual((await ev(() => validateStaffProcess())).ok, false);
  await set('verifyContractNo', '2512340012');
  await set('custImei', '35678901234567');                                  // 14 digits
  assert.strictEqual((await ev(() => validateStaffProcess())).ok, false);
  await set('custImei', '356789012345678');
  await set('verifyCareFee', '1,500');                                      // mismatch, not confirmed
  assert.strictEqual((await ev(() => validateStaffProcess())).ok, false);
  assert.strictEqual(await ev(() => getComputedStyle(document.getElementById('careConfirmWrap')).display), 'flex');
  await ev(() => { document.getElementById('careConfirm').checked = true; });
  assert.strictEqual((await ev(() => validateStaffProcess())).ok, true);
});

test('validateStaffProcess: iPad serial needs at least 8 characters', async () => {
  await ev(s => applyContractScan(1, s), { ...scanOk, deviceId: 'ABC', cashPrice: 19900, careFee: 1600 });
  await app.page.waitForTimeout(1200);
  assert.strictEqual((await ev(() => validateStaffProcess())).ok, false);
  await ev(() => { document.getElementById('custImei').value = 'F9XQ2LM3KD'; });
  assert.strictEqual((await ev(() => validateStaffProcess())).ok, true);
});

test('consent block: customer page only, after staff section, before submit, verbatim text, retention notice', async () => {
  const r = await ev(() => {
    const before = id => !!(document.getElementById(id).compareDocumentPosition(document.getElementById('mainSubmitBtn')) & Node.DOCUMENT_POSITION_FOLLOWING);
    return {
      afterStaff: !!(document.getElementById('staffOnlySection').compareDocumentPosition(document.getElementById('consentBlock')) & Node.DOCUMENT_POSITION_FOLLOWING),
      beforeSubmit: before('consentBlock'),
      text2: document.querySelector('#consentCheck2').parentElement.textContent.trim(),
      notice: document.getElementById('retentionNotice').textContent
    };
  });
  assert.ok(r.afterStaff); assert.ok(r.beforeSubmit);
  assert.strictEqual(r.text2, 'ข้าพเจ้ารับทราบว่า ลายมือชื่อที่เขียนบนหน้าจอนี้ ใช้เป็นลายมือชื่ออิเล็กทรอนิกส์ได้');
  assert.match(r.notice, /90 วัน/);
});

test('staff page: no consent block, no IMEI scan/upload buttons; customer page shows consent again', async () => {
  await ev(s => applyContractScan(0, s), scanOk);
  await app.page.waitForTimeout(1300);
  const vis = id => ev(i => getComputedStyle(document.getElementById(i)).display, id);
  assert.strictEqual(await vis('consentBlock'), 'none');
  assert.strictEqual(await vis('retentionNotice'), 'none');
  assert.strictEqual(await vis('ocrSection'), 'none');
  await ev(() => backToDash());
  await app.page.waitForTimeout(500);
  assert.notStrictEqual(await vis('consentBlock'), 'none');
});

test('gate buttons use the device-card style', async () => {
  await ev(() => startProcessCase(0));
  await app.page.waitForSelector('#gateBtnCam');
  assert.strictEqual(await app.page.locator('#gateBtnCam.device-card-btn svg').count(), 1);
  assert.strictEqual(await app.page.locator('#gateBtnFile.device-card-btn svg').count(), 1);
});

async function openReadyForm() {
  await ev(s => applyContractScan(0, s), scanOk);
  await app.page.waitForTimeout(1300);
  await ev(() => {
    window.__calls = [];
    window.callGasApi = async (action, payload) => { window.__calls.push({ action, payload }); return { success: true }; };
    document.getElementById('procStaffSelect').value = 'พนักงาน ทดสอบ';
    staffSigDrawn = true;
  });
}

test('staff submit does not require consent ticks', async () => {
  await openReadyForm();
  await ev(() => { document.getElementById('mainForm').requestSubmit(); });
  await app.page.waitForFunction(() => window.__calls.length === 1, null, { timeout: 15000 });
});

test('end to end: payload carries contractNo, serialLabel, 1280x1280 careImage, no screenshot', async () => {
  await openReadyForm();
  await ev(() => { document.getElementById('mainForm').requestSubmit(); });
  await app.page.waitForFunction(() => window.__calls.length === 1, null, { timeout: 15000 });
  const p = await ev(() => window.__calls[0]);
  assert.strictEqual(p.action, 'submitStaffForm');
  const d = p.payload.data;
  assert.strictEqual(d.contractNo, '2512340012');
  assert.strictEqual(d.imei, '356789012345678');
  assert.strictEqual(d.serialLabel, 'หมายเลข IMEI');
  assert.match(d.careImage, /^data:image\/png;base64,/);
  assert.ok(!('thumbDataUrl' in d));
  const size = await ev(url => new Promise(res => { const i = new Image(); i.onload = () => res([i.width, i.height]); i.src = url; }), d.careImage);
  assert.deepStrictEqual(size, [1280, 1280]);
});
