# Contract-screen upload, Mobile Care Plus image, consent boxes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff must upload the RocketBoost "สัญญาเสร็จสมบูรณ์" screenshot before processing a queued case; OCR fills contract number and IMEI/Serial for verification; a 1:1 Mobile Care Plus image is generated in the browser and sent with the payload; the form gets two required consent checkboxes and a 90-day retention notice.

**Architecture:** Everything stays in the single `index.html` (global classic `<script>`, functions are globals). Pure logic (OCR text parsing, care tier lookup) is written as plain functions so it can be tested by loading `index.html` in Playwright with network stubbed and calling `page.evaluate`. The care image is drawn with Canvas 2D (SVG-as-image cannot load web fonts). The Apps Script side is already delivered outside git and only needs the payload field names below.

**Tech Stack:** vanilla JS, SweetAlert2 (loaded), Tesseract.js v4 (loaded), Canvas 2D, Google Font Prompt, Playwright + `node:test` for tests (`npm` not required; Playwright is preinstalled).

**Spec:** `docs/superpowers/specs/2026-12-08-care-plus-contract-upload-design.md` (Apps Script guide: `docs/snippets/apps-script-changes.md`; email signature: `docs/snippets/email-signature.html`)

## Global Constraints

- Only `index.html` changes in product code; tests live in `tests/`. Do not touch email/PDF layout (that is Apps Script, not in this repo). Never commit Apps Script or any key/token.
- Payload fields added to `submitStaffForm` data: `contractNo` (string, digits), `serialLabel` ("Serial Number" for iPad, "หมายเลข IMEI" for iPhone), `careImage` (`data:image/png;base64,...`, 1280×1280).
- Care image: exactly 1280×1280, font Prompt, Jaymart red `#e31b23` / white ticket style, shows only what the contract says (cash price, fee, repair extra, swap extra).
- Tier boundary: cash price `<= 15000` → tier 0; `15001–22000` → tier 1 (fee 1,600 / repair +700 / swap +1,200); further tiers from the poster.
- Validation: iPhone IMEI = 15 digits; iPad Serial length ≥ 8; contract number = digits only, non-empty.
- Gate wording: button stays "ดำเนินการเพื่อลง IMEI"; staff may go back to the queue at any time but cannot open the form for that case without an uploaded screenshot. Gate fires on that button only — not at login, not when the queue list renders.
- Consent checkbox 2 text, verbatim: `ข้าพเจ้ารับทราบว่า ลายมือชื่อที่เขียนบนหน้าจอนี้ ใช้เป็นลายมือชื่ออิเล็กทรอนิกส์ได้` (no statute name). Consent text, e-signature text and retention notice appear on the web form only.
- The uploaded screenshot is read in the browser only: never sent in the payload, never written to localStorage.
- Retention: staff saved signature in localStorage expires after 90 days.

## Review Focus

- Blurry/rotated screenshot where OCR finds nothing → fields stay empty, staff can type, submit still blocked until both validate (Task 3 test).
- OCR returns several 15-digit numbers (phone, contract no, IMEI) → must not pick the wrong one silently; labelled value wins, else leave empty (Task 1 test).
- Cash price missing from screenshot → fallback to the case's `price` with a visible warning, never silent (Task 4 test).
- Price exactly on a tier edge (15,000 / 15,001 / 22,000 / 22,001) and far above the top tier → defined result, no crash (Task 2 test).
- Staff opens case A, uploads, goes back, opens case B → case B must not reuse A's screenshot/numbers (Task 3 test).

## Care table (from the owner's poster, 2026-12-09)

| cash price (baht) | fee | repair extra | swap extra |
|---|---|---|---|
| ≤ 15,000 | 1,200 | 500 | 1,000 |
| 15,001–22,000 | 1,600 | 700 | 1,200 |
| 22,001–25,000 | 2,000 | 900 | 1,400 |
| 25,001–36,000 | 2,400 | 1,100 | 1,600 |
| 36,001–40,000 | 2,800 | 1,300 | 2,000 |
| 40,001–50,000 | 3,200 | 1,500 | 2,500 |
| 50,001–60,000 | 3,600 | 2,000 | 3,000 |
| 60,001–80,000 | 4,000 | 2,200 | 3,500 |
| 80,001–100,000 | 4,400 | 2,500 | 4,000 |
| ≥ 100,001 (open-ended) | 5,000 | 3,000 | 4,500 |

