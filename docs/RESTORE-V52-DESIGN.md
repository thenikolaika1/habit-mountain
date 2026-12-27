# Habit Mountain 2.1.4 — exact original v52 design (PWA v56)

## Scope

Owner's final decision: original v52 design in full; no visual accessibility exceptions, no Premium Design A/B/C/D, no new design. Work on `fix/restore-v52-design` only, on top of the prior candidate `919508b2e56dc3a75cd819441be1622833162dfc`, whose parent is the published v55 `318f08740d0013008c2e2405ae69b32d827a2d82`. Reference v52 is `5e908784e18c92374f14837ae8c36a08b81ee533`. No reset/rewrite of branch history and no Pages publication.

## Restoration

- All eight CSS files are byte-for-byte the v52 originals, including typography, palette, original gradients, calendar contrast and states, navigation labels, inputs, controls, settings, dialogs, onboarding, celebration, original motion and responsive rules. Original viewport and presentation markup/interaction restored from the v52-era data-protection release v53. The original small targets, narrow-screen label issues and original zoom setting are intentionally back. No "Сегодня" shortcut on Progress; no extra "Текущий месяц" shortcut on habit detail. Actual today's entries remain editable.
- No changes to storage, state, calculations, points, achievement logic, illustration assets or SW cache manifest relative to v55. Verified persistence, safe import/validation, pre-import backup/restore, raw recovery export, safe text handling, scoped reset, stale-write safeguards remain. New security/recovery states/wording from v53 remain because they implement required data protection; styled by original CSS, not a redesign.
- Numeric draft fix remains (preserving arrays through no-op focus/blur and mode switches; total correctly displayed, latest values/zero preserved). This is a functional correction, not stylistic. Original numeric keyboard mode and visible controls restored.
- Nonvisual ARIA labels for calendar dates, selected theme, navigation, modal and numeric controls retained; newer focus management, keyboard-specific interaction and target sizing reverted where they departed from v52 source/behavior. No claim of WCAG conformance.
- Version remains 2.1.4 / SW v56. Only candidate branch is updated; production remains v55.

## Reproduction / evidence

Local isolated Chromium + Playwright. Fixed Dec 27, 2026; same synthetic habits and history in all versions; blocked external fonts consistently, no personal data. Original CSS comparison: RED (previous candidate 7 of 8 mismatched) → GREEN 8/8. Capture all six routes (Progress, Habits, per-habit calendar, Challenges, Achievements, Settings) at 320/375/390/430 px in both themes, reference v52, deployed v55 and candidate. 144 render states (48 candidate), no document horizontal overflow/image load failure/JS exceptions in synthetic fixtures. At 390 px, 10 primary screenshots and six additional screenshots (Progress bottom, add habit modal, onboarding in each theme) match original v52 pixel-for-pixel on repeated runs. Achievements also matched exactly in one complete run; another run had minute Chromium JPEG resampling differences confined to the unchanged photo (same file, geometry and all outside pixels). The two settings-bottom frames differ only in the displayed release version. Numeric fixture uses a single number for visual comparison; arrays tested separately, because v52 erroneously made today's stored sets display as blank. Original small-screen overlap/clipping with other content is not claimed fixed. Native iPhone Safari/VoiceOver not tested; Chromium mobile emulation plus iPhone 13 lifecycle test.

Commands (set CHROMIUM_PATH to local Chromium):
- `node --test tests/*.test.mjs`: 23/23 pass.
- `node scripts/check-data-protection-browser.cjs`: 9/9 pass (including failed-write preservation, invalid import, backup/restore, injection, stale edit, multiple tabs, isolated reset).
- `LEGACY_ROOT=<v55> node scripts/check-habit-lifecycle-browser.cjs`: desktop + emulated iPhone lifecycle and installed v55→v56 pass, JSON/entries unchanged, offline passes.
- `ORIGINAL_ROOT=<v52> PUBLISHED_ROOT=<v55> SCREENSHOT_DIR=<folder> node scripts/check-exact-v52-browser.cjs`: exact CSS, full screen matrix, original touch/click interactions and PNG comparisons (requires test-only pngjs for image decode). Tests also switch theme and navigate/search/open cards/modals.
- `node scripts/check-accessibility-mobile-ux-browser.cjs`: 14 pass, 15 fail by design under the user's revised requirements. Passing includes numeric mode switching/zero, preservation of sets on no-op focus/blur, actual Today list editing, theme state, date ARIA, navigation, dialog name, original scrims and shortened keyboard viewport. Failing: narrow settings labels (2), future calendar contrast (2), light today and completed contrast (2), keyboard focus trap/restoration (2), challenge Enter/Space (2), listbox keyboard (1), 44 px controls (4). These are the explicitly accepted original shortcomings, not silently suppressed tests.
- `node scripts/check-original-design-browser.cjs` (prior partial-restoration suite): 10 pass / 2 fail; prior 44px edit target expectation conflicts with explicit original 30px edit icon in both themes. Tests left unchanged for transparent comparison.

No testing against live user's data. No publication authorized. Await explicit approval of the new commit before moving the actual Pages ref.
