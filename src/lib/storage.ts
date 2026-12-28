import { openDB } from "idb";

const DB_NAME = "brow-ai";
const DB_VERSION = 1;

export type Story = {
  id: string;
  title: string;
  premise: string;
  setting: string;
  opening: string;
  createdAt: number;
  updatedAt: number;
  lore?: { name: string; keywords: string; content: string; always: boolean }[];
  memory?: string[];
  messages: { role: "user" | "assistant"; content: string; at: number }[];
};

async function database() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("stories")) {
        db.createObjectStore("stories", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("settings")) {
        db.createObjectStore("settings");
      }
    },
  });
}

export async function getStories(): Promise<Story[]> {
  const db = await database();
  return (await db.getAll("stories")).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveStory(story: Story): Promise<void> {
  const db = await database();
  await db.put("stories", story);
}

export async function deleteStory(id: string): Promise<void> {
  const db = await database();
  await db.delete("stories", id);
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const db = await database();
  return (await db.get("settings", key)) ?? fallback;
}

export async function saveSetting(key: string, value: unknown): Promise<void> {
  const db = await database();
  await db.put("settings", value, key);
}

export function createId(): string {
  return crypto.randomUUID();
}