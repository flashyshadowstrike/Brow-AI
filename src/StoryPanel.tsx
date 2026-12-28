import { useState } from "react";
import type { Story } from "./lib/storage";
import type { Run } from "./lib/context";

export default function StoryPanel({ story, run, runtime, disabled, onChange }: { story: Story; run: Run | null; runtime: string; disabled: boolean; onChange: (story: Story) => void }) {
  const [name, setName] = useState("");
  const [keywords, setKeywords] = useState("");
  const [content, setContent] = useState("");
  const [fact, setFact] = useState("");
  const lore = story.lore ?? [];
  const memory = story.memory ?? [];
  return <>
    <details className="story-panel"><summary>Lorebook ({lore.length})</summary>
      <ul>{lore.map((entry, i) => <li key={i}><b>{entry.name}</b> [{entry.always ? "always" : entry.keywords}] {entry.content} <button disabled={disabled} onClick={() => onChange({ ...story, lore: lore.filter((_, j) => j !== i) })}>Delete</button></li>)}</ul>
      <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <input placeholder="Keywords, comma separated (blank = always active)" value={keywords} onChange={(e) => setKeywords(e.target.value)} />
      <textarea placeholder="Lore" value={content} onChange={(e) => setContent(e.target.value)} />
      <button className="outline-button small" disabled={disabled || !name.trim() || !content.trim()} onClick={() => { onChange({ ...story, lore: [...lore, { name: name.trim(), keywords, content: content.trim(), always: !keywords.trim() }] }); setName(""); setKeywords(""); setContent(""); }}>Add lore</button>
    </details>
    <details className="story-panel"><summary>Memory ({memory.length})</summary>
      <ul>{memory.map((item, i) => <li key={i}>{item} <button disabled={disabled} onClick={() => onChange({ ...story, memory: memory.filter((_, j) => j !== i) })}>Delete</button></li>)}</ul>
      <input placeholder="A fact to always remember" value={fact} onChange={(e) => setFact(e.target.value)} />
      <button className="outline-button small" disabled={disabled || !fact.trim()} onClick={() => { onChange({ ...story, memory: [...memory, fact.trim()] }); setFact(""); }}>Add memory</button>
    </details>
    <details className="story-panel"><summary>Generation inspector</summary>
      {run ? <ul>{run.parts.map((p) => <li key={p.label}>{p.label}: ~{p.tokens} tokens</li>)}<li>Input: ~{run.input} · Output: ~{run.output} · Total: ~{run.input + run.output}</li><li>{run.seconds.toFixed(1)} s · ~{(run.output / run.seconds).toFixed(1)} tokens/s · {runtime}</li></ul> : <p>Generate a reply to see stats.</p>}
      <p>Token counts are estimates (4 characters each). Reasoning details are not exposed by this app's runtimes yet.</p>
    </details>
  </>;
}
