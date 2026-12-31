import { Injectable, computed, inject, signal } from '@angular/core';
import {
  bridge,
  type BuildContent,
  type Content,
  type ContentKind,
  type GuideContent,
  type LiveSubmission,
  type OpenedSubmission,
  type QueuedSubmission,
  type ServicesReply,
  type Submission,
  type SubmissionsHome,
} from '../background/bridge';
import { I18n } from '../i18n/i18n';
import { ContentFeedService } from './content-feed.service';
import { type SavedDraft, draftKey, drafts } from './draft-storage';
import { imagesOf } from './content-blocks';
import type { PreparedImage } from './image-tools';

export type SubmissionsView = 'list' | 'mine' | 'queue' | 'edit';

const OWNER_KEY = 'gde.content.owner';
const SAVE_MS = 600;
const NOTE_MS = 8000;
const PUBLISH_NOTE = { done: 'content.published', busy: 'content.publishing', failed: 'content.publish.failed' };
// The server lists at most this many.
const LISTED = 100;

const loadOwner = (): boolean => {
  try {
    return localStorage.getItem(OWNER_KEY) === '1';
  } catch {
    return false;
  }
};

// One of each: what the disk refused to save is only here.
function newest(list: SavedDraft[]): SavedDraft[] {
  const byKey = new Map<string, SavedDraft>();
  for (const d of list) if (d.savedAt > (byKey.get(d.key)?.savedAt ?? -1)) byKey.set(d.key, d);
  return [...byKey.values()].sort((a, b) => b.savedAt - a.savedAt);
}

// Kept while the app is open: leaving the screen loses neither the draft nor a send in progress.
@Injectable({ providedIn: 'root' })
export class SubmissionsStore {
  private readonly i18n = inject(I18n);
  private readonly feed = inject(ContentFeedService);

  readonly views = signal<Record<ContentKind, SubmissionsView>>({ guide: 'list', build: 'list' });
  readonly home = signal<SubmissionsHome | null>(null);
  readonly needLogin = signal(false);
  readonly loading = signal(false);
  readonly homeAt = signal(0);
  readonly queueAt = signal(0);
  readonly error = signal('');
  readonly loadingQueue = signal(false);
  readonly queueError = signal('');
  private loadAgain = false;
  private queueAsked = 0;
  private showing = 0;
  // Only decides whether the tab shows: every action is checked by the server.
  readonly owner = signal(loadOwner());
  // Key of the action running (one at a time).
  readonly busy = signal('');
  readonly note = signal<{ text: string; bad: boolean } | null>(null);

  readonly drafts = signal<SavedDraft[]>([]);
  readonly draft = signal<SavedDraft | null>(null);
  readonly draftSaved = signal<'saved' | 'saving' | 'failed'>('saved');
  readonly step = signal(1);
  readonly chapter = signal(0);
  // `busy` alone is not enough: another action takes its place.
  private sending = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;

  readonly queue = signal<QueuedSubmission[] | null>(null);
  readonly liveList = signal<LiveSubmission[]>([]);
  private readonly sync = signal<'done' | 'busy' | 'failed'>('done');
  // Confirmed on Discord and still not on the public list: said again on each refresh until it gets there.
  private publishing = false;
  readonly opened = signal<OpenedSubmission | null>(null);
  // Published, but the list read from GitHub is still the one from before (it keeps each file for 5 minutes).
  readonly late = computed(() => this.liveList().some((l) => l.liveAt > this.feed.newest()));
  readonly publishNote = computed(() => ({ text: this.i18n.t(PUBLISH_NOTE[this.sync()]), bad: this.sync() === 'failed' }));

  readonly canSend = computed(() => !!this.home() && this.home()?.role !== 'none');
  readonly waiting = computed(() => this.queue()?.length ?? this.home()?.waiting ?? 0);
  readonly draftImages = computed<Record<string, string>>(() => urlsOf(Object.entries(this.draft()?.images ?? {}).map(([hash, data]) => ({ hash, data }))));