(The poster prints "15,000 - 22,000" for the second row but "ไม่เกิน 15,000" for the first; 15,000 belongs to the first row.)

## File Structure

- Modify: `index.html` — new `<script>` sections appended near the existing OCR block (`~2487–2690`), consent markup at `~1083–1088`, submit handler `~1908–1985`, `openProcessCase` `~2693`, dashboard button `~2343`, font link `~9`.
- Create: `tests/helpers.js` (Playwright page loader), `tests/care.test.js` (logic + image), `tests/gate.test.js` (gate/consent/payload).

---

### Task 1: Test harness and contract-screen parser

**Files:**
- Create: `tests/helpers.js`, `tests/care.test.js`
- Modify: `index.html` (new function in the OCR section, after `extractImeiFromText`)

**Interfaces:**
- Produces: `parseContractText(text: string, isPad: boolean) -> { contractNo: string, deviceId: string, cashPrice: number|null, careFee: number|null }` — empty string / null when not found. `tests/helpers.js` exports `openApp() -> Promise<{page, close}>` (loads `file://…/index.html`, aborts every non-file request, stubs `Tesseract`, `Swal` stays real).

- [ ] **Step 1: Write failing tests** in `tests/care.test.js` using `node:test`: `parseContractText` with synthetic OCR text containing "เลขที่สัญญา 2512340012" and "IMEI 356789012345678" returns `contractNo === "2512340012"`, `deviceId === "356789012345678"`; text with a phone `0812345678` and no labels returns `contractNo === ""`; iPad text with "Serial Number F9XQ2LM3KD" and isPad=true returns that serial; text with "ค่าบริการ Mobile Care Plus 1,600" returns `careFee === 1600`, and "ราคาเครื่อง 19,900" returns `cashPrice === 19900`.
- [ ] **Step 2: Run** `node --test tests/care.test.js` — Expected: FAIL (`parseContractText is not defined`).
- [ ] **Step 3: Implement** `parseContractText` in `index.html`; reuse `extractImeiFromText(text, isPad)` for the device id (take the labelled candidate first, else only a sole candidate); contract number only from a line labelled เลขที่สัญญา / Contract; Thai digits and common OCR confusions (O→0, l→1) normalized inside digit fields only.
- [ ] **Step 4: Run** the tests — Expected: PASS.
- [ ] **Step 5: Real-sample check (manual, not committed):** run the existing Tesseract flow on 2 real RocketBoost screenshots (iPhone, iPad) and adjust label regexes until both parse. Customer screenshots must not be committed.
- [ ] **Step 6: Commit** `git add tests index.html && git commit -m "feat: contract screen OCR parser + test harness"`.

### Task 2: Care tier table and fee check

**Files:**
- Modify: `index.html`; Test: `tests/care.test.js`

**Interfaces:**
- Produces: `const CARE_TIERS = [{ maxPrice:number, fee:number, repair:number, swap:number }, …]` ascending; `getCareTier(cashPrice:number) -> {fee,repair,swap,index}|null` (null only when price ≤ 0 or NaN; the top tier is open-ended); `checkCareFee(cashPrice:number, screenshotFee:number|null) -> { ok:boolean, expectedFee:number|null }`.

