# KittyCursor

An open-source, interactive **3D sticker cat desktop cursor** for Windows built with **Tauri v2**, **Rust**, **React**, and **Three.js**, paired with a live browser playground sharing the exact same renderer.

- **Live Web Playground:** https://sabilmurti.github.io/KittyCursor/
- **Windows Download:** https://github.com/SabilMurti/KittyCursor/releases/latest
- **License:** [MIT](LICENSE)

![KittyCursor Web Playground — Light Studio with Orange Tabby & Yarn Ball](docs/screenshots/playground-light.png)

## Features

### Desktop App (Windows 10 / 11)
- **True 360° Procedural Skeletal Cat:** Smooth, continuous angle tracking with spring follow, turn banking, vertical pitch, and custom toon/cel-shaded GLSL shader with `fwidth()` anti-aliased stripes and die-cut sticker outline.
- **Snappy Cartoon Animations:** Idle breathing, trot, gallop, left/right/double paw downward slam, directional scroll moves (`scroll_scratch` & `scroll_tail_whip`), drag play-bow, belly-rub petting roll (`purr_turn`), dizzy flop (`spin_fall`), loading spinner, meow, stretch, sit, lie down, sleep, and wake up.
- **Minimalist Effects & Web Audio SFX:** Airy hairline impact ticks spaced cleanly outside the paw tip (`Minimal | Soft | Off`), synthesized meow/purr/slap/swipe sounds, plus **custom audio upload** (`.wav`, `.mp3`, `.ogg`, `.m4a`, up to 2 MB, magic-byte validated).
- **Real 3D Fluffy Model (`Fluffy 3D | Classic`):** Switch live between the sleek classic cat (`cat_cursor_hq.glb`) and a high-poly Blender-sculpted fluffy kitten (`cat_cursor_fluffy.glb` — layered cheek ruffs, forehead ahoge tuft, cream cloud chest mane, inner-ear wisps, and lush plume tail), both rendered with the crisp flat 2D cel shader and die-cut sticker outline.
- **Typing Rhythm, Window Perching & Music Beat Bounce:** Privacy-safe bongo-style paw tapping with rhythmic blinking & brief `^ ^` squints as you type (**zero keylogging**), automatic idle trotting onto the active window title bar, and gentle audio-peak head/ear bounce via Windows Core Audio `IAudioMeterInformation` (no recording).
- **Customization & Accessories:** 6 fur presets (`Orange`, `Tuxedo`, `Cream`, `Calico`, `Gray`, `White`) + custom fur/stripe color pickers, 3D mini accessories (`Bow`, `Hat`, `Glasses`, `Collar`), and sticker outline toggle (`Thick | Thin | None`).
- **Desktop Toys & Reminders:** Interactive bouncing **Yarn Ball** or **Mouse** toy that reacts when the cat bats near it, plus an optional **Pomodoro / break reminder** (`5–90 min`) with chime, meow, and stretch animation.
- **Windows Integration & Safety:**
  - Low-overhead lock-free `WH_MOUSE_LL` + `WH_KEYBOARD_LL` hooks with zero cursor stall.
  - Native cursor blanking (`SetSystemCursor`) with optional `Keep I-Beam` for typing.
  - Automatic cursor restoration via `SPI_SETCURSORS` on disable, exit, `Ctrl+C`, panic, and uninstall.
  - **Animated `.ani` hardware cursor over Windows shell overlays** (`Alt+Tab`, `Win+V` Clipboard History, Start Menu, Quick Settings, tray overflow, and Task Manager) — real 48×48 32-bit animated cursors rendered directly from `cat_cursor_hq.glb` for all 6 fur presets, loaded via documented Win32 `LoadCursorFromFileW` + `SetSystemCursor` (no certificate, Admin, or undocumented band APIs required!). Configurable as `Cat (.ani) | OS Arrow | Off`.
  - **Fullscreen auto-hide** (`SHQueryUserNotificationState` + monitor rect check) pauses WebGL and restores the native cursor during games and fullscreen video.
  - **Dynamic multi-monitor bounds** automatically reposition and resize the overlay when displays change.
  - **GPU acceleration profiles (`Auto | High GPU | Eco`)**: configures WebView2 rasterization flags before launch, dynamic DPR cap, idle/active frame pacing, viewport caching, and bounded FX DOM nodes.
  - **In-app auto-updater (`Update & Restart`)** checks GitHub Releases silently on startup, downloads the verified installer over HTTPS, checks **SHA-256 via Windows CNG (`bcrypt.dll`)** before launching, and aborts/deletes immediately on mismatch.
  - Neutral **Windows 11 Fluent** settings window (automatic Light/Dark mode, responsive 1–2 column layout, JSON profile export/import, About card).
  - System tray quick presets (`Small 50%`, `Medium 70%`, `Large 100%`) and desktop toy toggles.

