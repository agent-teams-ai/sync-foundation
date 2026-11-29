import type { BrowserAccount, BrowserFixture, BrowserIssue, BrowserState } from "./browser-contracts.ts";
import type { NoteRead, NoteReason, NotesClient, NoteView } from "./notes-client.contracts.ts";

const noteMessages: Record<NoteReason["code"], string> = {
  "notes.stale-draft": "A newer draft is saved. Review it below. Choose Use saved draft to replace your current text.",
  "notes.pending-command": "An earlier draft is pending. You can keep saving your next edit locally.",
  "notes.admission-busy": "A local submission is being saved. Wait for its result before trying again.",
  "notes.queue-capacity": "The send queue is full. Your saved draft is retained.",
  "notes.draft-capacity": "The local draft limit is reached. Existing drafts remain available.",
  "notes.unsupported-version": "This saved format needs a compatible version. Read or export the retained draft.",
  "notes.storage-unavailable": "Local storage is unavailable. This change has not been saved.",
  "notes.access-expired": "Local access has expired. Refresh this account to continue.",
  "notes.scope-closed": "This workspace is closed.",
  "notes.invalid-input": "Check the note identity and title length.",
  "notes.projection-unavailable": "This note has not been observed locally. Connect to load it first.",
  "notes.draft-missing": "Save a draft before sending or exporting it.",
  "notes.conflict-changed": "The conflict or server version changed. Review the latest state before resolving it.",
};

const hostMessages: Record<BrowserIssue, string> = {
  "browser.credentials-unavailable": "Connect online with this account's current test session.",
  "browser.access-denied": "This session no longer grants access. Refresh this account's credentials.",
  "browser.scope-mismatch": "These credentials belong to a different account or Target.",
  "browser.cached-scope-unavailable": "This workspace has not been prepared for offline use.",
  "browser.storage-unavailable": "The local workspace could not be opened. No empty result is being substituted.",
  "browser.assets-unavailable": "Offline resources could not be prepared. Keep the connection until setup succeeds.",
  "browser.update-unavailable": "No prepared update is available yet.",
  "browser.close-failed": "Closing did not finish cleanly. Saved drafts and pending work remain on this device.",
};

function element<T extends HTMLElement>(document: Document, id: string, type: { new (): T }): T {
  const value = document.getElementById(id);
  if (!(value instanceof type)) { throw new Error("Missing reference UI element: " + id); }
  return value;
}

function controls(document: Document) {
  return {
    account: element(document, "account", HTMLSelectElement),
    session: element(document, "session", HTMLInputElement),
    noteId: element(document, "note-id", HTMLInputElement),
    title: element(document, "note-title", HTMLInputElement),
    save: element(document, "save-draft", HTMLButtonElement),
    send: element(document, "send-draft", HTMLButtonElement),
    resolve: element(document, "resolve-conflict", HTMLButtonElement),
    export: element(document, "export-draft", HTMLButtonElement),
    useSaved: element(document, "use-saved-draft", HTMLButtonElement),
    discard: element(document, "discard-close", HTMLButtonElement),
    message: element(document, "message", HTMLElement),
    draftStatus: element(document, "draft-status", HTMLElement),
    exportResult: element(document, "export-result", HTMLElement),
    savedDraft: element(document, "saved-draft", HTMLElement),
    submission: element(document, "submission-status", HTMLElement),
    server: element(document, "server-state", HTMLElement),
  };
}

function submissionText(value: NoteView["submission"]): string {
  if (value === null) { return "Nothing submitted"; }
  switch (value.state) {
    case "pending-or-unknown": return "Pending or awaiting confirmation";
    case "committed": return value.observation === "observed" ? "Accepted and observed" : "Accepted; waiting for observation";
    case "conflict": return "Conflict · your input is retained";
    case "denied": return "Denied · review current access";
  }
}

function initialText(value: NoteView): string {
  if (value.draft !== null) { return value.draft.title; }
  if (value.submission?.state === "committed" && value.submission.observation === "not-observed") {
    return value.submission.title;
  }
  return value.projection?.title ?? "";
}

function connectionText(state: BrowserState): string {
  if (state.closeState === "pending") { return "Closing the workspace…"; }
  if (state.closeState === "retryable") { return "The workspace is still closing. Retry closing before opening another workspace."; }
  if (state.account === null) { return "No workspace is open."; }
  return state.account + " workspace · " + (state.connected ? "sync connected" : "sync disconnected") +
    (state.hasSession ? "" : " · reconnect needs a current session");
}

