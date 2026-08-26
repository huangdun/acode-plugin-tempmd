import type { PreviewRecord, PreviewRecords } from "./types";

const STORAGE_KEY = "preview-records-v1";

export class PreviewStore {
  constructor(private readonly context: Acode.PluginContext) {}

  async all(): Promise<PreviewRecords> {
    const raw = await this.context.getSecret(STORAGE_KEY, "{}");
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as PreviewRecords)
        : {};
    } catch {
      return {};
    }
  }

  async get(key: string): Promise<PreviewRecord | undefined> {
    return (await this.all())[key];
  }

  async set(key: string, record: PreviewRecord): Promise<void> {
    await this.context.setSecret(STORAGE_KEY, JSON.stringify({ ...(await this.all()), [key]: record }));
  }

  async remove(key: string): Promise<void> {
    const records = await this.all();
    delete records[key];
    await this.context.setSecret(STORAGE_KEY, JSON.stringify(records));
  }
}
