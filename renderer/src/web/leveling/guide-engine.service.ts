import { Injectable, computed, inject, signal } from '@angular/core';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { CAMPAIGN_ACTS, ENDGAME_ACT } from './campaign-acts';
import { ENDGAME_LEVEL, leveledInMap } from './campaign-fit';
import { guideStyleOf } from './guide-style';
import { PersistedStateService } from './persisted-state.service';
import type { FlatStep, GuideProgress } from '../background/models';

const MANUAL_GRACE_MS = 2000;
const SYNC_LOOKAHEAD = 8;
// Areas of the trips that the game lets the player do in any order (Act 2 after Halani Gates, the Act 4 islands).
const FREE_ORDER = new Set(['g2_4_1', 'g2_4_2', 'g2_4_3', 'g2_5_1', 'g2_5_2', 'g2_6', 'g2_7', 'g4_1_1', 'g4_1_2', 'g4_2_1', 'g4_2_2', 'g4_3_1', 'g4_3_2', 'g4_4_1', 'g4_4_2', 'g4_5_1', 'g4_5_2', 'g4_7']);
const anyOrder = (areaId: string | undefined): boolean => !!areaId && FREE_ORDER.has(areaId);
// Steps removed from the guide, mapped to where a saved run should resume (1.0: Una is summoned in The Grim Tangle).
const REMOVED_STEPS: Record<string, string> = { 'a1-10': 'a1-11' };
// The road after this boss starts inside its own area, so coming back from town is not a sign that it is still alive.
const CROSSED_AGAIN = 'a1-16';

@Injectable({ providedIn: 'root' })
export class GuideEngine {
  private data = inject(DataService);
  private cfg = inject(ConfigService);
  private log = inject(LogWatcherService);
  private state = inject(PersistedStateService);

  private readonly currentId = signal<string | null>(null);
  private lastManual = 0;
  private readonly ended = signal(false);
  private readonly outOfOrder = signal<string[]>([]);
  // Only after opening the app or switching characters.
  private allowBackward = true;
  private respawnPending = 0;
  // The game regenerates the same area on "Respawn at checkpoint" and on reload.
  private lastAreaId: string | null = null;
  // The step that ended by reaching the town of its act: coming straight back means it was only a portal.
  private leftForTown: string | null = null;
  // A character with no saved campaign: the next campaign area says where it is.
  private unplaced = false;
  // False when part of the act may have been played out of the guide's sight: a trip it jumps over then counts as done.
  private sawAll = true;
  // Steps the "next" arrow found already done: the "previous" one leaves them so.
  private doneBefore = new Set<string>();
  // The campaign on screen is not the one being played.
  frozen = false;

  readonly steps = computed<FlatStep[]>(() => {
    // Optional-tagged steps carry no style tag, so they follow the "Complete only" rule.
    const complete = guideStyleOf(this.cfg.config().guide.style) === 'complete';
    return this.data.allSteps().filter((s) => complete || !(s.tags ?? []).includes('optional'));
  });

  readonly index = computed(() => {
    const steps = this.steps();
    if (!steps.length) return -1;
    const id = this.currentId();
    if (!id) return 0;
    const i = steps.findIndex((s) => s.id === id);
    if (i >= 0) return i;
    // The current step was hidden by a filter: uses the next visible one in the original order.
    const all = this.data.allSteps();
    const pos = all.findIndex((s) => s.id === id);
    // A step that no longer exists (guide update): resume at the start of its act, not of the campaign.
    if (pos < 0) {
      const act = Number(/^a(\d+)-/.exec(id)?.[1]);
      const first = steps.findIndex((s) => s.act === act);
      return Math.max(0, first);
    }
    const visible = new Set(steps.map((s) => s.id));
    for (let k = pos + 1; k < all.length; k++) {
      if (visible.has(all[k].id)) return steps.findIndex((s) => s.id === all[k].id);
    }
    return steps.length - 1;
  });

  readonly current = computed<FlatStep | null>(() => this.steps()[this.index()] ?? null);
  readonly currentAct = computed(() => this.current()?.act ?? 1);
  readonly hasPrev = computed(() => this.index() > 0);
  readonly hasNext = computed(() => this.index() < this.steps().length - 1);
  readonly isLast = computed(() => this.index() === this.steps().length - 1);