/** A small reference renderer; all domain reads and mutations go through NotesClient. */
class BrowserUi {
  private readonly host: BrowserFixture;
  private readonly document: Document;
  private readonly ui: ReturnType<typeof controls>;
  private client: NotesClient | undefined;
  private selected: string | null = null;
  private observation: { readonly close: () => Promise<void> } | undefined;
  private generation = 0;
  private editGeneration = 0;
  private busy = false;
  private dirty = false;
  private stale = false;
  private blocked = false;
  private editorText = "";
  private editingRevision = 0;

  constructor(host: BrowserFixture, document: Document) {
    this.host = host;
    this.document = document;
    this.ui = controls(document);
    this.bindActions();
    host.subscribe((state) => { this.renderHost(state); });
  }

  private resetVisible() {
    this.ui.title.value = "";
    this.ui.title.disabled = true;
    this.ui.save.disabled = true;
    this.ui.send.disabled = true;
    this.ui.export.disabled = true;
    this.ui.resolve.hidden = true;
    this.ui.useSaved.hidden = true;
    this.ui.discard.hidden = !(this.dirty && this.blocked);
    this.ui.exportResult.hidden = true;
    this.ui.exportResult.textContent = "";
    this.ui.draftStatus.textContent = "Open a workspace and select a note.";
    this.ui.savedDraft.textContent = "—";
    this.ui.submission.textContent = "—";
    this.ui.server.textContent = "—";
  }

  private unavailable(reason: NoteReason) {
    if (this.dirty) { this.blocked = true; }
    if (reason.code === "notes.storage-unavailable" && this.host.state().accessAllowed) {
      // A rejected write/read does not erase the user's still-authorized buffer.
      this.ui.title.value = this.editorText;
      this.ui.title.disabled = false;
      this.ui.save.disabled = false;
      this.ui.send.disabled = true;
      this.ui.resolve.hidden = true;
      this.ui.exportResult.hidden = true;
      this.ui.draftStatus.textContent = this.dirty
        ? "Not saved. Your text remains in this editor." : "Saved state could not be checked.";
    } else {
      this.resetVisible();
      this.ui.draftStatus.textContent = "Protected workspace data is unavailable.";
    }
    this.ui.discard.hidden = !(this.dirty && this.blocked);
    this.ui.message.textContent = noteMessages[reason.code];
  }

  private render(value: NoteRead) {
    if (value.kind === "unavailable") { this.unavailable(value.reason); return; }
    const latest = value.value;
    this.ui.title.disabled = !latest.actions.includes("edit");
    this.ui.save.disabled = !latest.actions.includes("edit");
    this.ui.send.disabled = !latest.actions.includes("submit");
    this.ui.export.disabled = !latest.actions.includes("export");
    this.ui.resolve.hidden = !latest.actions.includes("review-conflict");
    this.ui.useSaved.hidden = !this.stale || latest.draft === null;
    this.ui.discard.hidden = !(this.dirty && this.blocked);
    if (!this.dirty) {
      this.editingRevision = latest.draft?.revision ?? 0;
      this.editorText = initialText(latest);
    }
    this.ui.title.value = this.editorText;
    this.ui.draftStatus.textContent = this.dirty ? "Changes are not saved yet." : latest.draft === null
      ? "No local draft yet." : "Saved locally · draft " + String(latest.draft.revision);
    this.ui.savedDraft.textContent = latest.draft === null ? "No saved draft"
      : latest.draft.title + " · draft " + String(latest.draft.revision);
    this.ui.submission.textContent = submissionText(latest.submission);
    this.ui.server.textContent = latest.projection === null ? "Not observed"
      : latest.projection.title + " · revision " + String(latest.projection.revision);
    this.ui.message.textContent = latest.reason === null ? "" : noteMessages[latest.reason.code];
  }

  private renderHost(state: BrowserState) {
    element(this.document, "app-version", HTMLElement).textContent = "v" + String(state.version);
    element(this.document, "offline-status", HTMLElement).textContent = state.assetsReady && state.account !== null && state.accessAllowed
      ? "Ready to reopen offline" : state.assetsReady ? "Offline resources ready" : "Preparing offline resources…";
    element(this.document, "connection-status", HTMLElement).textContent = connectionText(state);
    element(this.document, "apply-update", HTMLButtonElement).hidden = !state.updateAvailable;
    element(this.document, "update-status", HTMLElement).textContent = state.updateAvailable
      ? "An update is ready. Saved drafts and pending work will stay on this device."
      : "Updates preserve saved drafts and pending submissions.";
    this.renderLifecycle(state);
    if (state.error !== null) { this.ui.message.textContent = hostMessages[state.error]; }
    if (!state.accessAllowed) { this.resetVisible(); }
    this.useScope(state);
  }

