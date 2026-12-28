# Changelog

All notable changes to Brow AI are documented here.

## Unreleased

- Applied the uploaded monochrome black-and-white interface refresh while retaining responsive layouts and local-first styling.
- Added per-story lorebooks with keyword-triggered context and always-active entries.
- Added persistent memory facts to each story and included them in generation context.
- Added generation inspection with estimated prompt/output tokens, elapsed time, and throughput; reasoning traces are explicitly not fabricated when runtimes do not expose them.
- Added regenerate-last-response and undo-last-turn controls.
- Hardened generation timing against zero-duration measurements and retained legacy story compatibility through optional lore/memory fields.


- Made the visible model catalog client-only by excluding cloud-only entries; hosted inference models are not listed.
- Added the wllama/llama.cpp GGUF runtime for in-browser local model execution with WebGPU/WASM.
- Added a direct GGUF URL loader. Model files are fetched by the browser from the model host and are never proxied through Brow AI hosting.
- Expanded the local catalog with major GPT-OSS, Qwen, Gemma, Llama, DeepSeek, Phi, Granite, and other family size variants.
- Added GGUF URL-required controls so catalog entries are not misrepresented as one-click compatible checkpoints.
- Updated README privacy and deployment guarantees: static hosting serves assets only; prompts and inference stay on the device.


- Expanded the searchable catalog with popular models and families from LM Studio, including Mistral 5 Nano, Qwen4, Gemma 4, Qwen3.8/3.6/3.5, DeepSeek V4.1 Flash 1214, GLM 5.4, Nemotron, Devstral, Ministral, Phi, and more.
- Added clear local-download versus cloud-only catalog metadata and direct LM Studio source links; new GGUF/MLX entries are marked Planned Runtime until Brow AI has a compatible loader.
- Updated Model Library wording to distinguish the model catalog from currently supported on-device inference.
- Updated README model strategy to explain checkpoint-format compatibility and confirm cloud catalog entries never receive story prompts.

- Moved MLC WebLLM model initialization and generation into its official dedicated Web Worker handler/client architecture.
- Moved Transformers.js model initialization and generation into a dedicated module worker with progress/error message handling.
- Added worker lifecycle cleanup: unloading terminates the active inference worker and rejects pending operations.
- Updated runtime labels and documentation to clarify that worker execution improves UI responsiveness, not raw model speed.


- Added model-specific runtime compatibility checks and explicit MLC-vs-Transformers selection handling.
- Added a model-specific memory override for MLC checkpoints and corrected memory estimates for models listed in millions of parameters (M).


- Integrated a second inference engine: MLC WebLLM, dynamically loaded only when an MLC checkpoint is selected.
- Added a real MLC-compiled Qwen2.5 0.5B model entry with its own model-memory estimate and compatibility label.
- Unified MLC and Transformers.js generation behind the same local chat interface, including model-load progress and unload handling.
- Added explicit MLC WebGPU runtime selection and model/runtime compatibility checks; Auto keeps the Transformers WebGPU-to-WASM fallback path.
- Added WebLLM as a lazy dependency so its heavier engine bundle is not loaded until needed.


- Fixed the narrative system prompt to use a valid multiline template literal so the TypeScript source parses correctly.
- Made `npm start` and `npm run preview` listen on the local network, allowing a phone or tablet on the same private Wi-Fi to open Brow AI.
- Adjusted story generation length and retained conversation context according to the detected device memory budget.
- Removed the incorrect assumption that WebGPU's maximum single-buffer size represents total GPU memory.
- Updated documentation for mobile access, adaptive memory estimates, and runtime fallback.
- Updated CI to verify the Node.js/npm versions already installed on the GitHub-hosted runner before building.


- Replaced the single-path inference loader with a runtime adapter registry for Transformers.js WebGPU and WASM backends.
- Added Auto, WebGPU-only, and WASM-only runtime selection; Auto prefers WebGPU and falls back to WASM when GPU loading fails.
- Added active-runtime reporting and explicit fallback status in the model library.
- Fixed literal escaped newline characters in App.tsx and normalized the Unreleased changelog section.


- Fixed the GitHub Actions Node setup step so dependency installation can run in repositories without a committed npm lockfile.


- Added adaptive device profiling using browser memory hints, processor concurrency, and WebGPU adapter limits; calculates a conservative per-device model memory ceiling and blocks candidates estimated to exceed it.
- Added estimated peak memory requirements beside browser-runtime model entries.
- Reworked narrow-screen navigation into a fixed, safe-area-aware bottom bar with larger touch targets and responsive model rows.
- Documented the BrowserAI-inspired multi-runtime direction while clearly distinguishing architectural inspiration from engines not yet integrated.


- Added an in-app local generation test so users can verify a loaded model produces text before starting a story.

- Added a GitHub Actions build check that installs dependencies and runs the production TypeScript/Vite build on pushes and pull requests.

- Improved local inference setup: detect WebGPU and select a WASM fallback when WebGPU is unavailable.
- Changed story generation to send structured chat messages so supported model chat templates can be applied instead of relying on a raw concatenated prompt.
- Added clearer runtime initialization and generation-response errors. Actual checkpoint support still requires device testing.

- Added a Node.js 20+ requirement and an `npm start` command for launching Brow AI locally.
- Added a Windows `start.bat` launcher that checks for Node.js/npm, installs dependencies on first run, and starts the local app.
- Reworked the README with downloadable ZIP, Windows setup, terminal, and production-build instructions.
- Started the first working Brow AI application instead of leaving the repository as specification-only.
- Added a React, TypeScript, and Vite static application shell with Overview, My Stories, Model Library, Engine Studio preview, and Settings navigation.
- Added story creation, local interactive story sessions, IndexedDB persistence, and JSON export.
- Added a Transformers.js WebGPU inference adapter with explicit load/generation errors.
- Added a searchable catalog spanning Qwen, DeepSeek, Llama, Phi, Gemma, SmolLM, and Mistral model families.
- Added explicit browser-candidate, experimental, advanced-local, and server-class tiers so model compatibility is not overstated. Aligned the model-library filter and tier styling with the browser-candidate label.
- Added DeepSeek V4 Flash and V4.1 Flash as server-class catalog entries, not fake local downloads.
- Added a dark responsive story-studio interface and local-first privacy messaging.

## Previous

- Expanded the README into the initial product and architecture specification.
- Defined the story creator, interactive play experience, character/world data, memory and lore, local model library, and custom engine studio.
- Recommended a React, TypeScript, and Vite starting stack while keeping browser model inference behind a replaceable provider interface.
- Added a free-hosting, client-heavy architecture: static deployment, local browser inference, IndexedDB persistence, direct model downloads, and optional external community services.
