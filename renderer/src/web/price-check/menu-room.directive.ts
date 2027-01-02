import { AfterViewInit, Directive, ElementRef, OnDestroy, inject } from '@angular/core';

const GAP = 10;

// The window is only as tall as its content: with few results a list opened near the end would be cut.
@Directive({ selector: '[appMenuRoom]' })
export class MenuRoomDirective implements AfterViewInit, OnDestroy {
  private readonly menu = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private body: HTMLElement | null = null;

  ngAfterViewInit(): void {
    this.body = this.menu.closest('.body');
    if (!this.body) return;
    const missing = this.menu.getBoundingClientRect().bottom + GAP - this.body.getBoundingClientRect().bottom;
    // A minimum above the maximum would push the window past the screen.
    const most = parseFloat(getComputedStyle(this.body).maxHeight) || Infinity;
    if (missing > 0) this.body.style.minHeight = `${Math.min(most, this.body.offsetHeight + missing)}px`;
  }

  ngOnDestroy(): void {
    if (this.body) this.body.style.minHeight = '';
  }
}