  private renderLifecycle(state: BrowserState) {
    for (const id of ["connect", "disconnect", "select-note"]) {
      element(this.document, id, HTMLButtonElement).disabled = state.account === null;
    }
    for (const id of ["open-account", "open-cached"]) {
      element(this.document, id, HTMLButtonElement).disabled = state.closeState !== "idle";
    }
    const close = element(this.document, "close", HTMLButtonElement);
    close.textContent = state.closeState === "retryable" ? "Retry closing" : "Close view";
    close.disabled = state.closeState === "pending" || (state.account === null && state.closeState !== "retryable");
  }

  private useScope(state: BrowserState) {
    const next = state.account === null ? undefined : this.host.client();
    if (next === this.client && state.noteId === this.selected) { return; }
    const stamp = ++this.generation;
    const previous = this.observation;
    this.observation = undefined;
    if (previous !== undefined) {
      void previous.close().catch(() => {
        if (stamp === this.generation) { this.ui.message.textContent = "The previous observation could not be closed."; }
      });
    }
    this.client = next;
    this.selected = state.noteId;
    this.dirty = false;
    this.stale = false;
    this.blocked = false;
    this.editGeneration++;
    this.editorText = "";
    this.editingRevision = 0;
    this.resetVisible();
    if (state.account !== null) { this.ui.account.value = state.account; }
    this.ui.noteId.value = this.selected ?? "";
    if (this.client !== undefined && this.selected !== null) {
      this.observation = this.client.watch(this.selected, (value) => { if (stamp === this.generation) { this.render(value); } });
    }
  }

  private async save(): Promise<boolean> {
    if (!this.dirty) { return true; }
    const active = this.client;
    const id = this.selected;
    const stamp = this.generation;
    const edited = this.editGeneration;
    if (active === undefined || id === null) { return false; }
    const result = await active.saveDraft({ noteId: id, title: this.editorText, expectedDraftRevision: this.editingRevision });
    if (stamp !== this.generation) { return false; }
    if (result.kind === "refused") {
      this.blocked = true;
      this.ui.discard.hidden = !this.dirty;
      if (result.reason.code === "notes.stale-draft") {
        this.stale = true;
        const value = await active.read(id);
        if (stamp !== this.generation) { return false; }
        this.render(value);
      }
      this.ui.message.textContent = noteMessages[result.reason.code];
      return false;
    }
    this.stale = false;
    this.blocked = false;
    this.dirty = edited !== this.editGeneration;
    this.editingRevision = result.revision;
    const value = await active.read(id);
    if (stamp !== this.generation) { return false; }
    this.render(value);
    if (value.kind === "available") {
      this.ui.message.textContent = this.dirty ? "The earlier text is saved. Your latest changes still need saving." : "Saved on this device.";
    }
    return !this.dirty && value.kind === "available";
  }

  private action(work: () => Promise<void>) {
    if (this.busy) { this.ui.message.textContent = "Wait for the current action to finish."; return; }
    this.busy = true;
    this.document.body.setAttribute("aria-busy", "true");
    void work().catch(() => {
      const issue = this.host.state().error;
      this.ui.message.textContent = issue === null ? "Could not finish this action. Review the state below." : hostMessages[issue];
    }).finally(() => { this.busy = false; this.document.body.setAttribute("aria-busy", "false"); });
  }

  private async openAccount(cached: boolean) {
    const account: BrowserAccount = this.ui.account.value === "other" ? "other" : "owner";
    const session = this.ui.session.value;
    if (!(await this.save())) { return; }
    if (this.host.state().account !== null) { await this.host.close(); }
    if (cached) { await this.host.openCached(account); }
    else { await this.host.open(account, session); this.ui.session.value = ""; }
  }

  private async send() {
    if (!(await this.save()) || this.client === undefined || this.selected === null) { return; }
    const active = this.client;
    const id = this.selected;
    const stamp = this.generation;
    const value = await active.read(id);
    if (stamp !== this.generation || value.kind !== "available" || value.value.draft === null) { return; }
    const result = await active.submitDraft({ noteId: id, draftRevision: value.value.draft.revision });
    if (stamp === this.generation) {
      this.ui.message.textContent = result.kind === "admitted" ? "Saved submission. Awaiting the owner's result." : noteMessages[result.reason.code];
    }
  }

