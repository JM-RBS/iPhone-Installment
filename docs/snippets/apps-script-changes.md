# การแก้ Apps Script (วางทีละข้อ ไม่แตะโครงเดิม)

ไม่มีความลับในไฟล์นี้ ค่า key/token อยู่ใน ScriptProperties เหมือนเดิม

## 0. ฟิลด์ใหม่ที่หน้าเว็บจะส่งมา
`contractNo`, `serialLabel` ("IMEI" หรือ "Serial Number"), `careImage` (data:image/png;base64,...)

`submitStaffForm` สร้าง `pdfData` แบบเลือกฟิลด์ ฟิลด์ใหม่จะหายถ้าไม่เพิ่ม
ใน `pdfData = {...}` เพิ่ม 3 บรรทัด:

```js
      contractNo: String(data.contractNo || "").trim(),
      careImage: data.careImage || "",
      device: data.device,   // มีอยู่แล้ว
```
แล้วเขียนเลขที่สัญญาลงชีต คอลัมน์ O (15) หลังบรรทัด `setValue("Completed")`:
```js
    if (data.contractNo) sheet.getRange(rowIndex, 15).setValue("'" + data.contractNo);
```
และต่อท้าย `SHEET1_HEADERS` ใส่ `"Contract_No"`

## 1. ชื่อลูกค้าสระล่างหาย (PDF)
ใน CSS ของ `generatePDF` แก้ 2 คลาส (line-height 1.1 ตัดสระล่างด้วย overflow hidden):

```js
'.overlay-field { ... line-height: 1.6; padding: 3px 0; white-space: nowrap; overflow: visible; }',
'.sig-name-box { ... line-height: 1.6; padding: 3px 4px; white-space: nowrap; overflow: visible; }',
```
(แก้เฉพาะ `line-height`, `padding`, `overflow` ส่วนอื่นคงเดิม) ถ้าตำแหน่งเลื่อนลงเล็กน้อย ลด `top` ลง ~0.15%

## 2. IMEI / Serial
ฟังก์ชันเดิมตัดตัวอักษรทิ้ง จึงพังกับ Serial ของ iPad เพิ่มฟังก์ชัน:

```js
function formatDeviceIdForEmail_(data) {
  if (detectIsPad(data)) return String(data.imei || "-").trim();   // iPad แสดง Serial เต็ม
  return maskImeiNumber(data.imei);                                // iPhone ปิดบังเหมือนเดิม
}
```
ใน `getEmailTemplate` และ `getEmailPlainText` เปลี่ยน `maskImeiNumber(data.imei)` เป็น `formatDeviceIdForEmail_(data)`

## 3. เลขที่สัญญา
ใน `getEmailTemplate` เพิ่มบรรทัดแรกของฟังก์ชัน:
```js
  const contractNo = escapeHtml_(data.contractNo || data.refId || "-");
```
แถวตาราง (ไทย) เปลี่ยนป้าย+ค่า:
`รหัสอ้างอิงสัญญา (Ref ID):` → `เลขที่สัญญา:` และ `+ refId +` → `+ contractNo +`
แถวอังกฤษ `Reference ID:` → `Contract No.:` เช่นกัน
ใน `getEmailPlainText` ทำเหมือนกัน (2 จุด: `รหัสอ้างอิงสัญญา (Ref ID)` และ `Reference ID`)

## 4. เวลาปิด 21.00 น. (ทุกจุดในอีเมล)
- ไทย (HTML และ plain text): `10:00 - 20:00 น.` → `10:00 - 21:00 น.`
- อังกฤษ: `10:00 AM - 08:00 PM` → `10:00 AM - 09:00 PM`
- ภาพลายเซ็นเดิม (`EMAIL_SIG_ID`) ถ้ามีเวลาในภาพต้องเปลี่ยนภาพเอง หรือใช้ข้อ 6 แทน

## 5. ภาพ Mobile Care Plus + ปุ่มแอป
ใน `getEmailTemplate` วางต่อจาก `'</table>' +` ของตารางไทย (ก่อนกล่อง "ข้อกำหนดและเงื่อนไขสำคัญ"):