- [ ] **Step 1: Write failing tests:** `getCareTier(15000).index === 0`; `getCareTier(15001)` and `getCareTier(19900)` and `getCareTier(22000)` all equal `{fee:1600,repair:700,swap:1200,index:1}`; `getCareTier(22001).index === 2`; `getCareTier(0) === null`; `getCareTier(NaN) === null`; `getCareTier(1e9).index === 9` with fee 5000; `checkCareFee(19900,1600).ok === true`; `checkCareFee(19900,1500).ok === false` with `expectedFee === 1600`; `checkCareFee(19900,null).ok === true` (nothing to compare). Table test: `CARE_TIERS` has 10 rows equal to the table above.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the three items; `CARE_TIERS` holds the 10 rows of the table above (`maxPrice: Infinity` for the last).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: care plus tier table`.

### Task 3: Upload gate on "ดำเนินการเพื่อลง IMEI"

**Files:**
- Modify: `index.html` (`openProcessCase` ~2693; button ~2343; `backToDash`/`resetToCustomerMode` ~2839); Test: `tests/gate.test.js`

**Interfaces:**
- Consumes: `parseContractText` (Task 1).
- Produces: global `CONTRACT_SCAN = null | { thumbDataUrl:string, contractNo:string, deviceId:string, cashPrice:number|null, careFee:number|null }`; `async function startProcessCase(index:number)` (the button's new handler); the old `openProcessCase(index)` body is kept and called only after a scan exists. `CONTRACT_SCAN` is reset to `null` in `resetToCustomerMode`.

- [ ] **Step 1: Write failing tests** (Playwright, stub `GLOBAL_DATA.pendingCases` with two cases): calling `startProcessCase(0)` shows a SweetAlert with camera and file buttons (`input[type=file][capture]` and a plain file input) and does NOT switch to `mainFormSection`; dismissing it leaves the dashboard visible; after a scan is set, `mainFormSection` is shown; open case 0, set scan, `backToDash()`, `startProcessCase(1)` → `CONTRACT_SCAN === null` and the gate shows again. Dashboard HTML for a case calls `startProcessCase(idx)`, not `openProcessCase`.
- [ ] **Step 2: Run** `node --test tests/gate.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** the gate modal (take photo / choose file / cancel "กลับไปคิวงาน"); the LINE deep-link path at ~2129 (`openProcessCase(redirectIndex)`) also goes through `startProcessCase`. Read the file with `preprocessImage` + `Tesseract.recognize` (progress text), then `parseContractText`; build a ≤240px thumbnail data URL for display only. OCR failure → scan object with empty fields (staff types them), never blocks the gate once a file was provided.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: require contract screenshot before processing a case`.

### Task 4: Verify panel, care cross-check, payload

**Files:**
- Modify: `index.html` (`openProcessCase` form population; STAFF_PROCESS submit ~1922–1957); Test: `tests/gate.test.js`

**Interfaces:**
- Consumes: `CONTRACT_SCAN`, `getCareTier`, `checkCareFee`, `renderCareImage` (Task 5).
- Produces: inputs `#verifyContractNo` (digits) and the existing `#custImei` prefilled from the scan; thumbnail `#verifyThumb`; warning box `#careWarn`; `function validateStaffProcess() -> { ok:boolean, message:string }` used by the submit handler; payload keys `contractNo`, `serialLabel`, `careImage`.

- [ ] **Step 1: Write failing tests:** `validateStaffProcess()` returns not ok when `CONTRACT_SCAN` is null; not ok for contract no. `"12ab"`; not ok for iPhone IMEI of 14 digits; not ok for iPad serial `"ABC"`; ok for valid values. With scan cash price 19900 and fee 1500, `#careWarn` is visible and submit requires confirming the fee; with no cash price in the scan and case price 19900 the warning says the price came from the system. The built payload contains `contractNo`, `serialLabel === "หมายเลข IMEI"` for iPhone / `"Serial Number"` for iPad, `careImage` starting `data:image/png;base64,`, and does not contain the screenshot (no key whose value equals `thumbDataUrl`).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the panel inside the form above the staff section; `validateStaffProcess` replaces the inline IMEI checks at ~1929–1934 (keep their Thai messages); on fee mismatch show a SweetAlert that lets staff correct the fee or confirm; use fee/repair/swap from the tier for the image, but the fee printed is the contract's (screenshot or confirmed) value.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: verify panel and care payload fields`.

### Task 5: Care image renderer

**Files:**
- Modify: `index.html` (font `<link>` for Prompt next to Sarabun at ~9; renderer section); Test: `tests/care.test.js`
- Reference (not in repo): approved mockup `…/scratchpad/f/sq13.html` + `care-iphone12.png`; the final design is described in the spec and the owner-approved screenshots.

**Interfaces:**
- Produces: `async function renderCareImage(o:{ deviceLabel:string, cashPrice:number, fee:number, repair:number, swap:number }) -> Promise<string>` returning a PNG data URL, canvas exactly 1280×1280; awaits `document.fonts.load('700 40px Prompt')` first and falls back to sans-serif if the font fails.

