import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Boxes, Cpu, Download, Feather, FolderOpen, Gauge, Library, Plus, Search, Settings, Sparkles, Trash2, WandSparkles, X } from "lucide-react";
import { models, type ModelEntry } from "./data/models";
import { createId, deleteStory, getStories, saveStory, type Story } from "./lib/storage";
import { generateLocalText, getActiveModelId, getActiveRuntime, loadLocalModel, loadGGUFModelFromUrl, unloadLocalModel, type RuntimePreference } from "./lib/inference";
import { canLoadModel, estimateModelMemory, getDeviceProfile, type DeviceProfile } from "./lib/device";
import StoryPanel from "./StoryPanel";
import { buildContext, estimateTokens, type Run } from "./lib/context";

type Page = "overview" | "stories" | "models" | "engine" | "settings";
const starter: Story[] = [];

export default function App() {
  const [page, setPage] = useState<Page>("overview");
  const [stories, setStories] = useState<Story[]>(starter);
  const [selectedStory, setSelectedStory] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [premise, setPremise] = useState("");
  const [setting, setSetting] = useState("");
  const [opening, setOpening] = useState("");
  const [modelSearch, setModelSearch] = useState("");
  const [ggufUrl, setGgufUrl] = useState("");
  const [ggufModelName, setGgufModelName] = useState("");
  const [tierFilter, setTierFilter] = useState("All");
  const [loadedModel, setLoadedModel] = useState<string | null>(getActiveModelId());
  const [modelStatus, setModelStatus] = useState("");
  const [progress, setProgress] = useState(0);
  const [playerInput, setPlayerInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [testingModel, setTestingModel] = useState(false);
  const [testResult, setTestResult] = useState("");
  const [toast, setToast] = useState("");
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile | null>(null);
  const [runtimePreference, setRuntimePreference] = useState<RuntimePreference>("auto");
  const [activeRuntimeLabel, setActiveRuntimeLabel] = useState(getActiveRuntime()?.label ?? "No runtime loaded");
  const [lastRun, setLastRun] = useState<{ id: string; run: Run } | null>(null);

  const [loading, setLoading] = useState(false);
  const deletedIds = useRef(new Set<string>());

  useEffect(() => { getStories().then(setStories).catch(() => setToast("Local storage could not be opened in this browser.")); }, []);

  useEffect(() => { let active = true; getDeviceProfile().then((profile) => { if (active) setDeviceProfile(profile); }).catch(() => { if (active) setToast("Could not inspect device capabilities; using conservative defaults."); }); return () => { active = false; }; }, []);

  const activeStory = stories.find((story) => story.id === selectedStory) ?? null;
  const visibleModels = useMemo(() => models.filter((model) => {
    const q = modelSearch.toLowerCase();
    const matchesSearch = !q || [model.name, model.family, model.specialty, model.params].join(" ").toLowerCase().includes(q);
    return matchesSearch && (tierFilter === "All" || model.tier === tierFilter);
  }), [modelSearch, tierFilter]);

  async function createStory() {
    if (!title.trim()) return;
    const now = Date.now();
    const story: Story = {
      id: createId(), title: title.trim(), premise: premise.trim(), setting: setting.trim(),
      opening: opening.trim() || "The story begins. What do you do?",
      createdAt: now, updatedAt: now,
      messages: [{ role: "assistant", content: opening.trim() || "The story begins. What do you do?", at: now }],
    };
    await saveStory(story);
    setStories((current) => [story, ...current]);
    setSelectedStory(story.id);
    setShowCreate(false);
    setPage("stories");
    setTitle(""); setPremise(""); setSetting(""); setOpening("");
  }

  async function removeStory(id: string) {
    if (!window.confirm("Delete this story? This cannot be undone.")) return;
    deletedIds.current.add(id);
    await deleteStory(id);
    setStories((current) => current.filter((story) => story.id !== id));
    if (selectedStory === id) setSelectedStory(null);
  }

  async function loadModel(model: ModelEntry) {
    if (model.runtime === "gguf" && model.ggufUrl) {
      if (deviceProfile && !canLoadModel(model.params, deviceProfile, model.memoryGb)) { setModelStatus("Blocked by memory protection. Try a smaller model."); return; }
      await loadCustomGGUF(model.ggufUrl, model.id, model.name);
      return;
    }
    if (model.runtime === "gguf") { setGgufModelName(model.name); setModelStatus("Paste a direct .gguf file URL in the loader below."); return; }
    if (model.runtime !== "transformers" && model.runtime !== "webllm") {
      setModelStatus(model.tier === "Server-class"
        ? "This model is not suitable for local browser inference. No data has been sent anywhere."
        : "This model is catalogued for a future runtime and cannot be loaded yet.");
      return;
    }
    if (!deviceProfile) { setModelStatus("Still checking device memory and GPU limits. Please try again in a moment."); return; }
    const requestedRuntime: RuntimePreference = model.runtime === "webllm" ? "mlc" : runtimePreference;
    if (model.runtime === "webllm" && runtimePreference !== "auto" && runtimePreference !== "mlc") {
      setModelStatus("This checkpoint is compiled for MLC WebLLM. Select MLC WebGPU or Auto to load it."); return;
    }
    if (model.runtime === "transformers" && runtimePreference === "mlc") {
      setModelStatus("This checkpoint uses the Transformers/ONNX format, not MLC. Select Auto, Transformers WebGPU, or Transformers WASM."); return;
    }
    const estimatedMemory = model.memoryGb ?? estimateModelMemory(model.params);
    if (!canLoadModel(model.params, deviceProfile, model.memoryGb)) {
      setModelStatus(`Blocked by automatic memory protection. Estimated peak use: ${estimatedMemory} GB; this device budget: ${deviceProfile.memoryBudgetGb} GB. Try a smaller model or close other tabs.`);
      return;
    }
    if (loading || busy || testingModel) { setModelStatus("Wait for the current operation to finish."); return; }
    setLoading(true);
    setModelStatus("Preparing browser runtime…");
    setProgress(0);
    try {
      const runtime = await loadLocalModel(model.id, (event) => {
        if (typeof event.progress === "number") setProgress(Math.round(event.progress));
        if (event.status) setModelStatus(event.status === "progress" ? "Downloading model files…" : event.status);
      }, requestedRuntime);
      setLoadedModel(model.id);
      setActiveRuntimeLabel(runtime.label + (runtime.fallbackUsed ? " (automatic fallback)" : ""));
      setModelStatus("Model loaded in this browser tab using " + runtime.label + (runtime.fallbackUsed ? ". WebGPU failed, so Brow AI switched to WASM." : "."));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown model loading error.";
      setModelStatus("Could not load this model: " + message);
      if (!getActiveModelId()) { setLoadedModel(null); setActiveRuntimeLabel("No runtime loaded"); }
    } finally {
      setLoading(false);
    }
  }


  async function loadCustomGGUF(url = ggufUrl, id = ggufModelName || "Custom GGUF", name = id) {
    if (!url.trim()) return;
    if (loading || busy || testingModel) { setModelStatus("Wait for the current operation to finish."); return; }
    setLoading(true);
    setModelStatus("Preparing local GGUF runtime…");
    setProgress(0);
    try {
      const runtime = await loadGGUFModelFromUrl(url.trim(), id, (event) => {
        if (typeof event.progress === "number") setProgress(event.progress);
        if (event.status) setModelStatus(event.status);
      });
      setLoadedModel(id);
      setActiveRuntimeLabel(runtime.label);
      setModelStatus(name + " loaded. Prompts and generation run locally in your browser.");
    } catch (error) {
      setModelStatus("Could not load GGUF: " + (error instanceof Error ? error.message : "Unknown error."));
      if (!getActiveModelId()) { setLoadedModel(null); setActiveRuntimeLabel("No runtime loaded"); }
    } finally {
      setLoading(false);
    }
  }

  async function testLoadedModel() {
    if (!loadedModel || testingModel) return;
    setTestingModel(true);
    setTestResult("");
    try {
      const answer = await generateLocalText([
        { role: "system", content: "You are testing a local language model. Reply briefly and clearly." },
        { role: "user", content: "Write one short sentence confirming that local text generation works." },
      ], { max_new_tokens: 64, temperature: 0.4 });
      setTestResult(answer || "The model returned an empty response.");
    } catch (error) {
      setTestResult("Test failed: " + (error instanceof Error ? error.message : "Unknown generation error."));
    } finally {
      setTestingModel(false);
    }
  }

  function updateStory(story: Story) {
    setStories((current) => current.map((item) => item.id === story.id ? story : item));
    void saveStory(story).catch(() => setToast("Could not save the story."));
  }

  async function generate(base: Story) {
    setBusy(true);
    try {
      const budget = deviceProfile?.memoryBudgetGb ?? 2;
      const { messages, parts } = buildContext(base, budget < 0.9 ? 6 : budget < 1.6 ? 9 : 14);
      const start = performance.now();
      const response = await generateLocalText(messages, { max_new_tokens: budget < 0.9 ? 96 : budget < 1.6 ? 160 : 280, temperature: 0.85 });
      if (deletedIds.current.has(base.id)) return false;
      const seconds = Math.max(0.001, (performance.now() - start) / 1000);
      setLastRun({ id: base.id, run: { parts, input: parts.reduce((sum, p) => sum + p.tokens, 0), output: estimateTokens(response), seconds } });
      updateStory({ ...base, updatedAt: Date.now(), messages: [...base.messages, { role: "assistant", content: response || "The scene pauses. What happens next?", at: Date.now() }] });
      return true;
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Generation failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage() {
    if (!activeStory || !playerInput.trim() || busy) return;
    if (!loadedModel || loading) { setToast("Open Model Library and load a browser-ready model first."); return; }
    const text = playerInput.trim();
    const updated: Story = { ...activeStory, updatedAt: Date.now(), messages: [...activeStory.messages, { role: "user", content: text, at: Date.now() }] };
    updateStory(updated);
    setPlayerInput("");
    if (!(await generate(updated)) && !deletedIds.current.has(updated.id)) { updateStory(activeStory); setPlayerInput(text); }
  }

  async function regenerate() {
    if (!activeStory || busy || loading || !loadedModel) return;
    const messages = activeStory.messages;
    if (messages.length < 2 || messages[messages.length - 1].role !== "assistant") return;
    await generate({ ...activeStory, messages: messages.slice(0, -1) });
  }

  function undoTurn() {
    if (!activeStory || busy) return;
    const last = activeStory.messages.map((m) => m.role).lastIndexOf("user");
    if (last < 0) return;
    setPlayerInput(activeStory.messages[last].content);
    updateStory({ ...activeStory, messages: activeStory.messages.slice(0, last) });
  }

  async function importStories(file: File) {
    try {
      const data: unknown = JSON.parse(await file.text());
      const valid = Array.isArray(data) && data.every((s) => s && typeof s.id === "string" && typeof s.title === "string" && typeof s.updatedAt === "number" && Array.isArray(s.messages) && s.messages.every((m: { role?: unknown; content?: unknown }) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string"));
      if (!valid) throw new Error("invalid");
      const existing = new Set(stories.map((s) => s.id));
      const added = (data as Story[]).filter((s) => !existing.has(s.id));
      for (const story of added) await saveStory(story);
      setStories(await getStories());
      setToast(`Imported ${added.length} new stories.`);
    } catch { setToast("That file is not a valid Brow AI backup."); }
  }

  function exportStories() {
    const blob = new Blob([JSON.stringify(stories, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "brow-ai-stories.json"; link.click();
    URL.revokeObjectURL(url);
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Feather size={19} /></div><div><b>BROW AI</b><span>STORY STUDIO</span></div></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav>
        <button className={page === "overview" ? "nav-item active" : "nav-item"} onClick={() => { setPage("overview"); setSelectedStory(null); }}><Boxes size={17}/> Overview</button>
        <button className={page === "stories" ? "nav-item active" : "nav-item"} onClick={() => { setPage("stories"); setSelectedStory(null); }}><BookOpen size={17}/> My stories <span className="nav-count">{stories.length}</span></button>
        <button className={page === "models" ? "nav-item active" : "nav-item"} onClick={() => setPage("models")}><Cpu size={17}/> Model library</button>
        <button className={page === "engine" ? "nav-item active" : "nav-item"} onClick={() => setPage("engine")}><WandSparkles size={17}/> Engine studio <span className="soon">SOON</span></button>
        <button className={page === "settings" ? "nav-item active" : "nav-item"} onClick={() => setPage("settings")}><Settings size={17}/> Settings</button>
      </nav>
      <div className="sidebar-bottom">
        <div className="local-card"><div className="local-indicator"/><div><b>Local-first mode</b><span>Your stories stay on this device</span></div></div>
        <div className="version">BROW AI <span>0.1.0 PREVIEW</span></div>
      </div>
    </aside>

    <main className="main">
      <header className="topbar"><div className="breadcrumbs">Workspace <span>/</span> <b>{page === "overview" ? "Overview" : page === "stories" ? "My stories" : page === "models" ? "Model library" : page === "engine" ? "Engine studio" : "Settings"}</b></div><div className="topbar-right"><span className="privacy"><span/> PRIVATE SESSION</span><button className="icon-button" title="Settings" onClick={() => setPage("settings")}><Settings size={17}/></button></div></header>

      {page === "overview" && <section className="page-content">
        <div className="welcome-row"><div><div className="eyebrow"><Sparkles size={14}/> YOUR CREATIVE SPACE</div><h1>Stories start <em>here.</em></h1><p className="subheading">Build worlds, shape characters, and play through stories powered by models running on your own device.</p></div><button className="primary-button" onClick={() => setShowCreate(true)}><Plus size={17}/> Create a story</button></div>
        <div className="hero-panel"><div className="hero-copy"><div className="hero-kicker">THE STORY ENGINE</div><h2>Your world.<br/><span>Your rules.</span></h2><p>Create a living world with characters, lore, and memories. Then step inside and see where your choices take it.</p><button className="text-button" onClick={() => setShowCreate(true)}>Start building <span>↗</span></button></div><div className="hero-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="art-core"><Feather size={42}/></div><div className="art-label label-a">WORLD BUILDING</div><div className="art-label label-b">LOCAL AI</div><div className="art-label label-c">YOUR STORY</div></div></div>
        <div className="section-heading"><div><h3>Pick up where you left off</h3><p>Your recently updated stories</p></div><button className="subtle-button" onClick={() => setPage("stories")}>View all <span>→</span></button></div>
        {stories.length ? <div className="story-grid">{stories.slice(0,3).map((story) => <StoryCard key={story.id} story={story} onOpen={() => { setSelectedStory(story.id); setPage("stories"); }} onDelete={() => removeStory(story.id)}/>)}</div> : <div className="empty-state"><div className="empty-icon"><BookOpen size={22}/></div><b>Your first story is waiting.</b><span>Create a world and give it a beginning.</span><button className="outline-button" onClick={() => setShowCreate(true)}><Plus size={15}/> Create your first story</button></div>}
        <div className="section-heading model-heading"><div><h3>Local model workspace</h3><p>Choose a model based on quality and your device's available memory.</p></div><button className="subtle-button" onClick={() => setPage("models")}>Browse models <span>→</span></button></div>
        <div className="model-highlight"><div className="model-highlight-icon"><Cpu size={22}/></div><div className="model-highlight-copy"><b>{loadedModel ? models.find((model) => model.id === loadedModel)?.name ?? "Local model loaded" : "No model loaded yet"}</b><span>{loadedModel ? "Ready for local story generation" : "Load a model to start generating story scenes"}</span></div><button className="outline-button" onClick={() => setPage("models")}>{loadedModel ? "Manage model" : "Open model library"}</button></div>
      </section>}

      {page === "stories" && <section className="page-content">
        {activeStory ? <div className="play-layout"><div className="play-header"><button className="back-link" onClick={() => setSelectedStory(null)}>← All stories</button><div className="play-meta"><span>INTERACTIVE STORY</span><b>{activeStory.title}</b></div><button className="outline-button small" onClick={() => removeStory(activeStory.id)}><Trash2 size={14}/> Delete</button></div><div className="scene-panel"><div className="scene-topline"><span>SCENE IN PROGRESS</span><span className="local-badge"><span/> LOCAL SESSION</span></div><div className="scene-content">{activeStory.messages.map((message, index) => <div key={index} className={message.role === "user" ? "message player-message" : "message narrator-message"}><span>{message.role === "user" ? "YOU" : "NARRATOR"}</span><p>{message.content}</p></div>)}{busy && <div className="typing"><span/><span/><span/> The story is unfolding…</div>}</div><div className="composer"><textarea value={playerInput} onChange={(event) => setPlayerInput(event.target.value)} placeholder="What do you do next?" onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }}/><div className="composer-footer"><span>{loadedModel ? "Generating locally · " + (models.find((model) => model.id === loadedModel)?.name ?? "Model ready") : "Load a model in Model Library to generate"}</span><button className="primary-button" disabled={busy || !playerInput.trim()} onClick={() => void sendMessage()}>{busy ? "Generating…" : "Continue story ↗"}</button></div></div><div className="scene-actions"><button className="outline-button small" disabled={busy || !loadedModel} onClick={() => void regenerate()}>Regenerate</button><button className="outline-button small" disabled={busy} onClick={undoTurn}>Undo turn</button></div></div><StoryPanel key={activeStory.id} story={activeStory} run={lastRun?.id === activeStory.id ? lastRun.run : null} runtime={activeRuntimeLabel} disabled={busy} onChange={updateStory}/></div> : <><div className="page-title-row"><div><div className="eyebrow">YOUR LIBRARY</div><h1>My stories</h1><p className="subheading">Worlds you've created, ready to explore.</p></div><button className="primary-button" onClick={() => setShowCreate(true)}><Plus size={17}/> New story</button></div>{stories.length ? <div className="story-grid">{stories.map((story) => <StoryCard key={story.id} story={story} onOpen={() => setSelectedStory(story.id)} onDelete={() => removeStory(story.id)}/>)}</div> : <div className="empty-state"><div className="empty-icon"><BookOpen size={22}/></div><b>No stories yet</b><span>Every great world begins with an idea.</span><button className="outline-button" onClick={() => setShowCreate(true)}><Plus size={15}/> Create a story</button></div>}</>}
      </section>}

      {page === "models" && <section className="page-content">
        <div className="page-title-row"><div><div className="eyebrow"><Cpu size={14}/> MODEL CATALOG</div><h1>Model library</h1><p className="subheading">Browse local model families. Inference runs on this device; cloud-only models are excluded.</p></div><div className="runtime-pill"><span/> BROWSER RUNTIME</div></div>
        <div className="model-notice"><Gauge size={19}/><div><b>Runtime: {activeRuntimeLabel} · Adaptive device memory · {deviceProfile ? `${deviceProfile.deviceClass} · ${deviceProfile.tier}` : "checking device…"}</b><span>{deviceProfile ? `Automatic model memory ceiling: ${deviceProfile.memoryBudgetGb} GB · ${deviceProfile.webGpu ? "WebGPU detected" : "WebGPU unavailable; WASM fallback"} · ${deviceProfile.memoryGb ? `${deviceProfile.memoryGb} GB reported RAM` : "RAM hint unavailable"}. ${deviceProfile.explanation}` : "Inspecting browser memory hints and GPU limits. The app will use conservative limits until this finishes."}</span></div></div>
        <div className="gguf-loader"><div><b>Load a GGUF model locally{ggufModelName ? " · " + ggufModelName : ""}</b><span>Paste a direct HTTPS .gguf file URL. The browser downloads it directly from the model host; Brow AI does not proxy it or run inference on a server.</span></div><input value={ggufUrl} onChange={(event) => setGgufUrl(event.target.value)} placeholder="https://huggingface.co/.../resolve/main/model.gguf" aria-label="Direct GGUF file URL"/><button className="outline-button" disabled={!ggufUrl.trim()} onClick={() => void loadCustomGGUF()}><Download size={14}/> Load on this device</button></div><div className="model-toolbar"><select aria-label="Inference runtime" value={runtimePreference} onChange={(event) => setRuntimePreference(event.target.value as RuntimePreference)}><option value="auto">Runtime: Auto</option><option value="mlc">Runtime: MLC WebGPU</option><option value="webgpu">Runtime: Transformers WebGPU</option><option value="wasm">Runtime: Transformers WASM</option></select><div className="search-box"><Search size={16}/><input value={modelSearch} onChange={(event) => setModelSearch(event.target.value)} placeholder="Search models, families, specialties…"/></div><select value={tierFilter} onChange={(event) => setTierFilter(event.target.value)}><option>All</option><option>Browser candidate</option><option>Experimental</option><option>Advanced local</option></select><span className="result-count">{visibleModels.length} MODELS</span></div>
        <div className="model-list">{visibleModels.map((model) => <div className="model-row" key={model.id}><div className="model-symbol"><Cpu size={19}/></div><div className="model-info"><div className="model-name-line"><b>{model.name}</b>{model.recommended && <span className="recommended">FEATURED</span>}{model.uncensored && <span className="recommended" style={{color:"#ff6b6b",borderColor:"#ff6b6b",background:"transparent",border:"1px solid #ff6b6b"}}>UNCENSORED</span>}<span className={"tier tier-" + model.tier.toLowerCase().replaceAll(" ", "-")}>{model.tier}</span></div><div className="model-subline">{model.family} <span>·</span> {model.params} params <span>·</span> {model.specialty}{(model.runtime === "transformers" || model.runtime === "webllm") && <><span>·</span> ~{model.memoryGb ?? estimateModelMemory(model.params)} GB peak estimate</>}</div><p>{model.description}</p><a href={model.source} target="_blank" rel="noreferrer">Model source ↗</a></div><div className="model-action">{loadedModel === model.id ? <span className="loaded-label">● LOADED</span> : (model.runtime === "transformers" || model.runtime === "webllm") ? <button className="outline-button small" onClick={() => void loadModel(model)}><Download size={14}/> Load locally</button> : model.runtime === "gguf" ? <button className="outline-button small" onClick={() => void loadModel(model)}>{model.ggufUrl ? "Load locally" : "Use GGUF URL"}</button> : <span className="unavailable-label">FORMAT NOT READY</span>}</div></div>)}</div>
        {modelStatus && <div className="status-panel"><div><b>Runtime status</b><button className="close-status" onClick={() => setModelStatus("")}><X size={15}/></button></div><p>{modelStatus}</p>{progress > 0 && progress < 100 && <div className="progress-track"><span style={{width: progress + "%"}}/></div>}{loadedModel && <div className="test-actions"><button className="outline-button small" disabled={testingModel} onClick={() => void testLoadedModel()}>{testingModel ? "Testing…" : "Test text generation"}</button><button className="subtle-button" onClick={() => { unloadLocalModel(); setLoadedModel(null); setActiveRuntimeLabel("No runtime loaded"); setTestResult(""); setModelStatus("Model unloaded from this tab."); }}>Unload current model</button></div>}{testResult && <p className="test-result">{testResult}</p>}</div>}
        <p className="fine-print">Catalog entries are not a guarantee that every checkpoint will load. The browser adapter attempts a WebGPU load and reports errors. Model downloads are fetched from their source; large downloads may consume substantial storage and memory. Always review each model's license and terms.</p>
      </section>}

      {page === "engine" && <section className="page-content"><div className="page-title-row"><div><div className="eyebrow">MULTI-MODEL ORCHESTRATION</div><h1>Engine studio</h1><p className="subheading">Build a chain of models, prompts, memory, and player input.</p></div><span className="tier tier-experimental">IN DEVELOPMENT</span></div><div className="engine-preview"><div className="engine-node"><span>01 · INPUT</span><b>Player action</b><small>Free-form text</small></div><div className="connector">→</div><div className="engine-node highlighted"><span>02 · AI NODE</span><b>Story director</b><small>Choose model + prompt</small></div><div className="connector">→</div><div className="engine-node"><span>03 · AI NODE</span><b>World narrator</b><small>Choose another model</small></div><div className="connector">→</div><div className="engine-node"><span>04 · OUTPUT</span><b>Next scene</b><small>Return to player</small></div></div><div className="empty-state compact"><div className="empty-icon"><WandSparkles size={22}/></div><b>Visual engine editor is the next milestone.</b><span>This preview shows the intended node sequence. Editing, mapping, and multi-node execution are not wired yet.</span></div></section>}

      {page === "settings" && <section className="page-content"><div className="page-title-row"><div><div className="eyebrow">PREFERENCES & DATA</div><h1>Settings</h1><p className="subheading">Your data belongs to you. Manage local storage and backups.</p></div></div><div className="settings-card"><div className="settings-icon"><FolderOpen size={19}/></div><div><b>Story backups</b><span>Export your stories as a JSON file. Keep a backup somewhere safe.</span></div><div style={{display:"flex",gap:8}}><button className="outline-button" onClick={exportStories}>Export stories ↗</button><label className="outline-button">Import<input type="file" accept=".json,application/json" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void importStories(file); event.target.value = ""; }}/></label></div></div><div className="settings-card"><div className="settings-icon"><Library size={19}/></div><div><b>Local data</b><span>Stories and settings are stored in this browser's IndexedDB. Clearing browser data can erase them.</span></div></div><div className="settings-card"><div className="settings-icon"><Gauge size={19}/></div><div><b>Adaptive device performance</b><span>{deviceProfile ? `${deviceProfile.deviceClass} · ${deviceProfile.tier} · estimated model budget ${deviceProfile.memoryBudgetGb} GB · ${deviceProfile.webGpu ? "WebGPU available" : "WASM fallback"}. ${deviceProfile.explanation}` : "Checking device memory and GPU support…"}</span></div></div><div className="settings-card"><div className="settings-icon"><Cpu size={19}/></div><div><b>Inference privacy</b><span>Local model generation stays in your browser. No hosted model is called automatically.</span></div></div></section>}
    </main>

    {showCreate && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCreate(false); }}><div className="modal"><div className="modal-head"><div><div className="eyebrow">NEW WORLD</div><h2>Create a story</h2></div><button className="icon-button" onClick={() => setShowCreate(false)}><X size={18}/></button></div><label>Story title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="The name of your world"/></label><label>Premise<textarea value={premise} onChange={(event) => setPremise(event.target.value)} placeholder="What is this story about?"/></label><label>Setting<input value={setting} onChange={(event) => setSetting(event.target.value)} placeholder="Where and when does it take place?"/></label><label>Opening scene<textarea value={opening} onChange={(event) => setOpening(event.target.value)} placeholder="Set the scene and give the player a reason to act…"/></label><div className="modal-footer"><button className="subtle-button" onClick={() => setShowCreate(false)}>Cancel</button><button className="primary-button" disabled={!title.trim()} onClick={() => void createStory()}>Create world <span>↗</span></button></div></div></div>}
    {toast && <div className="toast"><span>{toast}</span><button onClick={() => setToast("")}><X size={14}/></button></div>}
  </div>;
}

function StoryCard({ story, onOpen, onDelete }: { story: Story; onOpen: () => void; onDelete: () => void }) {
  return <article className="story-card"><button className="story-open" onClick={onOpen}><div className="story-cover"><div className="cover-glow"/><Feather size={26}/><span>STORY WORLD</span></div><div className="story-card-body"><b>{story.title}</b><p>{story.premise || "A new world, waiting to be explored."}</p><span className="story-updated">UPDATED {new Date(story.updatedAt).toLocaleDateString()}</span></div></button><button className="delete-story" title="Delete story" onClick={onDelete}><Trash2 size={15}/></button></article>;
}