  setView(kind: ContentKind, view: SubmissionsView): void {
    if (view !== this.views()[kind]) this.note.set(null);
    this.views.update((v) => ({ ...v, [kind]: view }));
  }

  // ---------- sign-in and my submissions ----------

  async load(): Promise<void> {
    // What is on the way may be from before a send: asked again when it arrives.
    if (this.loading()) {
      this.loadAgain = true;
      return;
    }
    this.loading.set(true);
    this.error.set('');
    void drafts.all().then((list) => this.drafts.update((here) => newest([...here, ...list]))).catch(() => undefined);
    const r = await this.ask(bridge.content.home());
    this.loading.set(false);
    if (this.loadAgain) {
      this.loadAgain = false;
      return this.load();
    }
    if (r.ok) {
      this.home.set(r.data);
      this.homeAt.set(Date.now());
      this.needLogin.set(false);
      this.setOwner(r.data.role === 'owner');
    } else if (r.code === 'login') {
      this.home.set(null);
      this.homeAt.set(0);
      this.queueAt.set(0);
      this.needLogin.set(true);
      this.setOwner(false);
    } else this.error.set(r.error);
  }

  private setOwner(on: boolean): void {
    this.owner.set(on);
    try {
      if (on) localStorage.setItem(OWNER_KEY, '1');
      else localStorage.removeItem(OWNER_KEY);
    } catch {
      /* no space left */
    }
  }

  async login(): Promise<void> {
    if (await this.act('login', bridge.services.login())) await this.load();
  }

  async withdraw(item: Submission): Promise<void> {
    if (!(await this.act(`withdraw:${item.id}`, bridge.content.withdraw(item.id)))) return;
    // The text on this computer is part of what was given up.
    await this.removeDraft(draftKey(item.kind, item.id));
    await this.load();
  }

  async takeDown(item: { id: number }): Promise<void> {
    const down = await this.act(`down:${item.id}`, bridge.content.takeDown(item.id));
    if (!down) return;
    if (down.late) this.setNote({ text: this.i18n.t('content.down.late'), bad: true });
    else this.say('content.down.done');
    await Promise.all([this.load(), this.queue() ? this.loadQueue() : null, this.feed.load(true)]);
  }

  // ---------- draft ----------

  async startNew(kind: ContentKind): Promise<void> {
    const key = draftKey(kind, null);
    const saved = this.savedOf(key);
    this.show(kind, saved ?? { key, id: null, body: kind === 'guide' ? this.emptyGuide() : this.emptyBuild(), images: {}, message: '', savedAt: 0 });
  }

  async edit(item: Submission): Promise<void> {
    const key = draftKey(item.kind, item.id);
    // Sending removes the draft, so one still here was never sent.
    const saved = this.savedOf(key);
    if (saved) return this.show(item.kind, saved);
    const mine = ++this.showing;
    const r = await this.act(`edit:${item.id}`, bridge.content.open(item.id));
    // Another text was opened meanwhile: it stays.
    if (r && mine === this.showing) this.show(item.kind, { key, id: item.id, body: r.body, images: Object.fromEntries(r.images.map((i) => [i.hash, i.data])), message: '', savedAt: 0 });
  }

  // The open one first: it is ahead of the disk, or the disk refused it.
  private savedOf(key: string): SavedDraft | undefined {
    const open = this.draft();
    return open?.key === key ? open : this.drafts().find((d) => d.key === key);
  }

  resume(d: SavedDraft): void {
    const now = this.savedOf(d.key) ?? d;
    const { kind } = d.body;
    const home = this.home();
    // What it changed was deleted elsewhere: it can only go as a new one.
    const orphan = now.id !== null && !!home && home.items.length < LISTED && !home.items.some((i) => i.id === now.id);
    this.show(kind, orphan ? { ...now, id: null } : now);
  }

  // The player went to another tab: a text still being opened must not pull them back.
  leave(): void {
    this.showing++;
  }

