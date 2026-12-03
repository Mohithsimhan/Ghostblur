# GhostBlur — Zero-Server Screenshot Redactor

A 100% client-side privacy tool that detects and irreversibly redacts sensitive strings (API keys, `.env` secrets, emails, phone numbers, IP addresses, PAN, and 12-digit IDs) directly in your browser. **Images never leave your device.**

## Key Features
- **Zero-Server WASM OCR:** Powered by `Tesseract.js` running locally in browser memory.
- **Auto Dark-Mode OCR Boost:** Detects dark IDE/terminal screenshots, inverts luminance, boosts contrast, and upscales 2x offscreen for high detection accuracy.
- **Sub-Word Secret Slicing:** Redacts only the secret value in `API_KEY=secret123` while keeping the key name readable.
- **Custom Words & Regex:** Live filtering for project names, domains, or `/regex/` patterns without rescanning.
- **Manual Drag-to-Redact:** Click and drag to obscure faces, logos, or QR codes with `Ctrl+Z` undo.
- **Irreversible Output + EXIF Stripping:** Averages pixel blocks directly onto an HTML5 Canvas and strips device EXIF metadata on export.
- **Clipboard Copy & Audit Log:** Copy redacted PNGs in one click or export a zero-secret `.txt` redaction audit receipt.

## Tech Stack
- Vanilla HTML5, CSS3, JavaScript (ES6+)
- `Tesseract.js` v7 (Client-Side WebAssembly OCR)
- HTML5 Canvas API & Web Clipboard API

## Run Locally
```bash
python3 -m http.server 8000# Ghostblur
