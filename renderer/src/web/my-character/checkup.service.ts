import { Injectable, computed, inject, signal } from '@angular/core';
import type { CharacterFacts, PobReply } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { PobService } from '../background/pob.service';
import type { CheckupLine } from './checkup';

type Reply = PobReply<CharacterFacts> | null;

interface Read {
  // Which character, with which sets: everything that changes the numbers, but for the day it was read.
  who: string;
  pastedAt: number;
  facts: CharacterFacts;
}

// The last numbers read from PoB2: opening the page again does not calculate the same character again.
@Injectable({ providedIn: 'root' })
export class CheckupService {
  private readonly pob = inject(PobService);
  private readonly cfg = inject(ConfigService);
  private last: { key: string; reply: Promise<Reply> } | null = null;

  // What PoB2 read last, kept through a failure.
  readonly good = signal<Read | null>(null);
  // The reading before it, when it is the same character on another day.
  readonly before = signal<CharacterFacts | null>(null);

  // The line whose button the player pressed: the screen it opened says why. Another character clears it.
  private readonly sent = signal<{ line: CheckupLine; pastedAt: number } | null>(null);
  private readonly pastedAt = computed(() => this.cfg.config().character?.pastedAt ?? 0);
  // The campaign bonuses the code does not list are in the numbers here, and not in the ones of the Upgrader.
  readonly lent = computed(() => this.good()?.pastedAt === this.pastedAt() && this.good()!.facts.quests === 'lent');
  readonly errand = computed(() => (this.sent()?.pastedAt === this.pastedAt() ? this.sent()!.line : null));

  setErrand(line: CheckupLine | null): void {
    this.sent.set(line && { line, pastedAt: this.pastedAt() });
  }

  // quiet = came with the page, so it never opens the question about the PoB2 folder. A failure is not kept: the folder may have
  // been confirmed, or PoB2 be fine again.
  async facts(who: string, pastedAt: number, quiet: boolean): Promise<Reply> {
    const key = `${pastedAt} ${who}`;
    const known = this.last?.key === key ? await this.last.reply : null;
    if (known?.ok) return known;
    const reply = this.pob.characterFacts(quiet).catch(() => null);
    this.last = { key, reply };
    const read = await reply;
    // A newer request was made meanwhile: this one is not the last reading.
    if (read?.ok && this.last.reply === reply) this.keep({ who, pastedAt, facts: read.data });
    return read;
  }

  private keep(read: Read): void {
    const was = this.good();
    this.before.set(was?.who === read.who && read.facts.level >= was.facts.level ? was.facts : null);
    this.good.set(read);
  }
}
