# rydellfilm – firmaappen för Android

Webbappen (`web/index.html`) är samma sida som körs som artifact på claude.ai. Android-appen visar den i en WebView
och lägger till `shim.js`, som ersätter Claude-plattformens funktioner:

- data sparas i telefonens lagring (localStorage och IndexedDB för kvittobilder)
- kvittoläsning går via Claude API med din egen nyckel (sparas bara på telefonen)
- export av SIE och säkerhetskopior sparas i Hämtade filer/rydellfilm

Varje push till `main` bygger en signerad APK och lägger den under Releases.

Uppdatera webbappen: kopiera ny `index.html` till `web/` och pusha. Uppdatera SDK:n i shimmen: `cd shim && npm i && npm run build`.
