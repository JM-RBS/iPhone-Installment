# Contract-screen upload, Mobile Care Plus image, and email fixes — design

## Intent
When staff finish a contract in RocketBoost, the customer's email should carry the
correct contract number, the full device serial/IMEI, a clear Mobile Care Plus
benefit image, and buttons to install the RocketBoost app. Staff must prove the
contract was really completed (screenshot) and verify the numbers before sending.

## Goals
- Staff upload or photograph the RocketBoost "สัญญาเสร็จสมบูรณ์" screen when they open a queued case.
- OCR reads contract number and IMEI/Serial and fills the fields; staff can correct them.
- Mobile Care Plus image (1:1, 1280x1280, Jaymart red/white ticket style, Prompt font) is generated in the browser from the device cash price and sent as `careImage` (base64).
- Email: label "เลขที่สัญญา" (not "รหัสอ้างอิงสัญญา"); iPad shows full Serial Number unmasked; 3 app buttons (Android / iOS / web).
- Email signature block (store name, tel, hours, website and Google Maps links) appended to the customer email; HTML in `docs/snippets/email-signature.html`.
- Customer name in the PDF no longer loses lower vowels (ุ ู).

- Consent block ("การยินยอม … ลงลายมือชื่อต่อหน้าพยาน") moves to just above the submit button with a required checkbox; a second required checkbox states the electronic-signature legal effect (Electronic Transactions Act B.E. 2544, s.9). Submit is blocked unless both are ticked (customer and staff-process modes share the form, so both modes enforce it — builder's call).
- Data retention: every stored record (Sheet rows, generated PDFs, logs, any Drive files) is deleted 90 days after creation. The uploaded contract screenshot is read in the browser and never stored or sent. A short retention notice is shown on the form.

## Non-goals / anti-goals
- Do not send the uploaded contract screenshot to the customer (contains phone/name).
- Do not guess store links; do not trust OCR without staff confirmation.
- No redesign of the rest of the app.

## Constraints
- Single-file front end (`index.html`); email and PDF are produced by a Google Apps Script not in this repo. Front end can only send new payload fields; Apps Script edits are delivered as snippets for the owner to paste.
- Tesseract OCR is already loaded and used for IMEI.

## Approaches considered
1. Render image in browser (canvas/HTML), send base64 to Apps Script. **Chosen** (owner picked it): front-end only, Apps Script just attaches.
2. Send price only, Apps Script renders. Rejected: much more script work.

## Design
- **Gate:** tapping "ดำเนินการเพื่อลง IMEI" on a queue item (not at login, not on the queue list) shows a modal with take-photo / choose-file buttons. Staff may go back to the queue at any time, but cannot enter the form for that case until a screenshot is uploaded.
- **Read & verify:** after upload, OCR fills `contractNo` and IMEI/Serial. A confirm panel shows both with the screenshot thumbnail; staff edit if wrong, otherwise submit directly. Submit stays blocked until a screenshot is present and both fields validate (iPhone IMEI 15 digits; iPad Serial ≥ 8 chars; contract number digits).
- **Care table & accuracy:** 9 price tiers from the poster (boundary: price <= 15,000 uses the first tier; 15,001-22,000 the second, etc.). Cash price and the Mobile Care Plus fee are read from the uploaded screenshot (the real contract) with the system's model price as fallback. The tier's fee from the table is cross-checked against the fee on the screenshot; on a mismatch the verify panel warns and staff must confirm/correct before sending. The image shows only what the contract says. Poster is titled for iPhone; the sample iPad contract (19,900 -> 1,600) matches the same table, to be confirmed by the owner.
- **Payload:** `submitStaffForm` gets `contractNo`, `serialLabel` ("Serial Number" for iPad, "หมายเลข IMEI" for iPhone), `careImage`.
- **Apps Script snippets provided:** attach/inline `careImage`; "เลขที่สัญญา" label; no masking of serial; name cell `line-height >= 1.6`, bottom padding, no `overflow:hidden`; three buttons (Android, iOS, web) in RocketBoost purple.

- **Consent/e-signature:** second checkbox text (owner chose): "ข้าพเจ้ารับทราบว่า ลายมือชื่อที่เขียนบนหน้าจอนี้ ใช้เป็นลายมือชื่ออิเล็กทรอนิกส์ได้" (no statute name). Web form only: the consent checkboxes, e-signature text and retention notice are NOT added to the customer email or PDF, and the existing email/PDF layout is otherwise untouched except the changes listed above. Wording lives in `index.html`.
- **Retention:** the front end cannot delete server data. A time-driven Apps Script trigger (daily) deletes rows/files older than 90 days; snippet delivered with the other Apps Script changes. Browser-side: the saved staff signature in localStorage gets a timestamp and is discarded after 90 days.

## Left to the builder
- OCR preprocessing for the screenshot, thumbnail size, exact copy of the gate modal, SVG icon drawing.
- Pending from owner: Google Play and App Store URLs (web assumed `https://rocketboost.co.th`), and ideally the Apps Script email/PDF code.
