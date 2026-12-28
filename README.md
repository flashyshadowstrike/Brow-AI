# Brow AI

Brow AI is a local-first, browser-based interactive storytelling studio.

Users create original worlds, stories, characters, and playable scenarios. They can download compatible language models to run locally in their browser, customize prompts, and build multi-step AI engines that pass information between model nodes and pause for user input.

## Product principles

- **Local-first inference:** Story conversations and model inference stay on the user's device whenever possible. An internet connection may still be needed to browse a model catalog and download model files.
- **Creator-owned stories:** Users can create, edit, test, export, and optionally share their own stories.
- **Customizable engines:** Each engine node can have its own model, system prompt, generation settings, input mapping, and output mapping.
- **Persistent world state:** Stories can include editable lore, characters, locations, events, relationships, goals, and session memories.
- **Transparent model handling:** Show model source, license, size, runtime compatibility, and hardware requirements before download.
- **Progressive enhancement:** The app should remain navigable when WebGPU or a supported model runtime is unavailable, and explain which capabilities are missing.

## Main product areas

1. **Discover** — browse community stories and reusable engines.
2. **My Stories** — create and manage private, unlisted, and public stories.
3. **Story Creator** — configure title, cover, premise, setting, opening scene, characters, lore, media, and endings.
4. **Play** — interactive narrative chat with user-controlled actions, branching, regenerate/edit/undo, and session controls.
5. **Memory & Lore** — manage world facts, character profiles, timeline events, relationships, goals, and retrieval notes.
6. **Model Library** — inspect, download, load, unload, and remove supported local models.
7. **Engine Studio** — visually connect model, user-input, memory, condition, and output nodes.
8. **Settings** — storage, privacy, model runtime, performance, accessibility, and export/import.

## Story creation and play

A story is a structured, playable world rather than a single prompt. Its creator should be able to define:

- Story profile: title, cover, summary, genre, tags, and visibility.
- World: setting, rules, timeline, locations, factions, and important lore.
- Cast: characters with descriptions, personalities, goals, relationships, and dialogue guidance.
- Opening: prologue, starting situation, and optional starting choices.
- Media: images and other story assets, with references that can be used in scenes.
- Context books: keyword-triggered lore entries and other reference material.
- Endings: optional conditions and authored outcomes.
- Engine: the workflow and prompts used to generate the story's responses.

Players should be able to enter free-form actions, influence events, interact with characters, and shape the narrative. The story should not force a fixed plot path unless its creator intentionally designs one.

## Engine concept

An engine is a user-editable directed workflow. A common story loop is:

`User input → AI Director → Character/World Simulation → Narrator → User`

The output of one node becomes mapped input for the next. A User Input node pauses execution and resumes when the player responds. Engines should support validation, run history, cancellation, retry, and clear errors.

Each AI node should support a selected local model, custom system prompt, optional prompt templates, generation settings, input/output mapping, and node-specific context. Users should be able to create, duplicate, export, import, and share engines.

## Local model experience

The model library should explain model size, source, license, supported runtime, hardware requirements, and whether a model is already downloaded. Before loading a model, check browser/runtime compatibility and available device capabilities where possible.

Do not assume every model can run in every browser. Keep inference behind a provider interface so browser runtimes can be evaluated or replaced without rewriting story and engine features. The app should clearly distinguish local inference from any optional online catalog or download request.

## Free hosting and client-side architecture

Brow AI should be deployable as a static website on a free static-hosting tier. The hosting provider should only deliver the built application assets; it should not run model inference, execute story engines, or store ordinary user sessions.

- **Static deployment:** Build the React application into static HTML, CSS, JavaScript, and assets suitable for GitHub Pages, Cloudflare Pages, or another free static host.
- **Browser inference:** Run supported models on the user's device through WebGPU/WebAssembly-compatible runtimes. Model downloads should come directly from their declared model hosting source where possible, not be proxied through Brow AI's hosting.
- **Local persistence:** Store stories, engine definitions, settings, and session data in IndexedDB. Use browser Cache Storage or an appropriate model-runtime cache for downloaded model assets. Provide export/import because browser data can be cleared.
- **No required backend:** Core story creation, playback, prompt processing, and engine orchestration must work without an application server, database, account system, or paid API.
- **Optional network features:** A remote community catalog, account sync, comments, or user publishing would require some external service. Keep these optional and separate from the core experience; do not imply that static hosting alone provides shared writable storage.
- **Performance:** Lazy-load editor/runtime modules, avoid downloading models until the user requests them, show model sizes before download, and unload models when practical.
- **Privacy:** Make it clear that story content and inference remain local unless the user deliberately exports or shares data or uses an optional external service.

Free hosting providers have quotas and terms that can change. The project should avoid depending on any one provider-specific backend feature.

## Technical direction

Recommended stack: **React + TypeScript + Vite** for the client application. Keep model inference behind a provider interface and evaluate WebLLM and Transformers.js for actual model support, browser compatibility, download size, and memory constraints. Use IndexedDB for structured local data and a static deployment output for hosting.

## Development status

The repository currently contains the initial product specification. The first implementation milestone should establish the static app shell, local persistence, story data model, and a working story-creation/play loop before adding the visual engine editor and multi-model orchestration.