- [ ] **Step 1: Write failing tests:** result starts with `data:image/png;base64,`; decoded image is 1280×1280; not blank (sample pixels include red `#e31b23`-ish and white); fee text with a 5-digit price (e.g. 19,900 → 1,600; 59,900 → top-tier fee) does not clip (render succeeds; pixel at canvas edge margin stays frame red).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** with Canvas 2D reproducing the approved layout: red frame + white Jaymart logo (embedded as a base64 constant, same file used for the mockup), ticket with title "Mobile Care Plus", device + cash price, dashed perforation, fee row with green "ชำระแล้ว" chip at the top of the left block and "ค่าบริการประกัน / คุ้มครองทันที", rows เคลมซ่อมเครื่อง +repair and เปลี่ยนเครื่องใหม่ +swap with the approved icons, pink perks strip (12 เดือน ไม่จำกัดจำนวนครั้ง / ฟรี รับ-ส่งถึงบ้าน / ศูนย์มาตรฐาน), four claim steps (โทร 02 483-7979 จ-ศ 9.00-18.00 …), footer note.
- [ ] **Step 4: Run** tests; then screenshot the output for 3 prices and compare by eye with the approved mockup (the owner's last open question is the "ชำระแล้ว" placement — keep it parameterizable in one constant).
- [ ] **Step 5: Commit** `feat: render Mobile Care Plus image`.

### Task 6: Consent block with two required checkboxes

**Files:**
- Modify: `index.html` (markup ~1083–1088 moved to just above `#mainSubmitBtn`; submit handler for both modes); Test: `tests/gate.test.js`

**Interfaces:**
- Produces: `#consentCheck1`, `#consentCheck2`; the consent block (title "การยินยอม" + text) sits directly above the signature-independent submit area, after the staff section; helper `consentAccepted() -> boolean`.

- [ ] **Step 1: Write failing tests:** DOM order: consent block comes after `#staffOnlySection` and before `#mainSubmitBtn`; in CUSTOMER mode and STAFF_PROCESS mode, submitting with either box unticked shows a warning and does not call `callGasApi`; both ticked proceeds; box 2 label equals the verbatim text from Global Constraints; boxes are reset unticked by `resetToCustomerMode`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** markup + a check at the top of each branch of the submit handler (customer branch ~1902 and staff branch ~1923) using `consentAccepted()`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: required consent and e-signature checkboxes`.

### Task 7: Retention notice and 90-day signature expiry

**Files:**
- Modify: `index.html` (notice under the consent block; `safeStorageSet('jaymart_staff_saved_sig'…)` at ~1941 and ~2107; read at ~2794); Test: `tests/gate.test.js`

**Interfaces:**
- Produces: `saveStaffSig(dataUrl:string) -> void` (stores value + `jaymart_staff_saved_sig_at` timestamp), `loadStaffSig() -> string|null` (returns null and clears both keys when older than 90 days or when the timestamp is missing).

- [ ] **Step 1: Write failing tests:** `loadStaffSig()` returns the value just saved; with the timestamp set to 91 days ago returns `null` and both keys are removed; legacy value with no timestamp returns `null`. Retention notice text ("ข้อมูลของท่านจะถูกลบอัตโนมัติภายใน 90 วัน") is present on the form.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** and replace the three call sites with the helpers.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: retention notice and 90-day signature expiry`.

### Task 8: End-to-end check

**Files:** Test: `tests/gate.test.js`

- [ ] **Step 1:** Add a Playwright flow with `callGasApi` stubbed: login state mocked, open case → gate → inject a scan → fix a wrong IMEI by typing → tick both boxes → sign → submit; assert the captured `submitStaffForm` payload (contract no., serialLabel, 1280×1280 `careImage`, no screenshot data) and that the success dialog appears.
- [ ] **Step 2:** `node --test tests/` — Expected: all PASS .
- [ ] **Step 3:** Take one 2× screenshot of the gate modal and the verify panel on a 390px-wide viewport for the owner.
- [ ] **Step 4: Commit** `test: end-to-end staff process flow`.