  readonly acts = computed(() => [...new Set(this.data.allSteps().map((s) => s.act))].sort((a, b) => a - b));

  readonly finished = computed(() => this.ended() && this.isLast());

  readonly done = computed<ReadonlySet<string>>(() => (this.finished() ? new Set(this.data.allSteps().map((s) => s.id)) : this.doneIn({ stepId: this.current()?.id ?? null, outOfOrder: this.outOfOrder() })));

  readonly doneCount = computed(() => this.steps().filter((s) => this.done().has(s.id)).length);

  private doneIn({ stepId, outOfOrder }: GuideProgress): Set<string> {
    const all = this.data.allSteps();
    const at = all.findIndex((s) => s.id === stepId);
    return new Set(all.filter((s, i) => i < at !== !!outOfOrder?.includes(s.id)).map((s) => s.id));
  }

  stepsOfAct(act: number): FlatStep[] {
    return this.steps().filter((s) => s.act === act);
  }

  init(): void {
    this.load(this.state.get().guide);
    this.log.area$.subscribe((ev) => this.onArea(ev.areaId, ev.initial));
    this.log.levelUp$.subscribe((ev) => this.onLevel(ev.level));
    this.log.login$.subscribe(() => {
      // Went back to character selection: the next one may be at another point of the campaign.
      this.allowBackward = true;
      this.respawnPending = 0;
      this.lastAreaId = null;
      this.leftForTown = null;
    });
    this.log.death$.subscribe(() => (this.respawnPending = Date.now()));
  }

  private load({ stepId, finished, outOfOrder }: GuideProgress): void {
    this.currentId.set((stepId && REMOVED_STEPS[stepId]) || stepId);
    this.ended.set(!!stepId && !!finished);
    this.outOfOrder.set(Array.isArray(outOfOrder) ? outOfOrder : []);
  }

  snapshot(): GuideProgress {
    return { stepId: this.currentId(), finished: this.ended(), ...(this.outOfOrder().length && { outOfOrder: this.outOfOrder() }) };
  }

  movedByHandSince(ms: number): boolean {
    return this.lastManual > ms;
  }

  isBehind(saved: GuideProgress): boolean {
    if (!this.steps().some((s) => s.id === saved.stepId)) return false;
    // By what was done: a skipped step sends the guide back without losing anything.
    return [...this.doneIn(saved)].some((id) => !this.done().has(id)) || (!!saved.finished && !this.ended());
  }

  // Another character took over: its saved point, or the point of the campaign it is at.
  // No level = chosen by hand: the area on screen may still be the other one's.
  takeOver(saved: GuideProgress | null, level: number | null): void {
    const areaId = this.lastAreaId;
    this.unplaced = !saved?.stepId;
    this.lastManual = 0;
    this.leftForTown = null;
    this.sawAll = false;
    this.load(saved ?? { stepId: null });
    this.state.update((s) => (s.guide = this.snapshot()), true);
    if (!areaId || level == null) return;
    if (this.unplaced) {
      if (!this.place(areaId) && level >= ENDGAME_LEVEL) this.finishAll();
    } else if (this.cfg.config().guide.autoAdvance) this.sync(areaId, false, false);
  }

  // The step of this area, or the first one of its act. False when the area is in no act.
  private place(areaId: string): boolean {
    const act = this.data.actOf(areaId);
    const steps = this.steps();
    if (!act || !steps.length) return false;
    this.unplaced = false;
    if (act >= ENDGAME_ACT) this.finishAll();
    else {
      const k = steps.findIndex((s) => s.act === act && s.area === areaId);
      this.setEnded(false);
      this.setIndex(Math.max(0, k >= 0 ? k : steps.findIndex((s) => s.act === act)), false);
      this.sawAll = k === 0;
    }
    return true;
  }

  private finishAll(): void {
    this.unplaced = false;
    this.setIndex(this.steps().length - 1, false);
    this.setEnded(true);
  }

  next(manual = true): void {
    const cur = this.current();
    if (cur && this.hasNext()) {
      const { id } = this.steps()[this.index() + 1];
      if (this.done().has(id)) this.doneBefore.add(id);
      this.setIndex(this.index() + 1, manual, this.withDone(cur.id));
    } else if (cur) this.setEnded(true);
  }