### Live Web Playground
Built directly from `KittyCursor`'s shared [`CatCursorStage`](src/components/CatCursorStage.tsx) engine (zero Tauri dependencies) — what you test in the browser is the exact same model, shader, animations, toys, and SFX as the Windows app.

![KittyCursor Playground — Dark Studio, Calico, Bow, Mouse Toy & Show Bones](docs/screenshots/playground-dark-bones.png)

![KittyCursor Playground — Tuxedo, Glasses & Belly Rub Pose](docs/screenshots/playground-belly-rub.png)

## Interactions & Shortcuts

| Input | Action |
| :--- | :--- |
| Move mouse | 360° walk / run with spring physics & turn tilt |
| Left click | Fast left paw downward slam |
| Right click | Fast right paw downward slam |
| Middle click / double click | Heavy double paw slam |
| Scroll down | Downward claw scratch |
| Scroll up | Horizontal tail whip |
| Hold + drag | Play-bow drag pose |
| Rub left-right gently | Belly-rub roll + purr (`elus`) |
| Shake violently | Dizzy spin & flop |
| Volume keys (Desktop) | Happy meow + bounce |
| Idle | Sit → Stretch → Lie down → Sleep |

### Global Hotkeys (Windows)
| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Alt+K` | Open Settings window |
| `Ctrl+Alt+C` | Toggle cat on/off & restore OS cursor |
| `Ctrl+Alt+S` | Cycle size presets (`50% → 70% → 100%`) |
| `Ctrl+Alt+B` | Toggle skeleton bones overlay (`Show Bones`) |

## Installation (Windows)

1. Download **`KittyCursor_2.0.0_x64-setup.exe`** from [Releases](https://github.com/SabilMurti/KittyCursor/releases/latest).
2. Verify the SHA-256 checksum listed in the release notes if desired.
3. Run the installer. (Since this is an independent open-source build without a paid EV code-signing certificate, Windows SmartScreen may show *"Unknown publisher"* — click **More info → Run anyway** only if you downloaded from this repository or built it yourself.)
4. Click the **KittyCursor** tray icon (or press `Ctrl+Alt+K`) to open Settings.

### Optional: Local Self-Signed `uiAccess="true"` Setup
Windows requires `uiAccess="true"` executables to be digitally signed by a locally trusted certificate and installed inside `C:\Program Files\`. An opt-in helper script is provided for users who want the overlay to float above elevated desktop apps (e.g., Task Manager, Admin terminals):

```powershell
# Run in PowerShell as Administrator
.\scripts\setup-uiaccess.ps1 -Install

# To completely remove Program Files copy, shortcut, and local cert:
.\scripts\setup-uiaccess.ps1 -Uninstall
```

> **Windows 11 Shell Overlays (`Alt+Tab`, `Win+V`, Start Menu, Task Manager):** Windows places Immersive Shell surfaces above normal `HWND_TOPMOST` windows. Rather than relying on undocumented band hacks, KittyCursor **automatically swaps to a real 48×48 animated `.ani` hardware cat cursor** rendered from the same 3D model so the cat stays visible above *every* Windows layer with 100% official APIs — zero Admin, zero certificates, and zero antivirus warnings. Optional `setup-uiaccess.ps1` remains available if you also want the full 3D overlay above elevated apps.

![KittyCursor animated .ani shell cursors for Alt+Tab and Win+V](docs/screenshots/shell-cursors-preview.png)

## Build from Source

Prerequisites: **Node.js 20+**, **Rust (stable MSVC)**, and **WebView2** (pre-installed on Windows 11).

```bash
npm install

