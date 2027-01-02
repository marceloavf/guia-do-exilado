import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, input, output, signal } from '@angular/core';
import type { ContentBlock } from '../background/bridge';
import { TPipe } from '../i18n/i18n';
import { GuideBlocksComponent } from '../guides/guide-blocks.component';
import { IconComponent } from '../ui/icon.component';
import { BLOCK_ICON } from './content-blocks';
import { IMAGE_TYPES, IMAGE_WIDTH, type ImageProblem, prepareImage, type PreparedImage } from './image-tools';

const CALLOUTS = ['good', 'info', 'warn', 'bad'] as const;
const MAX_COLS = 4;
const MAX_LINKS = 6;
const ARM_MS = 4000;

const filled = (v: unknown): boolean => (typeof v === 'string' ? !!v.trim() : !!v && typeof v === 'object' && Object.values(v).some(filled));

@Component({
  selector: 'app-block-editor',
  imports: [TPipe, IconComponent, GuideBlocksComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './forms.scss',
  templateUrl: './block-editor.component.html',
  styles: `
    :host {
      height: auto;
    }
    .blk {
      display: grid;
      grid-template-columns: 6.4rem minmax(0, 1fr) auto;
      gap: 10px;
      align-items: start;
      padding: 10px;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: var(--zebra);
      &.bad {
        border-color: var(--warn);
      }
      > small {
        display: flex;
        align-items: center;
        gap: 7px;
        padding-top: 10px;
        color: var(--copper-2);
        font-size: var(--fs-xs);
        font-weight: 600;
      }
    }
    .in {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }
    textarea {
      field-sizing: content;
      min-height: 2.75rem;
      max-height: 40vh;
    }
    .cells {
      display: grid;
      gap: 6px;
      input.top {
        background: rgba(201, 138, 82, 0.12);
        font-weight: 600;
      }
    }
    .in input.sub {
      color: var(--copper-2);
      font: 600 var(--fs-md) / 1.4 var(--font-title);
    }
    .in input.mono {
      font-family: var(--font-mono, monospace);
    }
    // The colors the reader will see.
    .chip.on.good {
      border-color: #3d6b50;
      background: #14201a;
      color: #a9dbb7;
    }
    .chip.on.info {
      border-color: #43597a;
      background: #14181f;
      color: #a9c3e4;
    }
    .chip.on.warn {
      border-color: #7a602f;
      background: #231c10;
      color: #e6c690;
    }
    .chip.on.bad {
      border-color: #7a4a3d;
      background: #261814;
      color: #e8aa97;
    }
    .drop {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border: 1px dashed var(--line-2);
      border-radius: 10px;
      color: var(--muted);
      font-size: var(--fs-xs);
      img {
        max-width: 100%;
        max-height: 190px;
        border-radius: 8px;
      }
      input {
        display: none;
      }
    }
  `,
})
export class BlockEditorComponent {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly alive = inject(DestroyRef);
  readonly block = input.required<ContentBlock>();
  readonly images = input<Record<string, string>>({});
  readonly bad = input(false);
  readonly first = input(false);
  // Not "change": the browser's own event of that name bubbles up from the fields and would arrive here too.
  readonly edited = output<ContentBlock>();
  readonly image = output<PreparedImage>();
  // For an image that gets ready after the person opened another chapter: this block is not on the screen any more.
  readonly late = input<(block: ContentBlock, image: PreparedImage) => void>();
  readonly up = output<void>();
  readonly remove = output<void>();
  protected readonly callouts = CALLOUTS;
  protected readonly maxCols = MAX_COLS;
  protected readonly maxLinks = MAX_LINKS;
  protected readonly working = signal(false);
  protected readonly failed = signal<ImageProblem | ''>('');
  protected readonly imageTypes = IMAGE_TYPES.join(',');
  protected readonly icons = BLOCK_ICON;
  protected readonly armed = signal('');
  private timer: ReturnType<typeof setTimeout> | null = null;

  protected set(change: object): void {
    this.edited.emit({ ...this.block(), ...change } as ContentBlock);
  }

  // The caption also describes the picture, unless the picture has a description of its own.
  protected caption(b: Extract<ContentBlock, { t: 'image' }>, caption: string): void {
    const follows = !b.alt || b.alt === (b.caption ?? '').slice(0, 160);
    this.set({ caption, ...(follows && { alt: caption.slice(0, 160) }) });
  }

  // Bold around the selected words.
  protected bold(): void {
    const area = this.el.nativeElement.querySelector('textarea');
    if (!area) return;
    const { selectionStart: a, selectionEnd: b, value } = area;
    if (a === b) return area.focus();
    const text = `${value.slice(0, a)}**${value.slice(a, b).trim()}**${/\s$/.test(value.slice(a, b)) ? ' ' : ''}${value.slice(b)}`;
    area.value = text;
    this.set({ text });
    area.focus();
  }

  protected cell(t: Extract<ContentBlock, { t: 'table' }>, row: number, col: number, value: string): void {
    const put = (r: string[]): string[] => r.map((c, i) => (i === col ? value : c));
    this.set(row < 0 ? { head: put(t.head) } : { rows: t.rows.map((r, i) => (i === row ? put(r) : r)) });
  }

  protected addRow(t: Extract<ContentBlock, { t: 'table' }>): void {
    this.set({ rows: [...t.rows, t.head.map(() => '')] });
  }

  protected dropRow(t: Extract<ContentBlock, { t: 'table' }>): void {
    if (this.sure('row', t.rows.at(-1))) this.set({ rows: t.rows.slice(0, -1) });
  }

  protected addCol(t: Extract<ContentBlock, { t: 'table' }>): void {
    this.set({ head: [...t.head, ''], rows: t.rows.map((r) => [...r, '']) });
  }

  protected dropCol(t: Extract<ContentBlock, { t: 'table' }>): void {
    if (this.sure('col', [t.head.at(-1), ...t.rows.map((r) => r.at(-1))])) this.set({ head: t.head.slice(0, -1), rows: t.rows.map((r) => r.slice(0, -1)) });
  }

  protected link(l: Extract<ContentBlock, { t: 'links' }>, i: number, change: object): void {
    this.set({ items: l.items.map((x, j) => (j === i ? { ...x, ...change } : x)) });
  }

  protected addLink(l: Extract<ContentBlock, { t: 'links' }>): void {
    this.set({ items: [...l.items, { label: '', url: '' }] });
  }

  protected dropLink(l: Extract<ContentBlock, { t: 'links' }>, i: number): void {
    if (this.sure('link', l.items[i])) this.set({ items: l.items.filter((_, j) => j !== i) });
  }

  protected drop(): void {
    if (this.sure('block', { ...this.block(), t: '', kind: '' })) this.remove.emit();
  }

  // With something written in it, the first click asks "Sure?".
  private sure(what: string, content: unknown): boolean {
    if (this.timer) clearTimeout(this.timer);
    const go = this.armed() === what || !filled(content);
    this.armed.set(go ? '' : what);
    if (!go) this.timer = setTimeout(() => this.armed.set(''), ARM_MS);
    return go;
  }

  protected onDrop(ev: DragEvent): void {
    ev.preventDefault();
    void this.pick(ev.dataTransfer?.files[0]);
  }

  protected onPaste(ev: ClipboardEvent): void {
    const file = [...(ev.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    ev.preventDefault();
    void this.pick(file);
  }

  protected async pick(file: File | undefined): Promise<void> {
    if (!file) return;
    this.working.set(true);
    this.failed.set('');
    const ready = await prepareImage(file, IMAGE_WIDTH).catch(() => 'failed' as const);
    if (this.alive.destroyed) {
      if (typeof ready !== 'string') this.late()?.(this.block(), ready);
      return;
    }
    this.working.set(false);
    if (typeof ready === 'string') return this.failed.set(ready);
    this.image.emit(ready);
    this.set({ src: ready.hash });
  }
}
