# SOLARIS GT

An open-world 3D driving and racing game built with **TypeScript**, **React**, **Vite**, and **Three.js**.

## Features

- **Seamless Open World (4 Connected Zones):**
  - **Coastal Highway:** Wide oceanfront loop with high-speed bends and cliff views.
  - **Harbor Downtown:** City avenue grid with lit building facades at dusk and night.
  - **Canyon Pass:** Elevated mountain switchbacks and summit overlook arch.
  - **Timber Backroad:** Dirt and gravel forest route built for rally handling.
- **6 Playable Car Classes & Instant Switching:**
  - `Kaze RS` (Coupe), `Valiant V8` (Muscle), `Vespera GT` (Hyper), `Terra WRX` (Rally), `Meridian S` (Sedan), and `Sprint 84` (Retro).
  - Switch cars anywhere in free roam (`V`) and choose from 5 clearcoat factory paint swatches per car.
- **3 Balanced Lighting Moods:**
  - Toggle live between **Soft Day**, **Blue Hour Dusk**, and **Clear Night** (with warm streetlamps, glowing windows, and soft ground-projected headlight beams).
- **World Life & Events:**
  - Ambient AI traffic with near-miss boost recharge, stunt ramps, breakable cones, and landmarks including a coastal lighthouse with a rotating beacon.
  - Playable events: **Downtown Circuit**, **Coastal Sprint**, **Canyon Touge**, **Drift Zone**, and **Speed Traps**.
  - Personal best times, drift scores, and speed trap speeds saved locally in `localStorage`.
- **Interactive World Map:**
  - Press `M` (or click the minimap) to fast travel to any zone or launch any event directly.
- **Synthesized Web Audio:**
  - Distinct per-class engine notes, tire screech, gravel texture noise, boost whoosh, impact thuds, and event chimes—zero external audio downloads required.

## Controls

| Key | Action |
| --- | --- |
| `W` / `A` / `S` / `D` or Arrow Keys | Drive & steer |
| `Space` | Drift / handbrake |
| `Shift` | Boost |
| `V` | Open/close Garage car switcher |
| `M` | Open/close World Map & Fast Travel |
| `E` | Start nearby event |
| `C` | Cycle camera (Chase, Low Chase, Hood, Photo) |
| `P` | Toggle Photo orbit camera (drag to orbit) |
| `R` | Reset car to nearest road |
| `Esc` | Pause / close overlay |

Touch controls appear automatically on coarse-pointer mobile devices.

## Getting Started

```bash
npm install
npm run dev
```

The app runs locally at `http://localhost:3000`.

### Scripts

- `npm run dev` — Start the Vite development server on port 3000.
- `npm run build` — Build the production bundle into `dist/`.
- `npm run preview` — Preview the production build locally.
- `npm run lint` — Run TypeScript type checking (`tsc --noEmit`).

### Run Tests

```bash
npx tsx --test src/game/openWorldRules.test.ts
```

## Tech Stack

- **3D Engine & Assets:** Three.js loading local `.glb`/`.gltf` models (`car.glb`, `env.glb`, photogrammetry boulders, moss rock sets, and grass via Draco decoding), Poly Haven `.hdr` IBL skyboxes (`day.hdr`, `dusk.hdr`, `night.hdr`), and Poly Haven PBR diffuse/normal/roughness maps (`asphalt_02`, `coast_sand_rocks_02`)
- **Lighting & Post-Processing:** `ACESFilmicToneMapping`, wet-road planar `Reflector` with dampness shader, `EffectComposer` + `N8AO` ambient occlusion + `UnrealBloomPass` + `OutputPass` (hardware GPUs)
- **Physics:** Decoupled **Rapier3D** (`@dimforge/rapier3d-compat`) WASM world with static terrain trimesh, city/boulder cuboids, dynamic vehicle chassis, and kinematic traffic/rival bodies
- **UI:** React 19, Tailwind CSS v4, Lucide Icons
- **Build & Tooling:** Vite, TypeScript, Node test runner (`tsx`)
- **Audio:** Web Audio API procedural synthesis

See `public/CREDITS.md` for full third-party asset attribution and licenses.

## Privacy & Data

This project runs entirely client-side with no backend server, analytics, or external API keys required. Personal bests are stored solely in your browser's `localStorage`.

## License

Apache-2.0
