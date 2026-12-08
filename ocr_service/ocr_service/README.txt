Aravai photo reader service (recommended)
=========================================

A small local Python service (OpenCV + a 7-segment decoder, RapidOCR as a fallback; no cloud) that reads
  POST /weight  -> the weight shown on a weighing machine display
  POST /qr      -> the machine QR code in the photo
Both take JSON { "image": "data:image/jpeg;base64,..." }.
It is used for every weight that is checked against a photo: batching, filtering / roasting / grinding O/P,
blending and packing.

Why it is needed
----------------
The Node reader in the backend (tesseract) cannot read the 7-segment LED display of the factory's Essae scales
(tested on a real 112.2 kg photo: UNREADABLE). This service reads them exactly.

How the weight is read (app.py + sevenseg.py)
---------------------------------------------
1. the lit LED display is found by its colour (cyan / green / red / amber); a dark photo is brightened first
2. sevenseg.py reads the digits the way the display draws them: the lit bar cores, the italic slant straightened,
   a tilted photo levelled, each digit decoded from its 7 bars, the decimal point located
3. the display is read from 3 crops x several stroke maps; the digits must agree, otherwise "retake"
4. safety rules - it refuses ("retake the photo") rather than guess when:
   - a bar is half lit (glare, smudge), two digits are joined, a digit is cut by the edge of the photo / crop,
     a decimal point has no digit after it, another lit area reads a longer number that contains this one
   - the reads disagree (a clear, repeated majority is needed)
   - the digits are clear but no decimal point was seen ("no_dot": the app then asks for a closer photo)
5. only when no LED display is in the photo at all (LCD scale) the general OCR (RapidOCR) is used

Tested on: the real Essae photo in 15 variants (size, tilt, light, blur, JPEG) and 960 generated displays with
every digit 0-9 in three LED colours - 0 wrong readings; the rest either exact or "retake".

Install (once)
--------------
1. Install Python 3.12 (64-bit) from python.org.
2. From this folder:
     python -m venv .venv
     .venv\Scripts\python.exe -m pip install -r requirements.txt
3. Keep it running, e.g. with pm2:
     pm2 start .venv\Scripts\python.exe --name aravai-ocr --interpreter none -- -m uvicorn app:app --host 127.0.0.1 --port 8002
     pm2 save
   Check in a browser on the server: http://127.0.0.1:8002/health  ->  {"ok":true}
4. In aravai-backend/.env add, then restart the API:
     OCR_SERVICE_URL=http://127.0.0.1:8002
     OCR_SERVICE_TIMEOUT_MS=60000        (optional, default 60000)

Optional environment variables of the service
---------------------------------------------
  WEIGHT_DECIMALS=1   if a display always shows N decimals, a reading without a visible point gets them (off by default)

Behaviour in the app
--------------------
- OCR_SERVICE_URL not set: only the Node reader is used (cannot read 7-segment LED displays well).
- OCR_SERVICE_URL set: this service is asked. If it is not running / times out, the backend logs a warning and
  uses the Node reader for that photo, so weighing never stops because of the service.
- A photo is never approved on an error: an unreadable display stays UNREADABLE and the operator retakes it.