  private setEnded(ended: boolean): void {
    if (this.ended() === ended && !!this.state.get().guide.finished === ended) return;
    this.ended.set(ended);
    this.state.update((s) => (s.guide.finished = ended), true);
  }

  prev(): void {
    if (!this.hasPrev()) return;
    this.setIndex(this.index() - 1, true, this.done());
  }

  goTo(id: string): void {
    const i = this.steps().findIndex((s) => s.id === id);
    if (i >= 0) this.setIndex(i, true);
  }

  goToAct(act: number): void {
    const first = this.steps().find((s) => s.act === act);
    if (first) this.goTo(first.id);
  }

  reset(): void {
    this.setIndex(0, true);
  }

  // What is done once this step is, with the way that led to it: the travel step before it, or the trip that left the town.
  private withDone(id: string): Set<string> {
    const done = new Set(this.done()).add(id);
    const steps = this.steps();
    for (let k = steps.length - 2; k >= 0; k--) {
      const s = steps[k];
      const end = this.data.isTown(s.area) ? steps.find((x, i) => i > k && x.act === s.act && x.target === s.area) : s.kind === 'travel' ? steps[k + 1] : undefined;
      if (end && done.has(end.id)) done.add(s.id);
    }
    return done;
  }

  // Without `done` (step picked by hand, another act or character), what comes before the step counts as done.
  private setIndex(i: number, manual: boolean, done?: ReadonlySet<string>): void {
    const step = this.steps()[i];
    if (!step) return;
    const all = this.data.allSteps();
    const at = all.findIndex((s) => s.id === step.id);
    if (!manual) this.doneBefore.clear();
    const outOfOrder = done ? all.filter((s, k) => s.act === step.act && (k !== at || this.doneBefore.has(s.id)) && k < at !== done.has(s.id)).map((s) => s.id) : [];
    if (manual) {
      this.lastManual = Date.now();
      this.sawAll = true;
    }
    this.unplaced = false;
    this.leftForTown = null;
    if (step.id !== this.current()?.id) this.setEnded(false);
    this.currentId.set(step.id);
    this.outOfOrder.set(outOfOrder);
    this.state.update((s) => (s.guide = { ...s.guide, stepId: step.id, outOfOrder }), true);
  }

  private onLevel(level: number): void {
    if (this.frozen || this.lastManual || !this.cfg.config().guide.autoAdvance) return;
    if (!this.finished() && leveledInMap(level, this.log)) this.finishAll();
  }

  private onArea(areaId: string, initial: boolean): void {
    const prevArea = this.lastAreaId;
    this.lastAreaId = areaId;
    // Respawn after death (up to 5 min later): does not count as entering the destination.
    if (!initial && this.respawnPending && Date.now() - this.respawnPending < 5 * 60 * 1000) {
      this.respawnPending = 0;
      return;
    }
    this.respawnPending = 0;
    // The log is also read again when a setting changes: only the first read may go back.
    const backward = this.allowBackward || (initial && !prevArea);
    // Kept through the hideout (no act) right after login: the first campaign area decides.
    if (this.data.actOf(areaId)) this.allowBackward = false;
    if (initial && this.log.missedAreas) this.sawAll = false;
    // Same area again (Respawn at checkpoint, reload): the player did not go anywhere.
    if (!initial && prevArea === areaId) return;
    if (this.frozen) return;
    if (this.unplaced && this.place(areaId)) return;
    if (!this.cfg.config().guide.autoAdvance) return;
    if (!initial && Date.now() - this.lastManual < MANUAL_GRACE_MS) return;
    this.sync(areaId, initial, backward);
  }

