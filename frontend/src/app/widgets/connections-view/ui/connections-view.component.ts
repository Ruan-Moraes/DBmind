import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DatabaseConnectionStore } from '../../../entities/database-connection/model/connection.store';
import { ConnectionResponse } from '../../../shared/api/dbmind-api.models';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { ModalComponent } from '../../../shared/ui/modal/modal.component';

@Component({
  selector: 'app-connections-view',
  standalone: true,
  imports: [CommonModule, TranslatePipe, ModalComponent],
  template: `
    <div class="space-y-6">
      <!-- Section Header + Add Connection Action -->
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {{ 'connections.title' | t }}
          </h2>
          <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {{ 'connections.subtitle' | t }}
          </p>
        </div>

        <button
          type="button"
          (click)="store.isConnectionModalOpen.set(true)"
          class="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
        >
          <span>+</span>
          <span>{{ 'connections.addBtn' | t }}</span>
        </button>
      </div>

      <!-- Connections Grid -->
      @if (store.connections().length > 0) {
        <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          @for (conn of store.connections(); track conn.id) {
            <div
              class="flex flex-col justify-between rounded-2xl border p-5 transition"
              [ngClass]="
                store.selectedConnectionId() === conn.id
                  ? 'border-indigo-500 bg-indigo-50/40 shadow-sm dark:border-indigo-500 dark:bg-indigo-950/20'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
              "
            >
              <div>
                <div class="flex items-start justify-between gap-3">
                  <div class="flex items-center gap-3">
                    <span
                      class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold"
                      [ngClass]="
                        conn.databaseType === 'POSTGRES'
                          ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                          : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      "
                    >
                      {{ conn.databaseType === 'POSTGRES' ? 'PG' : 'MS' }}
                    </span>
                    <div>
                      <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {{ conn.name }}
                      </h3>
                      <span class="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {{ conn.databaseType === 'POSTGRES' ? 'PostgreSQL' : 'Microsoft SQL Server' }}
                      </span>
                    </div>
                  </div>

                  <div class="flex items-center gap-1.5">
                    @if (store.selectedConnectionId() === conn.id) {
                      <span class="rounded-full border border-emerald-500/40 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        {{ 'connections.activeBadge' | t }}
                      </span>
                    }

                    <!-- Delete Database Connection Button -->
                    <button
                      type="button"
                      (click)="connectionToDelete.set(conn)"
                      class="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                      [title]="'connections.deleteBtn' | t"
                    >
                      <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                </div>

                <!-- Connection Metadata -->
                <div class="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs dark:border-slate-800/80 dark:bg-slate-950/60">
                  <div>
                    <div class="text-[10px] uppercase tracking-wider text-slate-400">
                      {{ 'connections.dbLabel' | t }}
                    </div>
                    <div class="mt-0.5 truncate font-mono font-medium text-slate-800 dark:text-slate-200">
                      {{ conn.databaseName }}
                    </div>
                  </div>
                  <div>
                    <div class="text-[10px] uppercase tracking-wider text-slate-400">
                      {{ 'connections.hostLabel' | t }}
                    </div>
                    <div class="mt-0.5 truncate font-mono font-medium text-slate-800 dark:text-slate-200">
                      {{ conn.maskedHost }}
                    </div>
                  </div>
                </div>
              </div>

              <!-- Card Footer Actions -->
              <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
                @if (store.selectedConnectionId() !== conn.id) {
                  <button
                    type="button"
                    (click)="store.selectConnection(conn.id)"
                    class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {{ 'connections.setActiveBtn' | t }}
                  </button>
                } @else {
                  <span class="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                    ● {{ 'topbar.statusConnected' | t }}
                  </span>
                }

                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    (click)="openSchema(conn.id)"
                    class="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {{ 'connections.exploreSchemaBtn' | t }}
                  </button>
                  <button
                    type="button"
                    (click)="openConsole(conn.id)"
                    class="rounded-xl bg-indigo-600/10 px-2.5 py-1.5 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-600/20 dark:bg-indigo-500/15 dark:text-indigo-300"
                  >
                    {{ 'connections.openConsoleBtn' | t }}
                  </button>
                </div>
              </div>
            </div>
          }
        </div>
      } @else {
        <!-- Empty State -->
        <div class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900/50">
          <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-2xl">
            🔌
          </div>
          <h3 class="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {{ 'connections.emptyTitle' | t }}
          </h3>
          <p class="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            {{ 'connections.emptyDesc' | t }}
          </p>
          <button
            type="button"
            (click)="store.isConnectionModalOpen.set(true)"
            class="mt-5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
          >
            + {{ 'connections.addBtn' | t }}
          </button>
        </div>
      }

      <!-- Standardized Confirmation Modal to Delete Database Connection -->
      <app-modal
        [isOpen]="connectionToDelete() !== null"
        [title]="'connections.deleteModalTitle' | t"
        [subtitle]="'connections.deleteModalSubtitle' | t"
        icon="🗑️"
        size="md"
        (close)="connectionToDelete.set(null)"
      >
        @if (connectionToDelete(); as target) {
          <div class="rounded-xl border border-rose-500/30 bg-rose-50/70 p-4 text-xs text-slate-700 dark:bg-rose-950/30 dark:text-slate-200">
            {{ 'connections.deleteConfirmText' | t }}
            <strong class="font-semibold text-slate-900 dark:text-white">"{{ target.name }}"</strong>
            ({{ target.databaseName }} • {{ target.maskedHost }})?
          </div>
        }

        <ng-container modal-footer>
          <button
            type="button"
            (click)="connectionToDelete.set(null)"
            class="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {{ 'connModal.cancelBtn' | t }}
          </button>

          <button
            type="button"
            (click)="confirmDeleteConnection()"
            class="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
          >
            {{ 'connections.deleteConfirmBtn' | t }}
          </button>
        </ng-container>
      </app-modal>
    </div>
  `,
})
export class ConnectionsViewComponent {
  readonly store = inject(DatabaseConnectionStore);
  readonly connectionToDelete = signal<ConnectionResponse | null>(null);

  openSchema(connectionId: string): void {
    this.store.selectConnection(connectionId);
    this.store.activeTab.set('schema-explorer');
  }

  openConsole(connectionId: string): void {
    this.store.selectConnection(connectionId);
    this.store.activeTab.set('sql-console');
  }

  confirmDeleteConnection(): void {
    const target = this.connectionToDelete();
    if (!target) return;
    this.store.deleteConnection(target.id);
    this.connectionToDelete.set(null);
  }
}
