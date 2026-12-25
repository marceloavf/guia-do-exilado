import { Injectable, inject } from '@angular/core';
import type { CharacterFacts, PobReply } from '../background/bridge';
import { PobService } from '../background/pob.service';

type Reply = PobReply<CharacterFacts> | null;

// The last numbers read from PoB2: opening the page again does not calculate the same character again.
@Injectable({ providedIn: 'root' })
export class CheckupService {
  private readonly pob = inject(PobService);
  private last: { key: string; reply: Promise<Reply> } | null = null;

  // quiet = came with the page, so it never opens the question about the PoB2 folder. A failure is not kept: the folder may have
  // been confirmed, or PoB2 be fine again.
  async facts(key: string, quiet: boolean): Promise<Reply> {
    const known = this.last?.key === key ? await this.last.reply : null;
    if (known?.ok) return known;
    const reply = this.pob.characterFacts(quiet).catch(() => null);
    this.last = { key, reply };
    return reply;
  }
}