```js
      (data.careImage ? '<div style="margin:0 0 18px 0;"><img src="cid:careImage" alt="Mobile Care Plus" width="560" style="display:block;width:100%;max-width:560px;height:auto;border-radius:12px;margin:0 auto;"></div>' : '') +
      appButtonsHtml_() +
```
ฟังก์ชันใหม่ (ใส่ URL จริงของ Play Store / App Store):
```js
const APP_URL_ANDROID = "PUT_PLAY_STORE_URL";
const APP_URL_IOS = "PUT_APP_STORE_URL";
const APP_URL_WEB = "https://rocketboost.co.th";

function appButtonsHtml_() {
  const btn = function(label, url) {
    return '<a href="' + url + '" style="display:inline-block;margin:4px 3px;padding:10px 16px;background:#6d28d9;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:13.5px;">' + label + '</a>';
  };
  return '<div style="text-align:center;margin:0 0 18px 0;">' +
    '<div style="font-weight:700;color:#1e293b;margin-bottom:6px;">ชำระค่างวดผ่านแอป RocketBoost</div>' +
    btn("Android", APP_URL_ANDROID) + btn("iPhone / iPad", APP_URL_IOS) + btn("เว็บไซต์", APP_URL_WEB) +
    '</div>';
}
```
ใน `submitStaffForm` ตรงสร้าง `inlineImages` เพิ่ม:
```js
    const careBlob = careImageToBlob_(pdfData.careImage);
    if (careBlob) inlineImages["careImage"] = careBlob;
    else pdfData.careImage = "";   // ไม่ให้เมลอ้างภาพที่ไม่มี
```
(ต้องวางก่อนบรรทัด `const htmlBody = getEmailTemplate(pdfData);`)
```js
function careImageToBlob_(dataUrl) {
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return null;
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > 3 * 1024 * 1024) return null;
  return Utilities.newBlob(bytes, "image/" + m[1], "care-plus.png");
}
```

## 6. ลายเซ็นร้านท้ายเมล
เก็บ HTML จาก `docs/snippets/email-signature.html` ไว้ในค่าคงที่ แล้วใช้แทนบล็อกรูป `cid:emailSignature`:

```js
const EMAIL_SIGNATURE_HTML = `...วาง HTML จากไฟล์...`;
```
ใน `getEmailTemplate` แทนที่บล็อก
`'<div style="margin-top: 24px; border-top: 1px dashed ...<img src="cid:emailSignature" ...></div>' +`
ด้วย `'<div style="margin-top: 24px;">' + EMAIL_SIGNATURE_HTML + '</div>' +`
(ถ้ายังอยากเก็บภาพเดิมไว้ด้วย ไม่ต้องแตะ `inlineImages.emailSignature`)

## 7. ลบข้อมูลทุก 90 วัน
ลบเฉพาะข้อมูลลูกค้า (แถวในชีตสัญญา + ไฟล์ลายเซ็นลูกค้าใน Drive) **ห้ามลบไฟล์ลายเซ็นพนักงาน** เพราะใช้ซ้ำทุกสัญญา

```js
function purgeOldCustomerData() {
  const sheet = getContractSheet(getSpreadsheet());
  const data = sheet.getDataRange().getValues();
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (let i = data.length - 1; i >= 1; i--) {          // จากล่างขึ้นบน กัน index เลื่อน
    const ts = data[i][0] instanceof Date ? data[i][0] : new Date(data[i][0]);
    if (isNaN(ts.getTime()) || ts.getTime() > cutoff) continue;
    const sigId = String(data[i][10] || "").trim();      // คอลัมน์ K ลายเซ็นลูกค้า
    if (sigId && !sigId.startsWith("data:")) {
      try { DriveApp.getFileById(sigId).setTrashed(true); } catch (e) {}
    }
    sheet.deleteRow(i + 1);
    removed++;
  }
  Logger.log("ลบข้อมูลเกิน 90 วัน: " + removed + " แถว");
}

function setupPurgeTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === "purgeOldCustomerData") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("purgeOldCustomerData").timeBased().everyDays(1).atHour(3).create();
}
```
รัน `setupPurgeTrigger` ครั้งเดียว ไฟล์ใน Drive อยู่ในถังขยะอีก 30 วันก่อนหายถาวร ควรทดสอบกับสำเนาชีตก่อน
