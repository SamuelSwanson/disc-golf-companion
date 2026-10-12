import { db } from "../db";
import { DEFAULT_SETTINGS, type SettingsRecord } from "../types";

export async function getSettings(): Promise<SettingsRecord> {
  return (await db.settings.get("settings")) ?? DEFAULT_SETTINGS;
}

export async function updateSettings(patch: Partial<Omit<SettingsRecord, "id">>): Promise<SettingsRecord> {
  const next = { ...(await getSettings()), ...patch, id: "settings" as const };
  await db.settings.put(next);
  return next;
}
