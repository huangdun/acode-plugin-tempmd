import plugin from "../plugin.json";
import { scanProject } from "./project";
import { PreviewStore } from "./storage";
import { publishProject, revokePreview, TempmdApiError } from "./tempmd";
import type { PreviewRecord, ProjectRoot } from "./types";

const OPEN_COMMAND = `${plugin.id}:open`;
const PUBLISH_COMMAND = `${plugin.id}:publish`;

class TempmdPlugin {
  private page: Acode.WCPage | null = null;
  private root: HTMLElement | null = null;
  private store: PreviewStore | null = null;
  private busy = false;
  private selectedKey = "";

  async init($page: Acode.WCPage, context: Acode.PluginContext | null): Promise<void> {
    this.page = $page;
    $page.settitle(plugin.name);
    $page.initializeIfNotAlreadyInitialized();

    if (!context) {
      this.root = document.createElement("div");
      this.root.className = "tempmd-page";
      this.root.textContent = "This plugin requires a newer Acode release with secure plugin storage.";
      $page.appendBody(this.root);
      return;
    }

    this.store = new PreviewStore(context);
    this.root = document.createElement("div");
    this.root.className = "tempmd-page";
    $page.appendBody(this.root);
    this.injectStyles();
    this.registerCommands();
    await this.render();
  }

  destroy(): void {
    acode.removeCommand(OPEN_COMMAND);
    acode.removeCommand(PUBLISH_COMMAND);
    document.getElementById(`${plugin.id}-styles`)?.remove();
    this.root?.remove();
    this.root = null;
    this.page = null;
    this.store = null;
  }

  private roots(): ProjectRoot[] {
    return (window.addedFolder ?? []).map((folder) => ({
      key: folder.url,
      title: folder.title || lastSegment(folder.url) || "Project",
      url: folder.url,
    }));
  }

  private selectedRoot(): ProjectRoot | undefined {
    const roots = this.roots();
    return roots.find((root) => root.key === this.selectedKey) ?? roots[0];
  }

  private async render(message = ""): Promise<void> {
    if (!this.root || !this.store) return;
    const roots = this.roots();
    if (!roots.some((root) => root.key === this.selectedKey)) this.selectedKey = roots[0]?.key ?? "";
    const selected = this.selectedRoot();
    const record = selected ? await this.store.get(selected.key) : undefined;

    this.root.innerHTML = "";
    const heading = element("h1", "temp.md Preview");
    const intro = element(
      "p",
      "Turn an Acode static project into an unlisted public preview link that expires when inactive.",
    );
    const disclosure = element(
      "div",
      "Only publish files you are comfortable uploading. Anyone with the link can access the preview.",
      "tempmd-notice",
    );
    this.root.append(heading, intro, disclosure);

    if (roots.length === 0) {
      this.root.append(element("p", "Open a project folder in Acode first.", "tempmd-empty"));
      return;
    }

    const label = element("label", "Project folder", "tempmd-label");
    const select = document.createElement("select");
    for (const root of roots) {
      const option = document.createElement("option");
      option.value = root.key;
      option.textContent = root.title;
      option.selected = root.key === selected?.key;
      select.append(option);
    }
    select.disabled = this.busy;
    select.addEventListener("change", () => {
      this.selectedKey = select.value;
      void this.render();
    });
    label.append(select);
    this.root.append(label);

    if (message) this.root.append(element("p", message, "tempmd-status"));
    if (record) this.root.append(this.previewCard(record));

    const actions = element("div", "", "tempmd-actions");
    actions.append(
      button(record ? "Update preview" : "Publish preview", () => void this.publish(record), this.busy),
    );
    if (record) {
      actions.append(
        button("Copy link", () => void this.copy(record.canonicalUrl), this.busy, true),
        button("Open", () => openUrl(record.canonicalUrl), this.busy, true),
      );
      if (record.claimLink) {
        actions.append(button("Claim", () => openUrl(record.claimLink!), this.busy, true));
      }
      actions.append(
        button("Revoke", () => void this.revoke(record), this.busy, true, "danger"),
        button("Forget locally", () => void this.forget(), this.busy, true),
      );
    }
    this.root.append(actions);
  }

  private previewCard(record: PreviewRecord): HTMLElement {
    const card = element("section", "", "tempmd-card");
    card.append(element("strong", "Current preview"));
    const link = document.createElement("a");
    link.href = record.canonicalUrl;
    link.textContent = record.canonicalUrl;
    link.addEventListener("click", (event) => {
      event.preventDefault();
      openUrl(record.canonicalUrl);
    });
    card.append(link);
    card.append(
      element(
        "small",
        record.expiresAt ? `Current expiry: ${new Date(record.expiresAt).toLocaleString()}` : "Claimed preview",
      ),
    );
    return card;
  }