  private sync(areaId: string, initial: boolean, backward: boolean): void {
    const cur = this.current();
    if (!cur) return;
    // A finished campaign only starts over for a new character: towns, Trials and old acts are visits from the endgame.
    if (this.finished()) {
      if (backward && areaId === this.steps()[0]?.area) this.setIndex(0, false);
      return;
    }

    // At the last step's destination or past its act (no guide yet, or endgame town): campaign over.
    const reached = this.data.actOf(areaId);
    if (this.isLast() && (cur.target === areaId || (!!reached && reached > cur.act))) {
      this.setEnded(true);
      return;
    }
    // Endgame town with the guide in its last act: the rest was done without it. In an earlier act it is likely another character.
    const steps = this.steps();
    if (reached && reached >= ENDGAME_ACT && cur.act === steps[steps.length - 1].act) {
      this.finishAll();
      return;
    }

    if (this.leftForTown && reached && !this.data.isTown(areaId)) {
      const left = steps.findIndex((s) => s.id === this.leftForTown);
      this.leftForTown = null;
      if (steps[left]?.area === areaId) return this.setIndex(left, false, this.done());
    }

    const optional = (s: FlatStep) => !!s.side || !!s.tags?.includes('optional');
    const onFreeTrip = anyOrder(cur.area) || anyOrder(cur.target);
    // What the player jumps over is still to do, unless it may be a trip made out of sight.
    const known = !onFreeTrip || this.sawAll || this.outOfOrder().length > 0;
    // In town, only a trip that could be left for later, and while the player is still at them.
    const skipped = (done: ReadonlySet<string>) => steps.findIndex((s, k) => k < this.index() && s.area === areaId && !optional(s) && !done.has(s.id) && (!this.data.isTown(areaId) || (onFreeTrip && anyOrder(s.target))));

    // The app opened inside a side area: its step is the one being played.
    if (cur.target && cur.target === areaId && (!initial || steps[this.index() + 1]?.side)) {
      // Optional steps in other areas are passed over: the player went straight on with the main route.
      const done = this.withDone(cur.id);
      let k = skipped(done);
      if (k < 0) k = this.index() + 1;
      while (k < steps.length - 1 && (done.has(steps[k].id) || (steps[k].tags?.includes('optional') && steps[k].area !== areaId))) k++;
      if (steps[k].act !== cur.act) this.sawAll = true;
      this.setIndex(k, false, done);
      if (reached === cur.act && this.data.isTown(areaId) && cur.id !== CROSSED_AGAIN) this.leftForTown = cur.id;
      return;
    }

    // Backwards only on app open or after login, so a waypoint back to an earlier act does not undo progress.
    const act = this.data.actOf(areaId);
    if (act && act <= CAMPAIGN_ACTS && act !== cur.act && (act > cur.act || backward)) {
      let k = steps.findIndex((s) => s.act === act && s.area === areaId);
      if (k < 0) k = steps.findIndex((s) => s.act === act);
      if (k >= 0) this.setIndex(k, false);
      return;
    }
    // A step the lookahead jumped over: now the player went to do it.
    const back = cur.area === areaId || this.data.isTown(areaId) ? -1 : skipped(this.done());
    if (back >= 0) return this.setIndex(back, false, this.done());
    // Another character in the same act: if the area is unrelated to the current step, goes to its step.
    // The area a side one opens from is related: it is the way back.
    const wayBack = !!cur.side && steps[this.index() - 1]?.area === areaId;
    if (act && act === cur.act && backward && !wayBack && !this.data.isTown(areaId) && cur.area !== areaId && cur.target !== areaId) {
      const k = this.steps().findIndex((s) => s.act === act && s.area === areaId);
      // Another trip of those in any order: what is known to be missing stays so.
      if (k >= 0) return this.setIndex(k, false, k > this.index() && onFreeTrip && anyOrder(areaId) && known ? this.done() : undefined);
    }
    if (initial) return;

    // Skipped stages: look ahead for a step in this area (towns are ignored, the player returns to them all the time).
    if (this.data.isTown(areaId) || cur.area === areaId) return;
    const ahead = steps.slice(this.index() + 1).filter((s) => !this.done().has(s.id));
    const n = ahead.slice(0, anyOrder(areaId) && onFreeTrip ? steps.length : SYNC_LOOKAHEAD).findIndex((s) => s.area === areaId);
    if (n < 0) return;
    // Nothing but towns and side areas in between: the current step is over, and not one more to come back to.
    const over = ahead.slice(0, n).every((s) => optional(s) || this.data.isTown(s.area));
    const to = steps.indexOf(ahead[n]);
    this.setIndex(to, false, over ? this.withDone(cur.id) : known ? this.done() : new Set([...this.done(), ...steps.slice(0, to).map((s) => s.id)]));
  }
}
