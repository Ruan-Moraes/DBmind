import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DatabaseConnectionStore } from '../../../entities/database-connection/model/connection.store';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
    <header class="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white/90 px-6 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
      <!-- Active Section Title -->
      <div>
        <h1 class="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          {{ activeTitleKey() | t }}
        </h1>
        <p class="hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
          {{ activeSubtitleKey() | t }}
        </p>
      </div>

      <!-- Database Context Selector (Combobox / Dropdown) -->
      <div class="relative flex items-center gap-3">
        <!-- Connection Status Indicator -->
        <div class="hidden items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 md:flex">
          <span
            class="h-2 w-2 rounded-full"
            [ngClass]="store.selectedConnection() ? 'bg-emerald-500' : 'bg-slate-400'"
          ></span>
          <span>
            {{ (store.selectedConnection() ? 'topbar.statusConnected' : 'topbar.statusOffline') | t }}
          </span>
        </div>

        <!-- Dropdown Trigger -->
        <div class="relative" (click)="$event.stopPropagation()">
          <button
            type="button"
            (click)="isDropdownOpen.set(!isDropdownOpen())"
            class="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-left text-xs transition hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-indigo-500/60"
          >
            @if (store.selectedConnection(); as activeConn) {
              <span
                class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-bold"
                [ngClass]="
                  activeConn.databaseType === 'POSTGRES'
                    ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                "
              >
                {{ activeConn.databaseType === 'POSTGRES' ? 'PG' : 'MS' }}
              </span>
              <div class="min-w-[140px]">
                <div class="font-semibold text-slate-900 dark:text-slate-100">
                  {{ activeConn.name }}
                </div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400">
                  {{ activeConn.databaseName }} • {{ activeConn.databaseType === 'POSTGRES' ? 'PostgreSQL' : 'SQL Server' }}
                </div>
              </div>
            } @else {
              <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-200 text-xs dark:bg-slate-800">
                🗄️
              </span>
              <div class="min-w-[140px]">
                <div class="font-semibold text-slate-700 dark:text-slate-300">
                  {{ 'topbar.noDatabaseSelected' | t }}
                </div>
                <div class="text-[11px] text-slate-500">
                  {{ 'topbar.switchDatabase' | t }}
                </div>
              </div>
            }

            <svg
              class="h-4 w-4 text-slate-400 transition-transform"
              [class.rotate-180]="isDropdownOpen()"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          <!-- Dropdown Menu -->
          @if (isDropdownOpen()) {
            <div class="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
              <div class="border-b border-slate-100 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:border-slate-800">
                {{ 'topbar.activeDatabase' | t }}
              </div>

              <div class="max-h-64 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/60">
                @for (conn of store.connections(); track conn.id) {
                  <button
                    type="button"
                    (click)="selectContext(conn.id)"
                    class="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    [ngClass]="
                      store.selectedConnectionId() === conn.id
                        ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                        : ''
                    "
                  >
                    <div class="flex items-center gap-2.5">
                      <span
                        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-bold"
                        [ngClass]="
                          conn.databaseType === 'POSTGRES'
                            ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        "
                      >
                        {{ conn.databaseType === 'POSTGRES' ? 'PG' : 'MS' }}
                      </span>
                      <div>
                        <div class="font-semibold text-slate-900 dark:text-slate-100">
                          {{ conn.name }}
                        </div>
                        <div class="text-[11px] text-slate-500 dark:text-slate-400">
                          {{ conn.databaseName }} • {{ conn.maskedHost }}
                        </div>
                      </div>
                    </div>

                    @if (store.selectedConnectionId() === conn.id) {
                      <span class="h-2 w-2 rounded-full bg-indigo-500"></span>
                    }
                  </button>
                } @empty {
                  <div class="px-4 py-4 text-center text-xs text-slate-500">
                    {{ 'connections.emptyTitle' | t }}
                  </div>
                }
              </div>

              <div class="border-t border-slate-100 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
                <button
                  type="button"
                  (click)="openNewConnection()"
                  class="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
                >
                  {{ 'topbar.newConnection' | t }}
                </button>
              </div>
            </div>
          }
        </div>
      </div>
    </header>
  `,
})
export class TopbarComponent {
  readonly store = inject(DatabaseConnectionStore);
  readonly isDropdownOpen = signal(false);

  readonly activeTitleKey = computed(() => {
    switch (this.store.activeTab()) {
      case 'connections':
        return 'sidebar.connections';
      case 'schema-explorer':
        return 'sidebar.schema';
      case 'ai-insights':
        return 'sidebar.insights';
      case 'sql-console':
        return 'sidebar.console';
    }
  });

  readonly activeSubtitleKey = computed(() => {
    switch (this.store.activeTab()) {
      case 'connections':
        return 'sidebar.connections.desc';
      case 'schema-explorer':
        return 'sidebar.schema.desc';
      case 'ai-insights':
        return 'sidebar.insights.desc';
      case 'sql-console':
        return 'sidebar.console.desc';
    }
  });

  @HostListener('document:click')
  closeDropdown(): void {
    if (this.isDropdownOpen()) {
      this.isDropdownOpen.set(false);
    }
  }

  selectContext(connectionId: string): void {
    this.store.selectConnection(connectionId);
    this.isDropdownOpen.set(false);
  }

  openNewConnection(): void {
    this.isDropdownOpen.set(false);
    this.store.isConnectionModalOpen.set(true);
  }
}
