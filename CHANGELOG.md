# Changelog

All notable changes to **KittyCursor** are documented in this file.
Releases and Windows installers are available on [GitHub Releases](https://github.com/SabilMurti/KittyCursor/releases).

## [2.5.0] — 2026-12-28

### Fixed
- **Zero File Explorer Freeze:** Isolated cross-process `UiaProbe` (`GetGUIThreadInfo` + `IUIAutomation::GetFocusedElement` with strict 200ms `IUIAutomation2` connection/transaction timeouts) and `PeakMeter` onto dedicated background worker threads, and switched `SetWindowPos` calls to `SWP_ASYNCWINDOWPOS` so opening heavy folders in File Explorer never stalls the 60 Hz cursor emitter.

### Added
- **Native Rust Audio Engine (`KittyCursor` in Volume Mixer):** Moved desktop SFX synthesis and custom WAV/MP3/OGG/M4A playback from WebView2 `AudioContext` to a native Rust WASAPI mixer (`rodio 0.23` inside `kitty-cursor.exe`). Windows 11 Volume Mixer now natively displays **`KittyCursor`** with the app icon instead of `Microsoft Edge WebView2`, and the audio stream opens lazily only when SFX is enabled (zero WebView2 Audio Utility overhead on desktop). Web Playground continues to use Web Audio seamlessly.

## [2.4.2] — 2026-12-27

### Improved
- **Pin-in-place Belly Rub (`purr_turn`):** When petting the cat back-and-forth, the pet now **stops and stays calmly in place** underneath your cursor so you can actually rub its belly smoothly instead of dragging it sideways! Keeps extending the belly-rub animation while rubbing within leash radius (`max(145, 175 × scale)` px), and smoothly unlocks to follow again the moment you move the cursor away.

### Added
- **Fast local build tooling:** Added `[profile.release-fast]` (`lto = "thin"`, `codegen-units = 16`, `sccache`-ready) and `scripts/build-ui.mjs` (`npm run build:fast` / `npm run build:release`) with live staged progress bar, elapsed timer, and Windows Terminal taskbar progress.

## [2.4.1] — 2026-12-27

### Fixed
- **Music Beat Bounce head pitch:** Flipped `beatBounce` head and spine pitch upward (*mendangak*) instead of bowing downward (`headT.rx -= 0.32`, `sp1.rx -= 0.08`, `sp2.rx -= 0.10`), while preserving the downward nod strictly when actively typing on the 3D mini keyboard.

### Added
- **Web Playground direct latest installer download** (`Download v2.4.x` via allowlisted GitHub Releases API + `sessionStorage` cache + `/releases/latest` fallback).
- **Search & Social SEO:** GitHub topics, OpenGraph/Twitter Large Card (`og-preview.png`), canonical URL, JSON-LD `SoftwareApplication`, `robots.txt`, `sitemap.xml`, and Google Search Console verification file.

## [2.4.0] — 2026-12-27

### Added
- **Walking Hind Legs during Drag:** While holding and dragging in the play-bow pose, the front paws stay extended gripping the drag vector while the **hind legs actively walk/scramble** in alternating diagonal steps with subtle hip sway, tail wag, and velocity-scaled cadence.
- **Dynamic World-Space FX:**
  - **Paw-anchored strike pop:** Projects the actual 3D paw bone (`FL_Low_L` / `FL_Low_R`) through the orthographic camera onto screen coordinates so impact effects pop **directly under the striking paw** — never off on the mouse cursor.
  - **Single-pop impact latch:** Added a one-shot latch (`slapFxFired`) in `catProceduralAnimator.ts` so every slap fires **exactly one crisp pop** (delicate hairline shockwave ring + radial ticks + compact cream cartoon puff cluster; zero repeated smoke during the sticky hold).
  - **Tail-anchored scroll whip arcs** rotated along `facingYaw` and scroll direction, **drag hind-leg step puffs**, **pounce landing bursts**, and **4-point star sparkles** in the `Soft` FX preset.
- **Richer Layered Procedural Web Audio SFX (`catSfx.ts`):**
  - Added DynamicsCompressor mastering + pitch jitter (`±6–12%`) across all sounds.
  - Upgraded **paw slap / double slap** (3-layer tactile pad transient + squishy body thump + soft cartoon pop).
  - Upgraded **meow** (dual-oscillator formant synth mimicking *e→a→o* vowel glide with vibrato) and **purr** (warmer breathing lowpass rumble).
  - Added **mechanical PBT keycap thock** (`keyTap`), **drag hind-leg step pat** (`dragStep`), **cat trill chirp** (`happyChirp`), **pounce whoosh + landing**, **stretch sigh**, and **3-note kalimba break chime**.
- **Comprehensive Media & Social Preview:** Added looping README GIFs, a Threads/social preview MP4 (`docs/media/kittycursor-preview.mp4`), and moved release history into `CHANGELOG.md`.

### Fixed
- **Random forward-facing snap/blink:** Fixed `isMusicGrooving` flipping `targetYaw` forward immediately on brief mouse pauses (now waits until `idleSecs > 1.5s && speed <= 24`), and tightened accidental belly-rub trigger (`Math.abs(dx) > 16`, horizontal dominance, `petScore > 5.8`).
- **Unexpected top-right corner perching:** Changed `windowPerch` default to `false` and added an explicit hint when `Window Perching` overrides `Rest Position: Here`.
- **Music Beat Bounce not detecting Voicemeeter / multi-endpoint audio:** Upgraded `audio_meter.rs` to enumerate **ALL active render endpoints** and take the MAX peak (plus auto-refresh every 5 s / on error and periodic heartbeat emits in `win_input.rs`) so music players routed through Voicemeeter, Bluetooth, USB DACs, or `eMultimedia` always drive Music Beat Bounce and prevent sleeping.

### Improved
- **Cursor Offset restored in Settings → Pets** (right next to `Size`) and added to Playground.
- **Cross-device performance:** Cached 3D paw bones (`pawBoneL`/`pawBoneR`) once at load to eliminate per-slap scene-graph traversals.
- **Neumorphism Web Playground Overhaul:** Soft light/dark Neumorphism UI with custom styled scrollbars, **Typing Practice text input**, draggable **`document.txt`** card for hind-leg drag testing, and a built-in **Lo-Fi Beat Music Player** (`lofiBeat.ts`, 92 BPM Web Audio synth + live EQ bars).

## [2.3.1] — 2026-12-27

### Added
- **Live Animated 3D Pets Grid in Settings (`Pet3DGridLive.tsx`):** Replaced static PNG thumbnails in the 12-pet picker with a single shared high-DPI WebGL canvas (`setViewport`/`setScissor`, scroll culling, live breathing, pointer look, active bounce, and instant Cat coat/style/outline/accessory sync).
- **Keyboard Typing Trigger Mode (`Any Key` / `Text Input Only`):** Choose whether the 3D mini keyboard appears on any key press or only when typing printable keys inside an editable text field (privacy-safe Win32 `GetGUIThreadInfo` + UI Automation `ControlType`/`ValuePattern`, ignoring shortcuts and never logging/storing key codes or text).
- **Minimum Keys Sub-Setting (`1–20` keys):** Configure how many keystrokes in a burst are required before the 3D keyboard pops up (e.g. `1` for instant trigger or `5` after typing a word).
- **Rest Position Setting (`Here` / `Bottom R` / `Bottom L` / `Top R` / `Top L`):** Pick whether the pet rests at the cursor or trots to a screen corner. Always performs a full **body stretch first**, turns to **face forward** (never backward), and **keeps dancing instead of resting** while music plays.

### Fixed
- Fixed black horizontal dash glitch during fast slaps (CSS variable mismatch `--tick-ang`/`--tick-dist` → `--ang`/`--dx`/`--dy` + `--dir` on `.cat-whip-line`).
- Removed invisible viewport edge clamps, removed reserved taskbar strip gap in `overlay_bounds()`, and stopped lowering the overlay beneath `Shell_TrayWnd` so the pet moves freely everywhere including above the taskbar.

### Improved
- Extended sticky slap contact hold (`48 ms → 135 ms` with subtle press settle) and added cartoon cream dust/smoke puffs.
- Stronger perceptual music beat bounce curve, full 60 fps during music playback, floating note badge, and companion beat sync.

## [2.3.0] — 2026-12-27

### Added
- **3D Mini Mechanical Keyboard (`catKeyboard3D.ts`):** Cel-shaded pastel mini keyboard pops in beneath the pet while typing with animated keycap presses and alternating front paw taps.
- **Unified Full-Tail Scroll Whip:** Scroll up/down triggers a dynamic 6-segment tail sweep adapted to both scroll direction and `facingYaw`.
- **Supine Belly Rub (`terlentang manja`):** Gentle back-and-forth petting rolls the pet onto its back (`Hips rz = PI` with `+Y` offset above the shadow).
- Added `Type`, `Tail Scroll`, and `Slap R` preview buttons in Settings and Playground.

### Changed
- Double-click and middle-click trigger alternating single-paw slaps with subtle realistic torso/head crunch and forward reach.
- Removed all UIAccess/UAC helper code (`uiaccess-helper/`, `uiaccess.rs`, `app-uiaccess.manifest`, `setup-uiaccess.ps1`) to restore a clean, single-process sandboxed WebView2 app.

## [2.2.0] — 2026-12-27

### Added
- Experimental hybrid pure-Win32 UIAccess helper prototype (later removed in `v2.3.0`).

## [2.1.1] — 2026-12-27

### Changed
- Investigated Windows 11 25H2 WebView2 controller rejection (`HRESULT 0x80070057`) under `uiAccess="true"` with isolated UDF and diagnostic logging.

## [2.1.0] — 2026-12-27

### Added
- Snappy default paw slap (`42 ms` up / `68 ms` down / `48 ms` hold / `82 ms` return) and 9-control **Animation Speeds** section (`Master`, `Slap Wind-Up`, `Slap Slam`, `Walk & Run`, `Scroll`, `Drag`, `Idle & Sleep`, `Tricks`, `Reactions`) with accumulated phase clocks and live millisecond readout.
- Polished Neumorphism range slider tracks replacing dark native Chromium bars.

## [2.0.0] — 2026-12-27

### Added
- **Pure Full-3D Architecture:** Removed legacy 2D renderer code — all 12 species run exclusively in Three.js 3D.
- **Soft White Neumorphism Settings:** Rebuilt Settings into 4 rounded tabs (**Pets**, **Play**, **Audio**, **System**) with 3D pet thumbnails.
- **Full 3D Parity:** Support for **0–2 real 3D mini companions** (`Mini Clones` / `Mixed`), all 5 toys (`Yarn`, `Mouse`, `Feather`, `Fish`, `Random`), and **Keep-Awake Food Bowl**.

### Fixed
- Removed backward slide during clicks.
- Restored `Microsoft.Windows.Common-Controls v6.0.0.0` dependency to fix `TaskDialogIndirect` entry-point error.

## [1.5.2] — 2026-12-27

### Improved
- Verified overhead-to-floor paw slap (`rz = ±0.58 rad`, `rx = -2.18 → -0.42 rad`) frame-by-frame at `20 ms/frame`.

## [1.5.1] — 2026-12-27

### Added
- One-click UIAccess button in Settings (later removed in `v2.3.0`).

### Improved
- Calm paw-only slaps and smooth 360° velocity-based drag.

## [1.5.0] — 2026-12-27

### Added
- **All 12 Animals in True 3D (`pet3DBuilder.ts`):** Parametric cel-shaded 3D rigs sharing the same skeleton hierarchy for Fox, Bunny, Puppy, Bear, Shiba, Red Panda, Hamster, Duck, Frog, Penguin, and Capybara alongside the Blender-sculpted 3D Cat.

## [1.4.2] — 2026-12-27

### Changed
- Switched default renderer back to full 3D Cat inside a static fullscreen WebGL layer.
- Added dynamic 360° cursor-directed slaps and widened tall-ear edge clamps.

## [1.4.1] — 2026-12-27

### Added
- Windows 11 auto-hide taskbar edge handling (later removed in `v2.3.1` per user preference for unrestricted movement over taskbar).
- Missing animation previews wired (`Groom`, `Loaf`, `Knead`, `Tail Chase`, `Scratch Ear`, `Stalk`, `Pounce`, `Eat`).

## [1.4.0] — 2026-12-27

### Added
- 12 procedural animal species, **Siamese** and **Silver Tabby** coats, **Groom / Loaf / Knead / Tail Chase / Scratch Ear / Stalk & Pounce / Eat** animations.
- Toy suite (`Yarn`, `Mouse`, `Feather`, `Fish`, `Random`), Keep-Awake Food Bowl (`SetThreadExecutionState`), multi-pet companions (`0–2`), `Ctrl+Scroll` zoom guard, side-button ignore, and `60 ms` right-click debounce.
