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

test('OCR found nothing: price from customer choice (locked), submit blocked', async () => {
  await ev(() => applyContractScan(0, { thumbDataUrl: '', contractNo: '', deviceId: '', cashPrice: null, careFee: null }));
  await app.page.waitForTimeout(1200);
  assert.strictEqual(await ev(() => document.getElementById('verifyContractNo').value), '');
  assert.equal(await ev(() => document.getElementById('verifyCashPrice').readOnly), true);
  // ค่าประกันที่อ่านไม่ได้ถูกเติมจากตาราง (24,900 บาท -> 2,000) พร้อมคำเตือนให้ตรวจกับสัญญา
  assert.strictEqual(await ev(() => document.getElementById('verifyCareFee').value), '2,000');
  assert.match(await ev(() => document.getElementById('careWarn').textContent), /ตารางราคา/);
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

test('consent block: customer page only, after staff section, before submit, verbatim text, no retention line', async () => {
  const r = await ev(() => {
    const before = id => !!(document.getElementById(id).compareDocumentPosition(document.getElementById('mainSubmitBtn')) & Node.DOCUMENT_POSITION_FOLLOWING);
    return {
      afterStaff: !!(document.getElementById('staffOnlySection').compareDocumentPosition(document.getElementById('consentBlock')) & Node.DOCUMENT_POSITION_FOLLOWING),
      beforeSubmit: before('consentBlock'),
      text2: document.querySelector('#consentCheck2').parentElement.textContent.trim()
    };
  });
  assert.ok(r.afterStaff); assert.ok(r.beforeSubmit);
  assert.strictEqual(r.text2, 'ข้าพเจ้ารับทราบว่า ลายมือชื่อที่เขียนบนหน้าจอนี้ ใช้เป็นลายมือชื่ออิเล็กทรอนิกส์ได้');
  assert.strictEqual(await ev(() => document.getElementById('retentionNotice')), null);
});

test('staff page: no consent block, no IMEI scan/upload buttons; customer page shows consent again', async () => {
  await ev(s => applyContractScan(0, s), scanOk);
  await app.page.waitForTimeout(1300);
  const vis = id => ev(i => getComputedStyle(document.getElementById(i)).display, id);
  assert.strictEqual(await vis('consentBlock'), 'none');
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

test('customer submit button is grey until everything required is done, then red', async () => {
  await ev(() => { backToDash(); });
  await app.page.waitForTimeout(700);
  await ev(() => { changeView('deviceSelectSection'); });
  await app.page.waitForTimeout(500);
  await ev(() => selectDeviceType('iPhone'));
  await app.page.waitForTimeout(1200);
  const grey = () => ev(() => { updateSubmitState(); return document.getElementById('mainSubmitBtn').classList.contains('is-incomplete'); });
  assert.strictEqual(await grey(), true);
  await ev(() => {
    const set = (id, v) => { document.getElementById(id).value = v; };
    set('custName', 'ทดสอบ ระบบ'); set('custCard', '1101700230708'); set('custPhone', '0812345678'); set('custEmail', 'a@example.com');
    const m = document.getElementById('custModel');
    if (m.options.length < 2) { const o = document.createElement('option'); o.value = 'iPhone 16'; o.dataset.price = '24900'; o.textContent = 'iPhone 16'; m.appendChild(o); }
    m.selectedIndex = m.options.length - 1;
  });
  assert.strictEqual(await grey(), true);                      // ยังไม่ได้อ่านข้อ 1-9 / ติ๊ก / เซ็น
  await ev(() => {
    for (let i = 1; i <= 9; i++) document.getElementById('badge-' + i).setAttribute('data-checked', 'true');
    document.getElementById('consentCheck1').checked = true;
    document.getElementById('consentCheck2').checked = true;
  });
  assert.strictEqual(await grey(), true);                      // ยังไม่ได้เซ็น
  await ev(() => { custSigDrawn = true; });
  assert.strictEqual(await grey(), false);                     // ครบแล้ว -> แดง
  await ev(() => { document.getElementById('consentCheck2').checked = false; });
  assert.strictEqual(await grey(), true);
});

test('incomplete submit button really renders grey even with inline red background', async () => {
  await ev(() => { backToDash(); });
  await app.page.waitForTimeout(700);
  await ev(() => { changeView('deviceSelectSection'); });
  await app.page.waitForTimeout(500);
  await ev(() => selectDeviceType('iPhone'));
  await app.page.waitForTimeout(1200);
  const bg = await ev(() => { updateSubmitState(); return getComputedStyle(document.getElementById('mainSubmitBtn')).backgroundColor; });
  assert.strictEqual(bg, 'rgb(203, 213, 225)');
});

test('staff mode: incomplete submit button is grey in computed style (inline red overridden)', async () => {
  await ev(() => startProcessCase(0));
  await app.page.waitForSelector('#gateCam', { state: 'attached' });
  await ev(s => applyContractScan(0, s), { thumbDataUrl: '', contractNo: '', deviceId: '', cashPrice: null, careFee: null });
  await app.page.waitForTimeout(1300);
  const r = await ev(() => { updateSubmitState(); const b = document.getElementById('mainSubmitBtn'); const cs = getComputedStyle(b); return { cls: b.classList.contains('is-incomplete'), bg: cs.backgroundColor, color: cs.color }; });
  assert.deepStrictEqual(r, { cls: true, bg: 'rgb(203, 213, 225)', color: 'rgb(100, 116, 139)' });
});

test('changing the staff name swaps the signature on the pad (and clears it while loading)', async () => {
  await ev(() => startProcessCase(0));
  await app.page.waitForSelector('#gateCam', { state: 'attached' });
  await ev(s => applyContractScan(0, s), scanOk);
  await app.page.waitForTimeout(1500);
  const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  await ev(p => {
    window.callGasApi = async (action, payload) => (payload.name === 'พนักงาน ทดสอบ' ? { success: true, sig: p } : { success: true, sig: '' });
  }, px);
  await ev(() => { const s = document.getElementById('procStaffSelect'); s.value = 'พนักงาน ทดสอบ'; s.onchange(); });
  await app.page.waitForTimeout(500);
  assert.strictEqual(await ev(() => staffSigDrawn), true);
  await ev(() => { const s = document.getElementById('procStaffSelect'); s.innerHTML += '<option value="คนอื่น">คนอื่น</option>'; s.value = 'คนอื่น'; s.onchange(); });
  await app.page.waitForTimeout(500);
  assert.strictEqual(await ev(() => staffSigDrawn), false);
});

test('staff name defaults to the logged-in staff; signatures are prefetched so one change is enough', async () => {
  const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  await ev(p => {
    GLOBAL_DATA.staffList = ['พนักงาน ทดสอบ', 'สมหญิง ตัวอย่าง'];
    document.getElementById('loggedStaffName').textContent = '👤 สมหญิง  ตัวอย่าง ';   // ช่องว่างเกิน ต้องยัง match
    window.__calls = [];
    window.callGasApi = async (action, payload) => {
      window.__calls.push(action);
      await new Promise(r => setTimeout(r, 400));                   // เซิร์ฟเวอร์ช้า
      if (action === 'getStaffSignatures') return { success: true, sigs: { 'พนักงาน ทดสอบ': p, 'สมหญิง ตัวอย่าง': '' } };
      return { success: true, sig: '' };
    };
  }, px);
  await ev(() => startProcessCase(0));
  await app.page.waitForSelector('#gateCam', { state: 'attached' });
  await ev(s => applyContractScan(0, s), scanOk);
  await app.page.waitForTimeout(1500);
  assert.strictEqual(await ev(() => document.getElementById('procStaffSelect').value), 'สมหญิง ตัวอย่าง');
  await app.page.waitForTimeout(600);                                // prefetch เสร็จ
  // เปลี่ยนเป็นคนอื่นครั้งเดียว -> ลายเซ็นต้องขึ้นทันทีโดยไม่ยิงขอซ้ำ
  await ev(() => { const s = document.getElementById('procStaffSelect'); s.value = 'พนักงาน ทดสอบ'; s.onchange(); });
  await app.page.waitForTimeout(150);
  assert.strictEqual(await ev(() => staffSigDrawn), true);
  assert.deepStrictEqual(await ev(() => window.__calls), ['getStaffSignatures']);
});

test('gate: upload buttons locked until the paid-down-payment checkbox is ticked', async () => {
  await ev(() => startProcessCase(0));
  await app.page.waitForSelector('#gatePaidCheck');
  assert.strictEqual(await app.page.locator('#gatePaidCheck').isChecked(), false);
  assert.strictEqual(await ev(() => getComputedStyle(document.getElementById('gateBtnFile')).pointerEvents), 'none');
  await app.page.click('#gatePaidCheck');
  assert.notStrictEqual(await ev(() => getComputedStyle(document.getElementById('gateBtnFile')).pointerEvents), 'none');
  await app.page.click('#gatePaidCheck');
  assert.strictEqual(await ev(() => getComputedStyle(document.getElementById('gateBtnCam')).pointerEvents), 'none');
});

test('gate OCR: shows percentage progress and reuses one preloaded worker', async () => {
  await ev(() => {
    window.__created = 0; window.__seen = [];
    window.Tesseract = { createWorker: (o) => {
      window.__created++;
      return {
        load: async () => { o.logger({ status: 'loading tesseract core', progress: 1 }); },
        loadLanguage: async () => { o.logger({ status: 'loading language traineddata', progress: 1 }); },
        initialize: async () => { o.logger({ status: 'initializing api', progress: 1 }); },
        recognize: async () => {
          for (const p of [0.25, 0.5, 1]) { o.logger({ status: 'recognizing text', progress: p }); window.__seen.push(document.getElementById('gatePct').textContent); await new Promise(r => setTimeout(r, 30)); }
          return { data: { text: 'เลขที่สัญญา 2512340012\nIMEI 356789012345678' } };
        }
      };
    } };
    startProcessCase(0);
  });
  await app.page.waitForSelector('#gatePaidCheck');
  const file = await ev(async () => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 900; c.getContext('2d').fillRect(0, 0, 50, 50);
    const b = await new Promise(r => c.toBlob(r, 'image/png')); window.__f = new File([b], 'a.png', { type: 'image/png' }); return true;
  });
  await ev(() => { handleContractFile(window.__f, 0); });
  await app.page.waitForFunction(() => window.__seen.length === 3);
  const seen = await ev(() => window.__seen);
  assert.deepStrictEqual(seen.map(x => parseInt(x)), [48, 65, 100]);
  assert.strictEqual(await ev(() => window.__created), 1);
});

test('OTP popup: resend button counts down and is disabled during cooldown', async () => {
  await ev(() => { const f = Swal.fire; Swal.fire = (...a) => { f(...a); return { then() { return this; }, catch() { return this; } }; }; otpCooldownUntil = Date.now() + 30000; openOtpInputDialog('ne***@shop.test', 'ทดสอบ', {}); });
  await app.page.waitForSelector('#btnResendOtp');
  await app.page.waitForTimeout(300);
  assert.strictEqual(await app.page.locator('#btnResendOtp').isDisabled(), true);
  assert.match(await app.page.locator('#btnResendOtp').innerText(), /ส่งรหัสใหม่ได้ในอีก \d+ วินาที/);
  await ev(() => { otpCooldownUntil = Date.now() - 1; });
  await app.page.waitForFunction(() => !document.getElementById('btnResendOtp').disabled, null, { timeout: 3000 });
});