# Run standalone web playground locally
npm run dev:web

# Build static web playground -> dist-web/
npm run build:web

# Build desktop app & NSIS installer -> src-tauri/target/release/
npx tauri build
```

## Architecture

```text
├── public/models/
│   ├── cat_cursor_hq.glb              # Classic rigged 3D cat model
│   └── cat_cursor_fluffy.glb          # High-poly Blender-sculpted fluffy 3D cat model
├── src/
│   ├── components/
│   │   ├── CatCursorStage.tsx         # Pure Three.js + DOM engine (shared by desktop & web)
│   │   ├── DesktopCatOverlay.tsx      # Thin Tauri/Win32 adapter
│   │   ├── SettingsApp.tsx            # Neutral Windows 11 Fluent settings UI
│   │   └── PlaygroundApp.tsx          # Public GitHub Pages interactive playground
│   ├── scene/
│   │   ├── catMaterials.ts            # Custom GLSL cel/SDF fur shader & sticker outline hull
│   │   ├── catProceduralAnimator.ts   # Procedural skeletal animation state machine
│   │   ├── catAccessories.ts          # Bone-attached 3D bow, hat, glasses, collar
│   │   └── catCursorRig.ts            # Fallback procedural rig & shared state types
│   ├── utils/catSfx.ts                # Web Audio synth + custom buffer player
│   └── types.ts                       # Settings schema & palette resolver
├── src-tauri/
│   ├── src/
│   │   ├── audio_meter.rs             # Core Audio peak meter (zero audio recording)
│   │   ├── lib.rs                     # Tauri commands, tray menu, sandboxed SFX I/O
│   │   ├── settings.rs                # Sanitized persistent config (%APPDATA%\KittyCursor)
│   │   ├── updater.rs                 # HTTPS release checker + CNG SHA-256 verified updater
│   │   └── win_input.rs               # WH_MOUSE_LL, WH_KEYBOARD_LL, perch & shell cursors
│   ├── app-uiaccess.manifest          # Opt-in uiAccess="true" manifest
│   └── tauri.conf.json
├── scripts/
│   ├── gen-icons.mjs                  # Generates app icons from vector SDF
│   └── setup-uiaccess.ps1             # Opt-in local signing & Program Files installer
└── .github/workflows/pages.yml        # Automated GitHub Pages deployment
```

## v2.0.0 Highlights
- **Pure Full-3D Architecture (2D Removed):** Removed obsolete 2D renderer code (`SpriteCompanionStage`, `proceduralSprite2D`, `compactOverlay`) — **all 12 species now run exclusively in silky, jitter-free Three.js 3D!**
- **Cozy Plush Settings Redesign + Real 3D Animal Icons:** Rebuilt Settings into 4 warm, rounded tabs (**Pets**, **Play**, **Audio**, **System**) with a **live 3D thumbnail card picker** (generated offscreen at startup with 0 KB extra PNG bloat!) and removed all dead/unused toggles.
- **Full 3D Parity for Toys, Food Bowl & 3D Companions:** Single-pass WebGL scissor renderer now supports **0–2 real 3D mini companions** (`Mini Clones` or `Mixed`), **all 5 toys** (`Yarn` Verlet string, `Mouse` flee AI, `Feather`, `Fish`, `Random`), and **Keep-Awake Food Bowl** right inside 3D!
- **Fixed Slap Backward Slide & UIAccess Crash:** Removed `pawReach * 1.4` slide-back during clicks, and restored `Microsoft.Windows.Common-Controls v6.0.0.0` dependency inside `app-uiaccess.manifest` to permanently eliminate the **`TaskDialogIndirect`** entry-point error!
- **Verified Overhead-to-Floor Slap & Smooth 360° Drag:** Flared paw-only slap (`rz = ±0.58 rad`, `rx = -2.18 → -0.42 rad`) audited frame-by-frame at `20ms/frame`, plus silky 360° velocity-based drag.

## v1.5.2 Highlights
- **Verified Overhead-to-Floor Paw Slap (`catProceduralAnimator.ts`, `proceduralSprite2D.ts`):** Audited frame-by-frame at `20ms/frame` virtual clock (`0ms → 340ms`) across both **3D Cat** and **3D Fox**. Switched active slap paw(s) to direct keyframe evaluation (zero damping lag), flared wind-up outward (`rz = ±0.58 rad`, `rx = -2.18 rad`) so the raised paw clears the cheek cleanly, then snaps fast **straight down to the floor (`-0.42 rad`)** with impact sparks while head & body stay completely still.

## v1.5.1 Highlights
- **One-Click UIAccess Button in Settings (`src-tauri/src/uiaccess.rs`):** Added **`Enable UIAccess (UAC)`**, **`Update UIAccess (UAC)`**, and **`Uninstall`** buttons right inside **Cursor & System** settings with live status (`Not installed` / `Installed` / `Active (UIAccess)` / `Windows SDK missing`). Embeds `setup-uiaccess.ps1` and `app-uiaccess.manifest` directly inside the binary and triggers standard Windows UAC (`ShellExecuteW` `"runas"`) — zero manual PowerShell needed!
- **Calm Paw-Only Slaps & Smooth 360° Drag (`catProceduralAnimator.ts`, `proceduralSprite2D.ts`):** Clicking moves **only the matching left/right paw** cleanly (head, hips & torso stay calm and steady — zero rubbery jumping/twisting), and dragging rotates smoothly in **full 360°** following cursor motion direction.

## v1.5.0 Highlights
- **ALL 12 Animals in True 3D (`src/scene/pet3DBuilder.ts`):** Built a zero-bloat parametric cel-shaded 3D rig (~4 kB gzip, 0 KB extra `.glb` files, instant 0ms switching) for **Fox**, **Bunny**, **Puppy**, **Bear**, **Shiba** (curled donut tail!), **Red Panda** (ringed tail & white eye mask!), **Hamster** (puffy cheek pouches!), **Duck** (wings, orange bill & webbed feet!), **Frog** (crowning 3D eyes!), **Penguin** (flippers & tuxedo!), and **Capybara** (signature orange yuzu + leaf on head!) alongside the Blender-sculpted **3D Cat**.
- **Shared Skeleton & Full Animation Parity:** Every 3D animal uses the exact same bone hierarchy as `cat_cursor_fluffy.glb` — inheriting all **22+ animations**, **360° dynamic cursor-directed slaps**, **typing blinks**, **music bounce**, **accessories**, **eye moods**, and **Show Bones** automatically.
- **Crisp Polished Details:** Snug Penguin webbed feet, richer duckling yellow, fuller Shiba donut tail curl, wider Puppy spotted floppy ears, and fuller Red Panda muzzle.

## v1.4.2 Highlights
- **Full 3D Default (Zero Jitter):** Switched default renderer back to **`3D Cat`** (`compactOverlay: false`) inside a static fullscreen WebGL layer — eliminating `SetWindowPos` window-tracking jitter and awkward front-facing 2D legs. (`2D Animals` remains available as an optional mode.)
- **Dynamic 360° Cursor-Directed Slaps & Reaches (3D & 2D):** Clicking above, below, left, or right of the pet snaps `targetYaw` toward the exact cursor vector and dynamically pitches the head, torso, and active paw(s) — punching **upward** when clicking above, slamming **downward** when clicking below, and reaching straight toward the cursor while dragging.
- **Top-Right / Tall-Ear Clip Fix (Bunny & All Species):** Widened edge clamps (`padTop = 70 * effScale + 4`, `padBottom = 52 * effScale`, `padX = 48 * effScale`) and compact window padding (`102 * max(0.84, sc)`) so even mid-hop **Bunny** ears never clip at `y = 0` or top-right corners.

## v1.4.1 Highlights
- **True 2.5D Articulated Procedural Rig:** Upgraded 2D species renderer from flat front-facing capsules to a 24°-elevated orthographic 3D-joint rig with painter's-algorithm depth sorting, soft translucent limb seams (zero sausage-tube caps), cute white socks, and crisp 360° side/front/back profiles across all 12 species.
- **Unmistakable Cute Animations & Micro-Behaviors:** Crystal-clear `Groom`, `Knead`, `Scratch Ear`, 360° orbiting `Tail Chase`, `Belly Rub`, `Dizzy`, `Loaf`, `Eat`, plus clean-room behavior polish inspired by `catsor` (`30%` still stare → `3 Hz` butt-wiggle `Stalk & Pounce` with reversal gate), `enorsona/cat-cursor` (tooltip-courtesy idle back-up), and `cat-cursor-win` (5-rapid-click happy `Meow`).
- **Windows 11 Auto-Hide Taskbar Fix:** Cleared `WS_EX_APPWINDOW`, widened unobstructed taskbar hover gap to `4px` (clearing `2px` `EdgeUiInputWndClass`), and actively lowers the overlay beneath `Shell_TrayWnd` when the cursor enters the taskbar edge.
- **Bottom/Corner Edge-Clip Fix (2D, 3D & Compact Overlay):** Exposed logical `get_overlay_bounds` from Rust so JS matches the exact unobstructed desktop rect, clamped main pet + companions + 3D canvas cleanly inside screen bounds so pets never slice off the bottom or corner edges.
- **3D Mode Preview & Framing Fix:** Wired all missing animation previews (`Groom`, `Loaf`, `Knead`, `Tail Chase`, `Scratch Ear`, `Stalk`, `Pounce`, `Eat`) in `CatCursorStage`, widened camera `halfSpan` (`1.72`), and centered `Belly Rub` (`hipsOffset.x = 0.28`).

## v1.4.0 Highlights
- **Hybrid Procedural 2D Canvas Engine (Default, Zero WebGL):** `overlay.js` shrunk **91%** (`694 kB` → `48 kB` / `16 kB` gzip) with Three.js lazy-loaded strictly when switching to **3D Cat**.
- **12 Clean-Room Animal Species:** `Cat`, `Fox`, `Bunny`, `Puppy`, `Bear`, `Shiba`, `Red Panda`, `Hamster`, `Duck`, `Frog`, `Penguin`, and `Capybara` (with orange yuzu!), plus species-specific gaits (hops, leaps, waddles, penguin belly-slide).
- **New Cat Coats (2D & 3D):** **Siamese** (seal-point shader mask & blue eyes) and **Silver Tabby**.
- **New Cute Animations:** `Groom`, `Loaf`, `Knead`, `Tail Chase`, `Scratch Ear`, `Stalk & Pounce` (laser wiggle), and `Eat`.
- **Full Toy Suite & Keep-Awake Food Bowl:** `Yarn` (Verlet string physics), `Wind-up Mouse` (flee AI), `Feather Wand`, `Plush Fish`, `Random`, and **Food Bowl** powered by Win32 `SetThreadExecutionState` (zero fake mouse moves, timers `15m | 30m | 1h | 2h | ∞`).
- **Multi-Pet Companions (`0–2`):** Mini clones or mixed species following in formation and waiting around the Food Bowl.
- **Compact Dynamic Overlay Window:** Single `~280×280px` window tracks the active bounding box instead of covering the entire monitor.
- **Quick-Win Win32 Guards:** `Ctrl+Scroll` zoom guard, mouse side-button ignore, and `60ms` right-click debounce.

## Inspiration & Ethics

KittyCursor is an independent, clean-room open-source project inspired by interactive desktop sticker-pet cursor concepts and engineering patterns from permissively licensed open-source projects (`SpaceX-Vision/CatCursor` MIT, `Nemo-TuTu/CatCursor-Native` MIT, `enorsona/cat-cursor` MIT, `zmf678/cat-cursor-win` MIT, and `ozanenginoglu/catsor` Apache-2.0). All source code, Rust Win32 integration, GLSL shaders, procedural 2D/3D engines, toys, Web Audio synthesizer, UI, icons, and bundled 3D models were created from scratch under the [MIT License](LICENSE). No proprietary code, binaries, branding, or unlicensed assets were copied.
