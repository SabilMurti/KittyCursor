<div align="center">

# KittyCursor

**Interactive 3D sticker desktop pets for Windows** — built with **Tauri v2**, **Rust**, **React**, and **Three.js**, paired with a live browser playground sharing the exact same 3D engine.

[![Latest Release](https://img.shields.io/github/v/release/SabilMurti/KittyCursor?color=ff8e6e&label=Download)](https://github.com/SabilMurti/KittyCursor/releases/latest)
[![Live Playground](https://img.shields.io/badge/Playground-Try%20in%20Browser-ff8e6e)](https://sabilmurti.github.io/KittyCursor/)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-0078d4)](https://github.com/SabilMurti/KittyCursor/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Changelog](https://img.shields.io/badge/Changelog-Full%20History-6c63ff)](CHANGELOG.md)

<br />

![KittyCursor — 3D Sticker Pets for your Cursor](docs/promo/00-thumbnail-16x9.png)

**[Try Live Web Playground →](https://sabilmurti.github.io/KittyCursor/)** &nbsp;·&nbsp; **[Download Windows Installer →](https://github.com/SabilMurti/KittyCursor/releases/latest)** &nbsp;·&nbsp; **[Preview Video (MP4)](docs/media/kittycursor-preview.mp4)** &nbsp;·&nbsp; **[Changelog](CHANGELOG.md)**

</div>

---

## Showcase

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/promo/01-threads-cover.png" alt="KittyCursor — Give your cursor a 3D pet" width="100%" />
      <br /><sub><b>01 · Meet KittyCursor</b> — 3D sticker companion everywhere on your desktop</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/promo/02-threads-typing.png" alt="KittyCursor — 3D Mini Keyboard Typing" width="100%" />
      <br /><sub><b>02 · 3D Mini Keyboard Typing</b> — Any Key / Text Input Only · Zero Keylogging</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/promo/03-threads-actions.png" alt="KittyCursor — Slap, Drag Walk, Tail Whip & Belly Rub" width="100%" />
      <br /><sub><b>03 · Expressive 3D Physics</b> — Slap, Hind-Leg Drag, Tail Whip &amp; Belly Rub</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/promo/04-threads-12-pets.png" alt="KittyCursor — 12 Live 3D Pets in Settings" width="100%" />
      <br /><sub><b>04 · 12 Live 3D Pets</b> — Real animated 3D models &amp; 8 cat coats</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/promo/05-threads-features.png" alt="KittyCursor — Dark Studio & Desktop Features" width="100%" />
      <br /><sub><b>05 · Built for Daily Use</b> — Dark Studio, Music Beat Bounce, Taskbar Free &amp; .ani</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/promo/06-threads-cta.png" alt="KittyCursor — Try Live Playground & Windows Installer" width="100%" />
      <br /><sub><b>06 · Try Free in 10 Seconds</b> — Live Web Playground &amp; v2.4.0 Installer</sub>
    </td>
  </tr>
</table>

> **Full Preview Clip:** Watch or share [`docs/media/kittycursor-preview.mp4`](docs/media/kittycursor-preview.mp4) (`1080×1080`, H.264, `faststart` — ready for Threads, Instagram, and X).

---

## Features

### 12 True 3D Animated Species
All pets share the same skeletal rig and custom cel-shaded sticker shader (`fwidth()` anti-aliased stripes + die-cut cream outline):

**Cat** (`Fluffy` Blender-sculpted high-poly & `Classic` sleek) · **Fox** · **Bunny** · **Puppy** · **Bear** · **Shiba** · **Red Panda** · **Hamster** · **Duck** · **Frog** · **Penguin** · **Capybara**

- **8 Cat Coats + Custom Colors:** `Orange`, `Tuxedo`, `Cream`, `Calico`, `Siamese` (seal-point shader mask), `Silver Tabby`, `Gray`, `White`, plus custom Fur/Stripe pickers.
- **3D Accessories & Outlines:** `Bow`, `Hat`, `Glasses`, `Collar`, and `Normal | Thin | None` sticker outline.
- **3D Companions (`0–2`):** Spawn extra **Mini Clones** or **Mixed** 3D pets that follow in formation and gather around the Food Bowl.

### Expressive 3D Animations & Physics
- **True 360° Free Movement:** Smooth spring follow, turn banking, and vertical pitch across every screen edge, corner, and **above the taskbar** (zero artificial walls).
- **Paw-Anchored Single-Pop Slaps:** Left/right/double clicks fire a snappy overhead-to-floor slam (`42 ms` up · `68 ms` down · `135 ms` sticky hold · `82 ms` return) with **exactly one crisp pop** projected from the real **3D paw bone** (`FL_Low_L` / `FL_Low_R`) — never floating on the cursor.
- **Hind-Leg Walking Drag:** Hold & drag in the play-bow pose with front paws gripping forward while the **hind legs actively walk** with trailing dust puffs and soft step foley.
- **Unified Full-Tail Scroll Whip:** Scrolling whips the 6-segment tail dynamically based on scroll direction and `facingYaw` (respects `Ctrl+Scroll` zoom guard).
- **3D Mini Keyboard Typing:** Privacy-safe bongo-style paw taps on a cel-shaded pastel keyboard. Choose **`Any Key`** or **`Text Input Only`** (Win32 caret + UI Automation `ControlType`/`ValuePattern`, ignoring shortcuts and never logging/storing keystrokes) plus **`Min Keys to Trigger` (`1–20`)**.
- **Smart Rest & Music Dance Mode:** Choose **`Here`** or any screen corner (`Bottom R`, `Bottom L`, `Top R`, `Top L`). Always performs a full **body stretch first**, turns to **face forward**, and **keeps dancing instead of resting** while music plays.
- **Live 3D Settings (`Pet3DGridLive`):** Soft white Neumorphism UI with **4 tabs** (**Pets**, **Play**, **Audio**, **System**) and live animated 3D models rendered in a single shared WebGL canvas.
- **9 Animation Speed Controls:** Live multipliers for `Master`, `Slap Wind-Up`, `Slap Slam`, `Walk & Run`, `Scroll`, `Drag`, `Idle & Sleep`, `Tricks`, and `Reactions` with millisecond readouts.
- **Desktop Toys & Keep-Awake Food Bowl:** `Yarn` (Verlet string physics), `Wind-up Mouse` (flee AI), `Feather Wand`, `Plush Fish`, `Random`, **Laser Pounce**, and **Food Bowl** (`SetThreadExecutionState`, timers `15m | 30m | 1h | 2h | ∞`).

### Layered Procedural Web Audio SFX
Zero bundled audio bloat — every sound is synthesized live through a mastered `DynamicsCompressorNode` with natural pitch randomization:
- **3-layer paw slap & double slap** (tactile transient + squishy body thump + cartoon pop)
- **Dual-formant meow** (*e→a→o* vowel glide with vibrato) & **breathing purr rumble**
- **Mechanical PBT keycap thock**, **drag step pat**, **tail whip whoosh**, **pounce swoosh**, **cat trill chirp**, **stretch sigh**, and **3-note kalimba chime**
- Plus **custom `.wav` / `.mp3` / `.ogg` / `.m4a` upload** (up to 2 MB, magic-byte validated) for Meow and Purr.

### Windows Integration & Safety
- **Zero-lag Win32 hooks:** Lock-free `WH_MOUSE_LL` + `WH_KEYBOARD_LL` with `60 ms` right-click debounce and side-button ignore.
- **Hardware cursor replacement:** Native cursor blanking (`SetSystemCursor`), optional `Keep I-Beam`, and automatic restoration via `SPI_SETCURSORS` on disable, exit, `Ctrl+C`, panic, and uninstall.
- **Animated `.ani` shell cursors:** Automatically swaps to a real 48×48 32-bit animated `.ani` cat cursor over `Alt+Tab`, `Win+V`, Start Menu, and Task Manager using documented Win32 APIs (`Cat .ani | OS Arrow | Off`).
- **Fullscreen auto-hide:** Pauses WebGL and restores the native cursor during games & fullscreen video.
- **Interactive Web Playground:** Styled in soft light/dark **Neumorphism** with custom scrollbars, a **Typing Practice input**, draggable **`document.txt`** card for hind-leg drag testing, and a built-in **Lo-Fi Beat Music Player** (92 BPM Web Audio synth + live EQ bars).
- **Dynamic multi-monitor support**, **multi-endpoint audio peak detection** (works seamlessly with Voicemeeter, Bluetooth, USB DACs & HDMI), **GPU acceleration profiles** (`Auto | High | Eco`), **JSON profile export/import**, and **CNG SHA-256 verified auto-updater**.

![KittyCursor animated .ani shell cursors for Alt+Tab and Win+V](docs/screenshots/shell-cursors-preview.png)

---

## Interactions & Shortcuts

| Input | Action |
| :--- | :--- |
| Move mouse | 360° walk / run with spring physics & turn tilt |
| Left click | Snappy left paw slap (single pop right under paw) |
| Right click | Snappy right paw slap |
| Middle / double click | Alternating single-paw slap with torso crunch & reach |
| Scroll up / down | Dynamic full-tail whip (`Ctrl+Scroll` ignored) |
| Hold + drag | Play-bow drag with walking hind legs & step puffs |
| Rub left-right gently | Supine belly rub + purr chirp |
| Shake violently | Dizzy spin & flop |
| Type on keyboard | 3D mini keyboard + alternating paw taps (configurable) |
| Volume keys (Desktop) | Happy meow + bounce |
| Idle | Stretch → Sit → Lie down → Sleep (skips rest while music plays) |

### Global Hotkeys (Windows)
| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Alt+K` | Open Settings |
| `Ctrl+Alt+C` | Toggle pet on/off & restore OS cursor |
| `Ctrl+Alt+S` | Cycle size presets (`50% → 70% → 100%`) |
| `Ctrl+Alt+B` | Toggle skeleton bones overlay (`Show Bones`) |

---

## Installation (Windows)

1. Download **`KittyCursor_2.4.0_x64-setup.exe`** from [Releases](https://github.com/SabilMurti/KittyCursor/releases/latest).
2. *(Optional)* Verify the SHA-256 checksum listed in the release notes.
3. Run the installer. Because this is an independent open-source build without a paid EV code-signing certificate, Windows SmartScreen may show *"Unknown publisher"* — click **More info → Run anyway** only if you downloaded from this repository or built it yourself.
4. Click the **KittyCursor** tray icon (or press `Ctrl+Alt+K`) to open Settings.

> **Tip:** If your pet walks up to the top-right corner of an active window while idle, toggle **Window Perching** off inside **Settings → Audio** so it stays strictly at your chosen **Rest Position** (`Here` or a screen corner).

---

## Build from Source

Prerequisites: **Node.js 20+**, **Rust (stable MSVC)**, and **WebView2** (pre-installed on Windows 11).

```bash
npm install

# Run standalone web playground locally
npm run dev:web

# Build static web playground -> dist-web/
npm run build:web

# Run Rust unit tests
cargo test --manifest-path src-tauri/Cargo.toml

# Build desktop app & NSIS installer -> src-tauri/target/release/bundle/nsis/
npx tauri build
```

---

## Architecture

```text
├── public/models/
│   ├── cat_cursor_hq.glb              # Sleek classic rigged 3D cat
│   └── cat_cursor_fluffy.glb          # High-poly Blender-sculpted fluffy 3D cat
├── src/
│   ├── components/
│   │   ├── CatCursorStage.tsx         # Shared Three.js + FX engine (desktop & web)
│   │   ├── DesktopCatOverlay.tsx      # Thin Tauri/Win32 overlay adapter
│   │   ├── Pet3DGridLive.tsx          # Single-WebGL-context live 3D picker grid
│   │   ├── SettingsApp.tsx            # Soft white Neumorphism settings UI
│   │   └── PlaygroundApp.tsx          # GitHub Pages interactive playground
│   ├── scene/
│   │   ├── catMaterials.ts            # Custom GLSL cel/SDF fur shader & sticker hull
│   │   ├── catProceduralAnimator.ts   # Procedural skeletal animator & one-shot FX latch
│   │   ├── catKeyboard3D.ts           # Cel-shaded 3D mini mechanical keyboard
│   │   ├── catAccessories.ts          # Bone-attached bow, hat, glasses & collar
│   │   ├── pet3DBuilder.ts            # Parametric 3D rigs for 11 extra species
│   │   ├── multiPetSim.ts             # 0–2 companion formation AI
│   │   └── toyPhysics.ts              # Yarn Verlet, Mouse flee AI & Food Bowl
│   ├── utils/catSfx.ts                # Layered Web Audio synth & custom buffer player
│   └── types.ts                       # Settings schema & palette resolver
├── src-tauri/src/
│   ├── audio_meter.rs                 # Core Audio peak meter (zero recording)
│   ├── keep_awake.rs                  # SetThreadExecutionState keep-awake timer
│   ├── lib.rs                         # Tauri commands, tray menu & sandboxed SFX I/O
│   ├── settings.rs                    # Sanitized config (%APPDATA%\KittyCursor)
│   ├── updater.rs                     # HTTPS checker + CNG SHA-256 verified updater
│   └── win_input.rs                   # Hooks, UIA text-input probe & .ani shell swap
├── docs/
│   ├── media/                         # 1080×1080 preview MP4
│   ├── promo/                         # 16:9 thumbnail & 6-slide showcase pack
│   └── screenshots/                   # High-res stills & shell cursor preview
├── CHANGELOG.md                       # Full version history
└── .github/workflows/pages.yml        # Automated GitHub Pages deploy
```

---

## Release History

See **[CHANGELOG.md](CHANGELOG.md)** for the full version-by-version history.

## License

Released under the **[MIT License](LICENSE)** by **Sabil Murti**.
