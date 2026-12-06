# Third-party notices

## Dust — Sparkle design system

Career OS's visual language (color palettes and semantic tokens, type scale, radii, shadows and component
recipes in `src/app/globals.css`, `src/components/ui/*` and `src/components/app/sparkle.tsx`) is adapted from
Dust's open-source design system **Sparkle**: https://github.com/dust-tt/dust/tree/main/sparkle

Career OS is an independent project, not affiliated with or endorsed by Dust. No Dust logo or brand asset is used.

```
Copyright (c) 2022 Stanislas Polu

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Other bundled assets and libraries

- **Gelasio** font (`public/fonts/gelasio/`, CV PDF template): SIL Open Font License 1.1, copyright the Gelasio
  Project Authors. Full text in `public/fonts/gelasio/LICENSE`.
- **Atkinson Hyperlegible Next** font (`@fontsource-variable/atkinson-hyperlegible-next`, « Lecture facilitée » in
  Paramètres → Apparence): SIL Open Font License 1.1, Copyright 2020-2024 The Atkinson Hyperlegible Next Project
  Authors (https://github.com/googlefonts/atkinson-hyperlegible-next). Full text in the package's `LICENSE` file.
- **OpenDyslexic** font (`@fontsource/opendyslexic`, « Dyslexie » in Paramètres → Apparence): SIL Open Font License
  1.1, Copyright (c) 2019-07-29, Abbie Gonzalez (https://abbiecod.es), with Reserved Font Name OpenDyslexic; Copyright
  (c) 12/2012 - 2019. Full text in the package's `LICENSE` file.
- **simple-icons** (technology icons on the profile page, service marks in Paramètres → Connexions): CC0 1.0. Brand
  icons remain trademarks of their owners.
- **@react-pdf/renderer** (CV PDF rendering): MIT.
- **@modelcontextprotocol/sdk** (Model Context Protocol client and sign-in, Paramètres → Connexions): MIT, copyright
  Anthropic, PBC.
- **imapflow** (reading a connected mailbox): MIT, copyright Postal Systems OÜ.
- **PDF.js** (`pdfjs-dist`, document viewer, served unmodified by `/pdfjs/<version>/…`): Apache License 2.0, Mozilla
  and individual contributors. Its decoders of scanned pages keep their own licenses, shipped next to them in the
  package's `wasm/` folder: JBIG2 / CCITT (from PDFium, BSD 3-clause, copyright The PDFium Authors), OpenJPEG
  (BSD 2-clause), QCMS (MIT, Mozilla Corporation and Marti Maria). Text-reading on the server uses the copy bundled
  in **unpdf** (MIT).
- **ical.js** (reading other calendars on the Calendar page, Mozilla): Mozilla Public License 2.0, used unmodified;
  source at https://github.com/kewisch/ical.js.
- **country-flag-icons** (country flags on the Sources fiables page, served by `/api/flags/:code`): MIT, copyright
  (c) 2020 @catamphetamine.
- **@huggingface/transformers** and **onnxruntime-node** (local dictation): Apache License 2.0 / MIT. The Whisper model
  (`Xenova/whisper-small`, downloaded on first use) is released under the MIT License by OpenAI.
- **OpenStreetMap** map tiles: © OpenStreetMap contributors (ODbL), shown with attribution on the map.
- **Photon** (komoot, place suggestions while typing, queried through `/api/places/search`): open source geocoder
  (Apache License 2.0); its data is © OpenStreetMap contributors (ODbL), credited under the suggestion list.
- **ECB euro reference rates** (indicative currency conversions): published by the European Central Bank, reused
  with attribution ("taux BCE").
