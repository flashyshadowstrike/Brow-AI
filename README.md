# Brow AI

Brow AI is a local-first, browser-based interactive storytelling studio.

Users create original worlds, stories, characters, and playable scenarios. They can download compatible language models to run locally in their browser, customize prompts, and build multi-step AI engines that pass information between model nodes and pause for user input.

## Run Brow AI on Windows with Node.js

1. Install **Node.js 20 LTS or newer** from [nodejs.org](https://nodejs.org/). The installer includes npm.
2. Download the project using the green **Code** button on GitHub, then choose **Download ZIP**.
3. Extract the ZIP file.
4. Open the extracted `Brow-AI` folder.
5. Double-click **`start.bat`**. It installs dependencies the first time and starts Brow AI.
6. Open the local URL printed in the terminal (normally `http://localhost:5173`). To use Brow AI from a phone or tablet on the same trusted Wi-Fi, find your computer’s LAN IPv4 address (for example with `ipconfig` on Windows) and open `http://YOUR-COMPUTER-IP:5173` on the mobile device. Allow Node.js through Windows Firewall for private networks if prompted. Do not expose the Vite development server directly to the public internet.

Keep the terminal window open while using the app. Press `Ctrl+C` in that window to stop it.

### Run from a terminal instead

Open PowerShell in the extracted project folder and run:

```powershell
npm install
npm start
```

For a production build:

```powershell
npm run build
npm run preview
```

## Current implementation

- React + TypeScript + Vite static app shell.
- Dark story-studio interface with Overview, My Stories, Model Library, Engine Studio preview, and Settings.
- Story creation and interactive play flow.
- Stories and settings stored locally in IndexedDB.
- JSON story export.
- Browser-side text generation through two engines: Transformers.js (WebGPU/WASM) and MLC WebLLM (WebGPU), with a shared chat-generation interface.
- Searchable model catalog with explicit browser candidate, experimental, advanced-local, and server-class labels.
- DeepSeek V4 Flash is catalogued transparently as server-class; it is not falsely presented as a browser-downloadable model.

## Product principles

- **Local-first inference:** Story conversations and model inference stay on the user's device whenever possible. An internet connection may still be needed to browse a model catalog and download model files.
- **Creator-owned stories:** Users can create, edit, test, export, and optionally share their own stories.
- **Customizable engines:** Each engine node can have its own model, system prompt, generation settings, input mapping, and output mapping.
- **Persistent world state:** Stories can include editable lore, characters, locations, events, relationships, goals, and session memories.
- **Transparent model handling:** Show model source, license, size, runtime compatibility, and hardware requirements before download.
- **Progressive enhancement:** The app should remain navigable when WebGPU or a supported model runtime is unavailable, and explain which capabilities are missing.

## Model strategy

Brow AI prioritizes output quality over raw speed. The catalog is intentionally broad, but catalog presence does not mean a checkpoint is supported by the current browser runtime. Each entry must be labelled honestly:

- **Browser candidate:** candidate checkpoint for the current Transformers.js/WebGPU adapter.
- **Experimental:** browser load may fail because of architecture, ONNX export, quantization, or browser limitations.
- **Advanced local:** larger models intended for future GGUF/WebGPU or other local-runtime adapters.
- **Server-class:** models whose full weights require server-grade infrastructure. These are informational entries only; Brow AI does not send story data to them.

The current inference adapter uses Transformers.js with WebGPU and 4-bit quantization where supported, plus a WASM backend for compatibility on browsers without working WebGPU. Runtime selection is available in the Model Library. The model catalog and adapter must be tested together on actual browsers and devices before any checkpoint is promoted to stable support. Do not claim that a model is supported merely because its Hugging Face repository exists.

DeepSeek V4 Flash is included in the catalog, but its published model is approximately 284B total parameters and is not a realistic browser-local download. Hosted DeepSeek API models are not silently used by Brow AI.

## Main product areas

1. **Discover** — browse community stories and reusable engines.
2. **My Stories** — create and manage private, unlisted, and public stories.
3. **Story Creator** — configure title, cover, premise, setting, opening scene, characters, lore, media, and endings.
4. **Play** — interactive narrative chat with user-controlled actions, branching, regenerate/edit/undo, and session controls.
5. **Memory & Lore** — manage world facts, character profiles, timeline events, relationships, goals, and retrieval notes.
6. **Model Library** — inspect, download, load, unload, and remove supported local models.
7. **Engine Studio** — visually connect model, user-input, memory, condition, and output nodes.
8. **Settings** — storage, privacy, model runtime, performance, accessibility, and export/import.

## Free hosting and client-side architecture

Brow AI should be deployable as a static website on a free static-hosting tier. The hosting provider should only deliver the built application assets; it should not run model inference, execute story engines, or store ordinary user sessions.

- **Static deployment:** Build the React application into static HTML, CSS, JavaScript, and assets suitable for GitHub Pages, Cloudflare Pages, or another free static host.
- **Browser inference:** Run supported models on the user's device through WebGPU/WebAssembly-compatible runtimes. Model downloads should come directly from their declared model hosting source where possible, not be proxied through Brow AI's hosting.
- **Local persistence:** Store stories, engine definitions, settings, and session data in IndexedDB. Provide export/import because browser data can be cleared.
- **No required backend:** Core story creation, playback, prompt processing, and engine orchestration must work without an application server, database, account system, or paid API.
- **Optional network features:** A remote community catalog, account sync, comments, or user publishing would require some external service. Keep these optional and separate from the core experience.
- **Performance:** Lazy-load editor/runtime modules, avoid downloading models until the user requests them, show model sizes before download, and unload models when practical.
- **Privacy:** Make it clear that story content and inference remain local unless the user deliberately exports or shares data or uses an optional external service.

Free hosting providers have quotas and terms that can change. The project should avoid depending on any one provider-specific backend feature.


## Adaptive mobile and memory handling

Brow AI now reads browser-exposed hardware hints (coarse `navigator.deviceMemory`, processor concurrency, and WebGPU adapter limits) and calculates a conservative **application model-memory ceiling**. The ceiling is automatically lower on phones/tablets, reduced further when WebGPU is unavailable or the device reports few CPU cores, and higher on capable desktops. Model rows show an approximate peak-memory estimate and the loader refuses candidates above the current ceiling.

These are estimates, not a measurement of free RAM or a guarantee against browser/OS memory pressure. Browsers intentionally hide exact free-memory data, and some mobile browsers do not expose `deviceMemory` or WebGPU. In those cases Brow AI uses a conservative fallback. A model that passes the estimate can still fail due to its ONNX export, browser backend, GPU limits, or actual memory availability.

The mobile layout uses a bottom navigation bar, safe-area padding, larger touch targets, and a single-column model list. The UI is designed to remain usable on narrow phone screens as well as tablets and desktops.

## BrowserAI-inspired runtime direction

The reference project demonstrates a multi-engine browser architecture (WebGPU-accelerated MLC, Transformers, and a WASM/GGUF route) with explicit model loading and progress. Brow AI is adopting the useful architectural ideas—runtime-aware model selection, local inference, load progress, and device-aware safeguards—without copying BrowserAI's code or claiming its engines/models are already integrated. The current active adapter remains Transformers.js; additional engines require separate compatibility and device testing.


## Local inference runtimes

The current runtime adapter layer supports two Transformers.js execution backends:

- **WebGPU** — preferred in Auto mode when the browser exposes WebGPU; uses the configured 4-bit quantization path.
- **WASM** — CPU/WebAssembly fallback; uses the configured 8-bit quantization path and is generally slower.

The Model Library lets users choose Auto, WebGPU-only, or WASM-only. Auto tries WebGPU first and then retries with WASM if GPU initialization or model loading fails. The selected runtime and fallback are reported in the interface. These are two backends under Transformers.js, not separate MLC/llama.cpp engines. MLC/WebLLM and GGUF engines remain future work and must not be shown as available until integrated and tested.


## Mobile devices and adaptive memory

The app switches to a touch-friendly bottom navigation and responsive layouts on narrow screens. A phone or tablet can open the app over the same trusted Wi-Fi network while Node.js runs on your computer.

Brow AI estimates a conservative model-memory budget using the browser's coarse Device Memory hint when available, device class, CPU concurrency, and WebGPU availability. It blocks catalog candidates whose estimated peak memory exceeds that budget and automatically reduces generation length and retained conversation context on constrained devices. The runtime can fall back from WebGPU to WASM.

Browsers do not expose exact free RAM or total VRAM, and websites cannot set a hard system/GPU memory ceiling. The displayed budget is a planning estimate, not a guarantee. WebGPU support varies by mobile operating system and browser; WASM is the compatibility fallback and may be slower.


## Multi-engine local inference

Brow AI now integrates two independent browser inference engines:

- **Transformers.js** supports compatible ONNX checkpoints. Auto prefers WebGPU and retries with WASM when GPU model initialization fails. Users can also force either backend.
- **MLC WebLLM** loads MLC-compiled checkpoints through its own WebGPU engine. Its package is dynamically imported only when an MLC model is selected, keeping the initial app bundle lighter.

The first MLC catalog entry is Qwen2.5 0.5B Instruct in the published `q4f16_1` MLC format. This is an actual MLC model ID, not a normal Hugging Face Transformers checkpoint. MLC requires WebGPU and does not silently fall back to CPU; use a Transformers/WASM model on browsers without WebGPU. First-time model loading downloads and caches model artifacts in the browser and can take time/storage.

The engine APIs are integrated, but individual model/browser/device combinations still require real-device validation. The catalog should only label models as browser candidates until they have been tested on target browsers.