  private async resolve() {
    if (!(await this.save()) || this.client === undefined || this.selected === null) { return; }
    const active = this.client;
    const id = this.selected;
    const stamp = this.generation;
    const value = await active.read(id);
    if (stamp !== this.generation || value.kind !== "available" || value.value.draft === null ||
        value.value.submission === null || value.value.projection === null) { return; }
    const result = await active.resolveConflict({ noteId: id, requestId: value.value.submission.requestId,
      draftRevision: value.value.draft.revision, observedRevision: value.value.projection.revision });
    if (stamp === this.generation) {
      this.ui.message.textContent = result.kind === "admitted" ? "Saved your explicit conflict resolution." : noteMessages[result.reason.code];
    }
  }

  private async exportDraft() {
    if (this.client === undefined || this.selected === null) { return; }
    const active = this.client;
    const id = this.selected;
    const stamp = this.generation;
    const result = await active.exportDraft(id);
    if (stamp !== this.generation || !this.host.state().accessAllowed) { return; }
    if (result.kind === "refused") { this.ui.message.textContent = noteMessages[result.reason.code]; return; }
    this.ui.exportResult.textContent = result.text;
    this.ui.exportResult.hidden = false;
    this.ui.message.textContent = this.dirty ? "Saved draft export is ready. Your current editor changes are still unsaved."
      : "Draft export is ready to copy. It contains no credentials or executable command.";
  }

  private async useSavedDraft() {
    const active = this.client;
    const id = this.selected;
    const stamp = this.generation;
    if (active === undefined || id === null) { return; }
    const value = await active.read(id);
    if (stamp !== this.generation) { return; }
    if (value.kind === "unavailable") { this.render(value); return; }
    if (value.value.draft === null) { this.ui.message.textContent = "No saved draft is currently available."; return; }
    this.dirty = false;
    this.stale = false;
    this.blocked = false;
    this.editGeneration++;
    this.render(value);
    this.ui.message.textContent = "Loaded the saved draft after your explicit choice.";
  }

  private async discardAndClose() {
    // This explicit UI choice drops only the unsaved editor buffer.
    // Saved drafts and native pending commands are never deleted.
    this.editorText = "";
    this.dirty = false;
    this.stale = false;
    this.blocked = false;
    this.editGeneration++;
    this.resetVisible();
    await this.host.close();
  }

  private bindActions() {
    const click = (id: string, work: () => Promise<void>) => {
      element(this.document, id, HTMLButtonElement).addEventListener("click", () => { this.action(work); });
    };
    this.ui.title.addEventListener("input", () => {
      this.dirty = true;
      this.editGeneration++;
      this.editorText = this.ui.title.value;
      this.ui.draftStatus.textContent = "Changes are not saved yet.";
    });
    element(this.document, "note-form", HTMLFormElement).addEventListener("submit", (event) => {
      event.preventDefault();
      this.action(async () => { await this.save(); });
    });
    element(this.document, "account-form", HTMLFormElement).addEventListener("submit", (event) => {
      event.preventDefault();
      this.action(() => this.openAccount(false));
    });
    click("open-cached", () => this.openAccount(true));
    click("select-note", async () => {
      const id = this.ui.noteId.value;
      if (await this.save()) { this.host.selectNote(id); }
    });
    click("connect", async () => {
      if (this.ui.session.value.length > 0) { await this.host.refreshCredentials(this.ui.session.value); this.ui.session.value = ""; }
      await this.host.connect();
    });
    click("disconnect", () => this.host.disconnect());
    click("close", async () => {
      if (await this.save()) {
        await this.host.close();
        this.ui.message.textContent = "Workspace closed. Saved drafts and pending work remain on this device.";
      }
    });
    click("send-draft", () => this.send());
    click("resolve-conflict", () => this.resolve());
    click("export-draft", () => this.exportDraft());
    click("use-saved-draft", () => this.useSavedDraft());
    click("discard-close", () => this.discardAndClose());
    click("check-update", () => this.host.checkForUpdate());
    click("apply-update", async () => { if (await this.save()) { await this.host.applyUpdate(); } });
  }
}

export function mountBrowserUi(host: BrowserFixture, document: Document) {
  return new BrowserUi(host, document);
}