  private async publish(current?: PreviewRecord): Promise<void> {
    const root = this.selectedRoot();
    if (!root || !this.store || this.busy) return;
    this.busy = true;
    await this.render("Scanning the project…");
    try {
      const filesystem = acode.require("fsOperation");
      const scan = await scanProject(root.url, filesystem);
      const excludedSummary = scan.excluded.length
        ? ` ${scan.excluded.length} sensitive, hidden, or development-only entries were excluded.`
        : "";
      const confirmed = await acode.require("confirm")(
        current ? "Update temp.md preview?" : "Publish to temp.md?",
        `Upload ${scan.files.length} files (${formatBytes(scan.totalBytes)}) from “${root.title}” to temp.md.${excludedSummary} The result is unlisted but public to anyone with its link.`,
      );
      if (!confirmed) {
        this.busy = false;
        await this.render("Publish cancelled. No files were uploaded.");
        return;
      }
      await this.render(current ? "Updating preview…" : "Publishing preview…");
      const record = await publishProject({
        files: scan.files,
        title: root.title,
        current,
        onProgress: (done, total) => void this.render(`Uploading ${done} of ${total} changed files…`),
      });
      await this.store.set(root.key, record);
      await this.copy(record.canonicalUrl);
      acode.pushNotification("temp.md preview ready", record.canonicalUrl, {
        type: "success",
        action: () => openUrl(record.canonicalUrl),
      });
      this.busy = false;
      await this.render("Preview ready. The link was copied.");
    } catch (error) {
      this.busy = false;
      await this.render(`Publish failed: ${formatError(error)}`);
    }
  }

  private async revoke(record: PreviewRecord): Promise<void> {
    const root = this.selectedRoot();
    if (!root || !this.store || this.busy) return;
    const confirmed = await acode.require("confirm")(
      "Revoke this preview?",
      "The public URL will stop working and its uploaded artifacts will be deleted.",
    );
    if (!confirmed) return;
    this.busy = true;
    await this.render("Revoking preview…");
    try {
      await revokePreview(record);
      await this.store.remove(root.key);
      this.busy = false;
      await this.render("Preview revoked.");
    } catch (error) {
      this.busy = false;
      await this.render(`Revoke failed: ${formatError(error)}`);
    }
  }

  private async forget(): Promise<void> {
    const root = this.selectedRoot();
    if (!root || !this.store) return;
    const confirmed = await acode.require("confirm")(
      "Forget this preview locally?",
      "This removes Acode’s update/revoke capability but does not take the public preview offline.",
    );
    if (!confirmed) return;
    await this.store.remove(root.key);
    await this.render("Local preview record removed.");
  }

  private async copy(value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const input = document.createElement("textarea");
      input.value = value;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.append(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
  }

  private registerCommands(): void {
    acode.addCommand({
      name: OPEN_COMMAND,
      description: "Open temp.md Preview",
      exec: () => {
        this.page?.show();
        void this.render();
        return true;
      },
    });
    acode.addCommand({
      name: PUBLISH_COMMAND,
      description: "Publish or update project on temp.md",
      exec: () => {
        this.page?.show();
        void this.render().then(async () => {
          const root = this.selectedRoot();
          const current = root && this.store ? await this.store.get(root.key) : undefined;
          await this.publish(current);
        });
        return true;
      },
    });
  }

  private injectStyles(): void {
    const id = `${plugin.id}-styles`;
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = `
      .tempmd-page { max-width: 680px; margin: 0 auto; padding: 24px 18px 48px; line-height: 1.5; }
      .tempmd-page h1 { margin: 0 0 8px; font-size: 1.6rem; }
      .tempmd-notice { margin: 18px 0; padding: 12px; border: 1px solid var(--border-color, #d5d9e2); border-radius: 8px; background: var(--secondary-color, rgba(127,127,127,.08)); }
      .tempmd-label { display: grid; gap: 6px; margin: 18px 0; font-weight: 600; }
      .tempmd-label select { width: 100%; padding: 10px; border: 1px solid var(--border-color, #aaa); border-radius: 6px; background: var(--primary-color, inherit); color: inherit; }
      .tempmd-status { padding: 10px 12px; border-left: 3px solid #4458a6; background: rgba(68,88,166,.08); }
      .tempmd-card { display: grid; gap: 6px; margin: 18px 0; padding: 14px; border: 1px solid var(--border-color, #d5d9e2); border-radius: 8px; overflow-wrap: anywhere; }
      .tempmd-card a { color: #6177d4; }
      .tempmd-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
      .tempmd-actions button { padding: 10px 14px; border: 0; border-radius: 6px; background: #1d2749; color: white; font-weight: 600; }
      .tempmd-actions button.secondary { background: var(--secondary-color, #626a78); color: inherit; border: 1px solid var(--border-color, #999); }
      .tempmd-actions button.danger { background: #a12d35; }
      .tempmd-actions button:disabled { opacity: .55; }
      .tempmd-empty { opacity: .75; }
    `;
    document.head.append(style);
  }
}

function element(tag: string, text: string, className = ""): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(
  label: string,
  handler: () => void,
  disabled: boolean,
  secondary = false,
  extraClass = "",
): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.textContent = label;
  node.disabled = disabled;
  node.className = [secondary ? "secondary" : "", extraClass].filter(Boolean).join(" ");
  node.addEventListener("click", handler);
  return node;
}

function openUrl(url: string): void {
  system.openInBrowser(url);
}

function lastSegment(url: string): string {
  return decodeURIComponent(url.replace(/\/$/, "").split("/").pop() ?? "");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatError(error: unknown): string {
  if (error instanceof TempmdApiError) {
    return `${error.message} (${error.code}${error.requestId ? `, request ${error.requestId}` : ""})`;
  }
  return error instanceof Error ? error.message : String(error);
}

if (window.acode) {
  const instance = new TempmdPlugin();
  acode.setPluginInit(plugin.id, async (_baseUrl, $page, options) => {
    await instance.init($page, options.ctx);
  });
  acode.setPluginUnmount(plugin.id, () => instance.destroy());
}