  private show(kind: ContentKind, d: SavedDraft): void {
    this.showing++;
    this.flush();
    if (this.draft() !== d) this.draftSaved.set('saved');
    this.draft.set(d);
    this.step.set(1);
    this.chapter.set(0);
    this.setView(kind, 'edit');
  }

  patch<T extends Content>(change: Partial<T>): void {
    this.changeDraft((d) => ({ ...d, body: { ...d.body, ...change } as Content }));
  }

  setMessage(message: string): void {
    this.changeDraft((d) => ({ ...d, message }));
  }

  addImage(i: PreparedImage): void {
    this.changeDraft((d) => ({ ...d, images: { ...d.images, [i.hash]: i.data } }));
  }

  private changeDraft(change: (d: SavedDraft) => SavedDraft): void {
    const d = this.draft();
    if (!d) return;
    this.draft.set({ ...change(d), savedAt: Date.now() });
    this.draftSaved.set('saving');
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.saveNow(), SAVE_MS);
  }

  private flush(): void {
    if (this.saveTimer) void this.saveNow();
  }

  private async saveNow(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const d = this.draft();
    if (!d) return;
    try {
      await this.keep(d);
      if (this.draft() === d) this.draftSaved.set('saved');
    } catch {
      // Not on the disk, but still here while the app is open.
      this.drafts.update((l) => [d, ...l.filter((x) => x.key !== d.key)]);
      if (this.draft()?.key === d.key) this.draftSaved.set('failed');
    }
  }

  // Without the images taken out of the text.
  private async keep(d: SavedDraft): Promise<void> {
    const used = new Set(imagesOf(d.body));
    const saved = { ...d, images: Object.fromEntries(Object.entries(d.images).filter(([h]) => used.has(h))) };
    await drafts.save(saved);
    this.drafts.update((l) => [saved, ...l.filter((x) => x.key !== d.key)]);
  }

  async removeDraft(key: string): Promise<void> {
    if (this.draft()?.key === key) {
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.draft.set(null);
    }
    await drafts.remove(key).catch(() => undefined);
    this.drafts.update((l) => l.filter((d) => d.key !== key));
  }

  async send(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    const sent = await this.sendDraft().finally(() => (this.sending = false));
    if (sent) await this.load();
  }

  private async sendDraft(): Promise<boolean> {
    const d = this.draft();
    if (!d) return false;
    this.flush();
    const images = [...new Set(imagesOf(d.body))].flatMap((hash) => (d.images[hash] ? [{ hash, data: d.images[hash] }] : []));
    const sent = await this.act('send', bridge.content.send({ id: d.id, body: d.body, images, message: d.message }));
    if (!sent) return false;
    const kind = d.body.kind;
    const now = this.savedOf(d.key);
    // Changed while it was being sent: that part stays, as a draft of what is on the server now.
    const later = now && now !== d && now.savedAt > d.savedAt ? { ...now, key: draftKey(kind, sent.id), id: sent.id } : null;
    const open = this.draft()?.key === d.key;
    if (later && open) this.draft.set(later);
    const kept = !later || (await this.keep(later).then(
      () => true,
      () => (this.draftSaved.set('failed'), false),
    ));
    if (kept && later?.key !== d.key) await this.removeDraft(d.key);
    if (!later && open && this.views()[kind] === 'edit') this.setView(kind, 'mine');
    this.say('content.sent');
    return true;
  }

  // ---------- approval ----------

  async loadQueue(): Promise<void> {
    const mine = ++this.queueAsked;
    this.loadingQueue.set(true);
    this.queueError.set('');
    const r = await this.ask(bridge.content.queue());
    // Asked again meanwhile: this answer is from before what was done since.
    if (mine !== this.queueAsked) return;
    this.loadingQueue.set(false);
    if (r.ok) {
      this.sync.set(r.data.sync ?? 'done');
      const asked = (this.queue() ?? []).filter((q) => q.askedUntil);
      if (this.publishing || asked.some((q) => r.data.live.some((l) => l.id === q.id && l.liveAt > (q.liveAt ?? 0)))) {
        this.publishing = this.sync() !== 'done';
        this.setNote(this.publishNote());
      }
      this.queue.set(r.data.items);
      this.queueAt.set(Date.now());
      this.liveList.set(r.data.live);
      const o = this.opened();
      if (o && !r.data.items.some((i) => i.id === o.item.id && i.hash === o.item.hash)) this.opened.set(null);
    } else this.queueError.set(r.error);
    await this.catchUp();
  }

  async catchUp(): Promise<void> {
    if (this.late()) await this.feed.load(true);
  }

  async refreshList(): Promise<void> {
    this.note.set(null);
    if (this.publishing || (this.late() && this.sync() !== 'done')) await this.loadQueue();
    if (!(await this.feed.load(true))) this.setNote({ text: this.i18n.t('content.offline'), bad: true });
  }

  async review(id: number): Promise<void> {
    if (this.opened()?.item.id === id) return this.opened.set(null);
    this.opened.set(null);
    const r = await this.act(`open:${id}`, bridge.content.open(id));
    if (r) this.opened.set(r);
  }

  // Sends the hash of what was on the screen: if the creator changed it meanwhile, the server refuses.
  async approve(item: Pick<Submission, 'id' | 'hash'>): Promise<void> {
    const asked = await this.act(`approve:${item.id}`, bridge.content.approve(item.id, item.hash));
    if (!asked) return;
    this.queue.update((l) => l?.map((q) => (q.id === item.id ? { ...q, askedUntil: asked.until } : q)) ?? l);
    this.say('content.approve.asked');
  }

  async giveBack(note: string): Promise<boolean> {
    const o = this.opened();
    if (!o || !(await this.act('back', bridge.content.giveBack(o.item.id, o.item.hash, note)))) return false;
    this.opened.set(null);
    this.say('content.back.done');
    await this.loadQueue();
    return true;
  }

  // ---------- helpers ----------

  private ask<T>(work: Promise<ServicesReply<T>>): Promise<ServicesReply<T>> {
    return work.catch(() => ({ ok: false as const, code: 'offline' as const, error: this.i18n.t('content.offline') }));
  }

  // null = it did not work, and the reason is on the screen.
  async act<T>(key: string, work: Promise<ServicesReply<T>>): Promise<T | null> {
    this.busy.set(key);
    this.note.set(null);
    const r = await this.ask(work);
    if (this.busy() === key) this.busy.set('');
    if (r.ok) return r.data ?? (true as T);
    if (r.code === 'login') this.needLogin.set(true);
    if (r.code !== 'cancelled') this.setNote({ text: r.error, bad: true });
    return null;
  }

  private say(key: string): void {
    this.setNote({ text: this.i18n.t(key), bad: false });
  }

  private setNote(n: { text: string; bad: boolean }): void {
    this.note.set(n);
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = n.bad ? null : setTimeout(() => this.note.set(null), NOTE_MS);
  }

  private emptyGuide(): GuideContent {
    return { kind: 'guide', lang: this.i18n.lang(), title: '', category: 'farm', level: 'iniciante', desc: '', cover: '', about: [], chapters: [{ title: '', intro: '', blocks: [{ t: 'p', text: '' }] }] };
  }

  private emptyBuild(): BuildContent {
    return { kind: 'build', lang: this.i18n.lang(), name: '', class: '', ascendancy: '', skill: '', summary: '', purposes: ['endgame'], links: [] };
  }

  constructor() {
    // The owner sees how many wait as soon as Guides or Builds opens; nobody else asks the server before opening "My submissions".
    if (this.owner()) void this.load();
  }
}

export const urlsOf = (images: { hash: string; data: string }[]): Record<string, string> => Object.fromEntries(images.map((i) => [i.hash, `data:image/webp;base64,${i.data}`]));
