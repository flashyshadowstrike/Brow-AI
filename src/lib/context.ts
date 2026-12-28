import type { Story } from "./storage";

export type Part = { label: string; tokens: number };
export type Run = { parts: Part[]; input: number; output: number; seconds: number };
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

export function buildContext(story: Story, limit: number) {
  const recent = story.messages.slice(-limit);
  const scan = recent.slice(-4).map((m) => m.content).join("\n").toLowerCase();
  const lore = (story.lore ?? []).filter((entry) => entry.always || entry.keywords.split(",").map((k) => k.trim().toLowerCase()).some((k) => k && scan.includes(k)));
  const sections: [string, string][] = [
    ["System prompt", "You are the narrative engine for an interactive story. Continue the scene vividly and coherently. Respect established facts and character personalities. Never decide the player's actions, dialogue, or thoughts."],
    ["Story", `STORY: ${story.title}\nSETTING: ${story.setting}\nPREMISE: ${story.premise}`],
    ["Active lore", lore.map((e) => `${e.name}: ${e.content}`).join("\n")],
    ["Memory", (story.memory ?? []).join("\n")],
  ];
  const system = sections.filter(([, value]) => value).map(([label, value]) =>
    (label === "Active lore" ? "LORE:\n" : label === "Memory" ? "FACTS TO REMEMBER:\n" : "") + value
  ).join("\n\n");
  const messages = [{ role: "system" as const, content: system }, ...recent.map((m) => ({ role: m.role, content: m.content }))];
  const parts: Part[] = [...sections.map(([label, value]) => ({ label, tokens: estimateTokens(value) })), { label: "Recent messages", tokens: estimateTokens(recent.map((m) => m.content).join("")) }];
  return { messages, parts };
}
