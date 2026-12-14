# Processed check (#/scan)

A phone-first page for checking how processed a food is. Open https://fitness.russellbridge.co.uk/#/scan in Safari on the iPhone (Share → Add to Home Screen to make it an app icon) and allow the camera.

- **Scan**: point the back camera at a barcode (or type the number). Data comes from Open Food Facts.
- **Score 0-100** with a band (Great / Good / Limit / Avoid often). It's built from the NOVA group (estimated from the ingredients if the database has none), additives of concern (colours with UK hyperactivity warnings, nitrites, titanium dioxide, sweeteners, emulsifiers, phosphates…), ultra-processing markers in the ingredients (syrups, hydrogenated fat, flavourings, isolates), and the UK FSA traffic lights per 100 g. Fibre and protein add a little.
- **What's in it**: tap any flag for a plain-English reason.
- **Better swaps**: less-processed products in the same category sold in the UK (Open Food Facts search).
- **No barcode?** Photograph the ingredients and nutrition label. The server reads it with Claude (needs ANTHROPIC_API_KEY and the app key on the phone).
- **Add to food log** with a gram amount (needs the app key). Recent scans are kept on the phone under History.

Rules live in `src/scan/processing.ts`; they're a guide, not medical advice.
