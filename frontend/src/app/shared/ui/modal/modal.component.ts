import { Component, EventEmitter, HostListener, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

/**
 * Standardized Modal Component (Design System)
 * Ensures uniform header, spacing, backdrop blur, keyboard accessibility (ESC),
 * and action footer across all modals in DBMind.
 */
@Component({
  selector: 'app-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (isOpen) {
      <div
        class="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
        role="dialog"
        aria-modal="true"
      >
        <!-- Backdrop -->
        <div
          class="fixed inset-0 bg-slate-950/60 backdrop-blur-sm transition-opacity"
          (click)="onBackdropClick()"
        ></div>

        <!-- Modal Surface -->
        <div
          class="relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl transition-all dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
          [ngClass]="maxWidthClass"
        >
          <!-- Standardized Header -->
          <div class="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div class="flex items-start gap-3">
              @if (icon) {
                <div class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
                  <span class="text-base">{{ icon }}</span>
                </div>
              }
              <div>
                <h2 class="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  {{ title }}
                </h2>
                @if (subtitle) {
                  <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {{ subtitle }}
                  </p>
                }
              </div>
            </div>

            <button
              type="button"
              (click)="close.emit()"
              class="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Close modal"
            >
              <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <!-- Standardized Scrollable Body -->
          <div class="flex-1 overflow-y-auto px-6 py-5">
            <ng-content></ng-content>
          </div>

          <!-- Standardized Footer Slot -->
          <div class="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <ng-content select="[modal-footer]"></ng-content>
          </div>
        </div>
      </div>
    }
  `,
})
export class ModalComponent {
  @Input() isOpen = false;
  @Input() title = '';
  @Input() subtitle = '';
  @Input() icon = '';
  @Input() size: 'md' | 'lg' | 'xl' | '2xl' = 'lg';
  @Output() close = new EventEmitter<void>();

  get maxWidthClass(): string {
    switch (this.size) {
      case 'md':
        return 'max-w-lg';
      case 'xl':
        return 'max-w-3xl';
      case '2xl':
        return 'max-w-4xl';
      default:
        return 'max-w-2xl';
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.isOpen) {
      this.close.emit();
    }
  }

  onBackdropClick(): void {
    this.close.emit();
  }
}
