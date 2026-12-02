import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  DatabaseConnectionStore,
  ParsedSchemaGroup,
  ParsedTableNode,
} from '../../../entities/database-connection/model/connection.store';
import {
  ColumnSemanticInsightDto,
  TableSemanticInsightDto,
} from '../../../shared/api/dbmind-api.models';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';

export interface SearchMatchJumpItem {
  kind: 'TABLE' | 'COLUMN' | 'INDEX';
  label: string;
  subLabel: string;
  table: ParsedTableNode;
  highlightMember?: string;
}

@Component({
  selector: 'app-schema-explorer',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
    @if (!store.selectedConnection()) {
      <div class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900/50">
        <div class="text-2xl">🗂️</div>
        <p class="mt-3 text-xs text-slate-500 dark:text-slate-400">
          {{ 'schema.noActiveDb' | t }}
        </p>
      </div>
    } @else {
      <div
        class="transition-all"
        [ngClass]="
          isFullscreen()
            ? 'fixed inset-0 z-50 flex flex-col bg-slate-50 p-4 dark:bg-slate-950'
            : ''
        "
      >
        <!-- Top Search & View Controls Bar -->
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <!-- Search Input by Table, Column, or Index -->
          <div class="relative min-w-[260px] flex-1">
            <div class="flex items-center gap-2">
              <span class="text-sm text-slate-400">🔍</span>
              <input
                type="text"
                [placeholder]="'schema.searchPlaceholder' | t"
                [value]="searchTerm()"
                (input)="searchTerm.set($any($event.target).value)"
                class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              @if (searchTerm()) {
                <button
                  type="button"
                  (click)="clearSearch()"
                  class="rounded-lg px-2 py-1 text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  ✕
                </button>
              }
            </div>

            <!-- Quick Jump Matches Pills -->
            @if (quickJumpMatches().length > 0) {
              <div class="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                <span class="mr-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {{ 'schema.quickMatches' | t }}:
                </span>
                @for (match of quickJumpMatches(); track match.kind + ':' + match.label + ':' + match.subLabel) {
                  <button
                    type="button"
                    (click)="focusOnMatch(match)"
                    class="flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-medium text-indigo-900 transition hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
                  >
                    <span class="font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400">
                      {{ match.kind === 'TABLE' ? '⊞ TAB' : match.kind === 'INDEX' ? '⚡ IDX' : '• COL' }}
                    </span>
                    <span class="font-mono font-semibold">{{ match.label }}</span>
                    <span class="text-[10px] opacity-70">({{ match.subLabel }})</span>
                  </button>
                }
              </div>
            }
          </div>

          <!-- Right Actions: Batch Status + View Mode Switcher + Manual Refresh + Fullscreen -->
          <div class="flex flex-wrap items-center gap-2">
            @if (store.isRefreshingCatalogBatches()) {
              <span class="flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                <span class="h-2 w-2 animate-ping rounded-full bg-indigo-500"></span>
                <span>
                  {{ 'schema.batchProgress' | t }} {{ store.currentBatchIndex() }}/{{ store.totalBatchesCount() }}
                </span>
              </span>
            } @else {
              @if (store.semanticCatalog(); as cat) {
                <span class="hidden items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 xl:flex dark:bg-emerald-950/30 dark:text-emerald-300">
                  <span>✅ {{ 'schema.catalogSavedBadge' | t }}</span>
                  <span class="opacity-70">({{ cat.batchCountProcessed }} lotes)</span>
                </span>
              }
            }

            <!-- Diagram vs Details Switcher -->
            <div class="flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                (click)="viewMode.set('diagram')"
                class="rounded-lg px-3 py-1.5 text-xs font-semibold transition"
                [ngClass]="
                  viewMode() === 'diagram'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                "
              >
                🗺️ {{ 'schema.viewDiagram' | t }}
              </button>
              <button
                type="button"
                (click)="viewMode.set('inspector')"
                class="rounded-lg px-3 py-1.5 text-xs font-semibold transition"
                [ngClass]="
                  viewMode() === 'inspector'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                "
              >
                📋 {{ 'schema.viewInspector' | t }}
              </button>
            </div>

            <!-- Manual Refresh & Batched AI Mapping Button -->
            <button
              type="button"
              (click)="store.refreshSchemaAndSemanticCatalogManually()"
              [disabled]="store.isLoadingSchema() || store.isRefreshingCatalogBatches()"
              class="rounded-xl border border-indigo-500/40 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
            >
              ↻ {{ 'schema.refreshBtn' | t }}
            </button>

            <!-- Fullscreen Toggle Button -->
            <button
              type="button"
              (click)="isFullscreen.set(!isFullscreen())"
              class="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
            >
              <span>{{ isFullscreen() ? '🗗' : '⛶' }}</span>
              <span>{{ (isFullscreen() ? 'schema.fullscreenExit' : 'schema.fullscreenEnter') | t }}</span>
            </button>
          </div>
        </div>

        <!-- INTERACTIVE SEMANTIC TOOLTIP / POPOVER BAR (When a Table or Column is clicked) -->
        @if (activeColumnTooltip(); as colTip) {
          <div class="mb-4 rounded-2xl border border-indigo-500/50 bg-white p-4 shadow-lg dark:bg-slate-900">
            <div class="flex items-start justify-between gap-4 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div class="flex items-center gap-2.5">
                <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-base">
                  🔹
                </span>
                <div>
                  <div class="flex items-center gap-2">
                    <span class="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                      {{ colTip.table.schema }}.{{ colTip.table.name }}
                    </span>
                    <span class="text-slate-400">→</span>
                    <span class="font-mono text-sm font-bold text-slate-900 dark:text-white">
                      {{ colTip.insight.columnName }}
                    </span>
                    <span class="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {{ colTip.insight.dataType }}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                (click)="activeColumnTooltip.set(null)"
                class="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            <div class="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-12">
              <!-- Why this column exists -->
              <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-950/60">
                <div class="mb-1.5 font-semibold text-indigo-600 dark:text-indigo-400">
                  ❓ {{ 'schema.colWhyTitle' | t }}
                </div>
                <p class="leading-relaxed text-slate-700 dark:text-slate-300">
                  {{ colTip.insight.whyItExists }}
                </p>
              </div>

              <!-- Possible Queries on this Column -->
              <div class="space-y-2 lg:col-span-7">
                <div class="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  ⚡ {{ 'schema.colQueriesTitle' | t }}
                </div>
                <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  @for (q of colTip.insight.suggestedQueries; track q.title) {
                    <div class="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-950 p-3 text-xs dark:border-slate-800">
                      <div>
                        <div class="font-sans text-[11px] font-semibold text-slate-200">
                          {{ q.title }}
                        </div>
                        <pre class="mt-1.5 overflow-x-auto font-mono text-[10px] text-emerald-300">{{ q.sqlScript }}</pre>
                      </div>
                      <button
                        type="button"
                        (click)="store.openSqlInConsole(q.sqlScript)"
                        class="mt-2.5 w-full rounded-lg bg-indigo-600 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
                      >
                        {{ 'schema.runSuggestedQuery' | t }}
                      </button>
                    </div>
                  }
                </div>
              </div>
            </div>
          </div>
        } @else {
          @if (activeTableTooltip(); as tabTip) {
            <div class="mb-4 rounded-2xl border border-indigo-500/50 bg-white p-4 shadow-lg dark:bg-slate-900">
              <div class="flex items-start justify-between gap-4 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div class="flex items-center gap-2.5">
                  <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-base">
                    💡
                  </span>
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="rounded bg-indigo-500/10 px-2 py-0.5 font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                        {{ tabTip.schemaName }}
                      </span>
                      <span class="font-mono text-sm font-bold text-slate-900 dark:text-white">
                        {{ tabTip.tableName }}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  (click)="activeTableTooltip.set(null)"
                  class="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                >
                  ✕
                </button>
              </div>

              <div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                <!-- 1. Table Relationships -->
                <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <div class="mb-1.5 font-semibold text-sky-600 dark:text-sky-400">
                    🔗 {{ 'schema.tableRelTitle' | t }}
                  </div>
                  <p class="leading-relaxed text-slate-700 dark:text-slate-300">
                    {{ tabTip.relationshipsSummary }}
                  </p>
                </div>

                <!-- 2. How it is architected in the DB -->
                <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <div class="mb-1.5 font-semibold text-indigo-600 dark:text-indigo-400">
                    🏗️ {{ 'schema.tableArchTitle' | t }}
                  </div>
                  <p class="leading-relaxed text-slate-700 dark:text-slate-300">
                    {{ tabTip.architectureSummary }}
                  </p>
                </div>

                <!-- 3. Probable Business Purpose -->
                <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <div class="mb-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                    🎯 {{ 'schema.tablePurposeTitle' | t }}
                  </div>
                  <p class="leading-relaxed text-slate-700 dark:text-slate-300">
                    {{ tabTip.probablePurpose }}
                  </p>
                </div>
              </div>
            </div>
          }
        }

        <!-- Main Split Workspace: Left Tree + Right Visual Diagram / Inspector -->
        <div
          class="grid flex-1 grid-cols-1 gap-5 overflow-hidden lg:grid-cols-12"
          [ngClass]="isFullscreen() ? 'h-[calc(100vh-8rem)]' : 'h-[calc(100vh-13rem)]'"
        >
          <!-- LEFT PANEL: DataGrip-style Hierarchical Tree -->
          <div class="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white lg:col-span-4 xl:col-span-3 dark:border-slate-800 dark:bg-slate-900">
            <div class="flex-1 overflow-y-auto p-3 font-mono text-xs">
              @if (store.isLoadingSchema()) {
                <div class="p-6 text-center font-sans text-xs text-slate-500">
                  {{ 'schema.loading' | t }}
                </div>
              } @else {
                @if (store.selectedConnection(); as activeConn) {
                  <div class="select-none">
                    <!-- Root Database Node -->
                    <div class="flex items-center justify-between rounded-lg px-2 py-1.5 font-sans font-semibold text-slate-900 dark:text-slate-100">
                      <div class="flex items-center gap-2 truncate">
                        <span>🗄️</span>
                        <span class="truncate">{{ activeConn.databaseName }}</span>
                      </div>
                      <span class="rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                        {{ store.totalTablesCount() }} tab
                      </span>
                    </div>

                    <!-- Level 1: Schemas -->
                    <div class="ml-2.5 border-l border-slate-200 pl-2 dark:border-slate-800">
                      @for (schema of filteredSchemas(); track schema.schemaName) {
                        <div class="mt-1">
                          <button
                            type="button"
                            (click)="toggleNode('schema:' + schema.schemaName)"
                            class="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left font-sans font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60"
                          >
                            <span class="text-[10px] opacity-60">
                              {{ isExpanded('schema:' + schema.schemaName, true) ? '▼' : '▶' }}
                            </span>
                            <span>📁</span>
                            <span>{{ schema.schemaName }}</span>
                          </button>

                          @if (isExpanded('schema:' + schema.schemaName, true)) {
                            <div class="ml-2.5 border-l border-slate-200 pl-2 dark:border-slate-800">
                              <!-- Level 2: Tables Folder -->
                              <div class="mt-0.5">
                                <button
                                  type="button"
                                  (click)="toggleNode('tables:' + schema.schemaName)"
                                  class="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left font-sans text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60"
                                >
                                  <div class="flex items-center gap-1.5">
                                    <span class="text-[10px] opacity-60">
                                      {{ isExpanded('tables:' + schema.schemaName, true) ? '▼' : '▶' }}
                                    </span>
                                    <span>{{ 'schema.tablesFolder' | t }}</span>
                                  </div>
                                  <span class="rounded bg-slate-100 px-1.5 py-0.2 font-mono text-[10px] dark:bg-slate-800">
                                    {{ schema.tables.length }}
                                  </span>
                                </button>

                                @if (isExpanded('tables:' + schema.schemaName, true)) {
                                  <div class="ml-2 border-l border-slate-200 pl-2 dark:border-slate-800">
                                    @for (table of schema.tables; track table.fullName) {
                                      <div class="mt-0.5">
                                        <div
                                          class="flex items-center justify-between rounded-lg px-2 py-1 transition"
                                          [ngClass]="
                                            selectedTable()?.fullName === table.fullName
                                              ? 'bg-indigo-600 text-white'
                                              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800/70'
                                          "
                                        >
                                          <button
                                            type="button"
                                            (click)="selectAndExplainTable(table)"
                                            class="flex flex-1 items-center gap-1.5 truncate text-left"
                                          >
                                            <span class="text-[10px] opacity-70">
                                              {{ isExpanded('table:' + table.fullName, false) ? '▼' : '▶' }}
                                            </span>
                                            <span>⊞</span>
                                            <span class="truncate font-medium">{{ table.name }}</span>
                                          </button>
                                          <span class="ml-2 text-[10px] opacity-70">
                                            {{ table.columns.length }}
                                          </span>
                                        </div>

                                        <!-- Level 3: Columns & Indexes inside Table -->
                                        @if (isExpanded('table:' + table.fullName, false)) {
                                          <div class="ml-3 border-l border-slate-200 pl-2 py-1 space-y-1 dark:border-slate-800">
                                            <div class="text-[10px] font-sans font-semibold uppercase tracking-wider text-slate-400">
                                              {{ 'schema.columnsFolder' | t }} ({{ table.columns.length }})
                                            </div>
                                            @for (col of table.columns; track col.name) {
                                              <button
                                                type="button"
                                                (click)="openColumnSemanticTooltip(table, col.name)"
                                                class="flex w-full items-center justify-between gap-2 rounded px-1.5 py-0.5 text-left text-[11px] text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-300 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                                              >
                                                <div class="flex items-center gap-1.5 truncate">
                                                  <span>
                                                    {{ col.isPrimaryKey ? '🔑' : col.foreignKeyTarget ? '🔗' : '•' }}
                                                  </span>
                                                  <span class="truncate font-medium">{{ col.name }}</span>
                                                </div>
                                                <span class="shrink-0 text-[10px] text-slate-400">
                                                  {{ col.dataType }}
                                                </span>
                                              </button>
                                            }

                                            @if (table.indexes.length > 0) {
                                              <div class="pt-1 text-[10px] font-sans font-semibold uppercase tracking-wider text-slate-400">
                                                {{ 'schema.indexesFolder' | t }} ({{ table.indexes.length }})
                                              </div>
                                              @for (idx of table.indexes; track idx.name) {
                                                <button
                                                  type="button"
                                                  (click)="focusTableMember(table, idx.name)"
                                                  class="flex w-full items-center justify-between gap-2 rounded px-1.5 py-0.5 text-left text-[11px] text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                                                >
                                                  <span class="truncate">⚡ {{ idx.name }}</span>
                                                  @if (idx.isUnique) {
                                                    <span class="rounded bg-indigo-500/10 px-1 text-[9px] text-indigo-500">
                                                      UQ
                                                    </span>
                                                  }
                                                </button>
                                              }
                                            }
                                          </div>
                                        }
                                      </div>
                                    }
                                  </div>
                                }
                              </div>
                            </div>
                          }
                        </div>
                      }
                    </div>
                  </div>
                }
              }
            </div>
          </div>

          <!-- RIGHT PANEL: Visual Database Diagram (ER Cards) OR Single Table Inspector -->
          <div class="flex h-full flex-col overflow-y-auto rounded-2xl border border-slate-200 bg-slate-100/70 p-5 lg:col-span-8 xl:col-span-9 dark:border-slate-800 dark:bg-slate-950/70">
            @if (viewMode() === 'diagram') {
              <!-- VISUAL DATABASE DIAGRAM (ER Cards with Interactive Table & Column Tooltips) -->
              <div
                class="grid gap-5"
                [ngClass]="
                  isFullscreen()
                    ? 'grid-cols-1 md:grid-cols-2 2xl:grid-cols-3'
                    : 'grid-cols-1 xl:grid-cols-2'
                "
              >
                @for (table of allFilteredTables(); track table.fullName) {
                  <div
                    [attr.id]="'er-card-' + table.fullName"
                    (click)="openTableSemanticTooltip(table)"
                    class="flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition-all cursor-pointer dark:bg-slate-900"
                    [ngClass]="
                      selectedTable()?.fullName === table.fullName
                        ? 'border-indigo-500 ring-2 ring-indigo-500/30'
                        : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                    "
                  >
                    <!-- ER Table Card Header -->
                    <div class="border-b border-slate-200 bg-slate-50/90 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/90">
                      <div class="flex items-start justify-between gap-3">
                        <div class="min-w-0 flex-1">
                          <div class="flex items-center gap-1.5">
                            <span class="shrink-0 text-indigo-600 dark:text-indigo-400">⊞</span>
                            <h4
                              class="break-all font-mono text-[13px] font-bold leading-snug text-slate-900 dark:text-slate-100"
                              [title]="table.fullName"
                            >
                              {{ table.name }}
                            </h4>
                          </div>
                          <div class="mt-1 flex items-center gap-2">
                            <span class="rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                              {{ table.schema }}
                            </span>
                            <span class="text-[10px] text-slate-400 dark:text-slate-500">
                              {{ table.columns.length }} col{{ table.indexes.length > 0 ? ' • ' + table.indexes.length + ' idx' : '' }}
                            </span>
                          </div>
                        </div>

                        <div class="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            (click)="openTableSemanticTooltip(table, $event)"
                            class="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500/15 text-xs text-amber-700 transition hover:bg-amber-500/25 dark:text-amber-300"
                            [title]="'schema.tableTooltipBtn' | t"
                          >
                            💡
                          </button>
                          <button
                            type="button"
                            (click)="openTableInInspector(table, $event)"
                            class="rounded-lg border border-slate-200/80 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:text-indigo-400"
                            title="DDL"
                          >
                            DDL
                          </button>
                          <button
                            type="button"
                            (click)="querySelectedTable(table, $event)"
                            class="rounded-lg bg-indigo-600/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-600 transition hover:bg-indigo-600/20 dark:text-indigo-300"
                            title="SQL"
                          >
                            SQL
                          </button>
                        </div>
                      </div>
                    </div>

                    <!-- ER Table Columns List (Click any column to open its semantic tooltip & suggested queries) -->
                    <div class="divide-y divide-slate-100 p-2 font-mono text-[11px] dark:divide-slate-800/60">
                      @for (col of table.columns; track col.name) {
                        <button
                          type="button"
                          (click)="openColumnSemanticTooltip(table, col.name, $event)"
                          class="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left transition hover:bg-indigo-50/80 dark:hover:bg-indigo-950/40"
                          [ngClass]="
                            isMemberHighlighted(col.name)
                              ? 'bg-amber-500/20 font-bold text-amber-900 dark:text-amber-200'
                              : 'text-slate-700 dark:text-slate-300'
                          "
                        >
                          <div class="flex items-center gap-1.5 truncate">
                            <span class="w-4 shrink-0 text-center">
                              {{ col.isPrimaryKey ? '🔑' : col.foreignKeyTarget ? '🔗' : '•' }}
                            </span>
                            <span class="truncate">{{ col.name }}</span>
                          </div>

                          <div class="flex shrink-0 items-center gap-1.5">
                            @if (col.foreignKeyTarget) {
                              <span class="rounded bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-sans font-semibold text-sky-600 dark:text-sky-400">
                                → {{ formatFkShort(col.foreignKeyTarget) }}
                              </span>
                            }
                            <span class="text-[10px] text-slate-400">
                              {{ col.dataType }}
                            </span>
                          </div>
                        </button>
                      }
                    </div>

                    <!-- ER Table Indexes Footer -->
                    @if (table.indexes.length > 0) {
                      <div class="border-t border-slate-100 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                        <div class="mb-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                          {{ 'schema.indexesFolder' | t }} ({{ table.indexes.length }})
                        </div>
                        <div class="flex flex-wrap gap-1">
                          @for (idx of table.indexes; track idx.name) {
                            <span
                              class="rounded px-1.5 py-0.5 font-mono text-[10px]"
                              [ngClass]="
                                isMemberHighlighted(idx.name)
                                  ? 'bg-amber-500/30 font-bold text-amber-950 dark:text-amber-200'
                                  : 'bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                              "
                            >
                              ⚡ {{ idx.name }}
                            </span>
                          }
                        </div>
                      </div>
                    }
                  </div>
                }
              </div>
            } @else {
              <!-- SINGLE TABLE DETAILS & DDL INSPECTOR -->
              @if (selectedTable(); as table) {
                <div class="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                    <div>
                      <div class="flex items-center gap-2">
                        <span class="rounded-lg bg-indigo-500/10 px-2 py-1 font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                          {{ table.schema }}
                        </span>
                        <h2 class="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
                          {{ table.name }}
                        </h2>
                      </div>
                      <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {{ table.columns.length }} {{ 'schema.columnsFolder' | t }} •
                        {{ table.indexes.length }} {{ 'schema.indexesFolder' | t }}
                      </p>
                    </div>

                    <div class="flex items-center gap-2">
                      <button
                        type="button"
                        (click)="copyTableDdl(table.rawDdl)"
                        class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {{ copiedDdl() ? ('schema.copiedDdl' | t) : ('schema.copyDdlBtn' | t) }}
                      </button>

                      <button
                        type="button"
                        (click)="querySelectedTable(table)"
                        class="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
                      >
                        {{ 'schema.queryTableBtn' | t }}
                      </button>
                    </div>
                  </div>

                  <!-- Columns Table -->
                  <div>
                    <h3 class="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {{ 'schema.columnsFolder' | t }}
                    </h3>
                    <div class="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                      <table class="w-full border-collapse text-left text-xs">
                        <thead class="bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                          <tr>
                            <th class="border-b border-slate-200 px-3.5 py-2.5 font-semibold dark:border-slate-800">
                              {{ 'schema.colName' | t }}
                            </th>
                            <th class="border-b border-slate-200 px-3.5 py-2.5 font-semibold dark:border-slate-800">
                              {{ 'schema.colType' | t }}
                            </th>
                            <th class="border-b border-slate-200 px-3.5 py-2.5 font-semibold dark:border-slate-800">
                              {{ 'schema.colConstraints' | t }}
                            </th>
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-200/70 font-mono dark:divide-slate-800/70">
                          @for (col of table.columns; track col.name) {
                            <tr
                              (click)="openColumnSemanticTooltip(table, col.name)"
                              class="cursor-pointer hover:bg-indigo-50/60 dark:hover:bg-indigo-950/30"
                            >
                              <td class="px-3.5 py-2 font-medium text-slate-900 dark:text-slate-100">
                                {{ col.name }}
                              </td>
                              <td class="px-3.5 py-2 text-indigo-600 dark:text-indigo-400">
                                {{ col.dataType }}
                              </td>
                              <td class="px-3.5 py-2 font-sans">
                                <div class="flex flex-wrap items-center gap-1.5">
                                  @if (col.isPrimaryKey) {
                                    <span class="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                      🔑 PK
                                    </span>
                                  }
                                  @if (col.foreignKeyTarget) {
                                    <span class="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                                      🔗 FK → {{ col.foreignKeyTarget }}
                                    </span>
                                  }
                                  <span class="text-[11px] text-slate-400">
                                    {{ col.isNullable ? 'NULL' : 'NOT NULL' }}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <!-- DDL Definition -->
                  <div>
                    <h3 class="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {{ 'schema.ddlTitle' | t }}
                    </h3>
                    <pre class="overflow-x-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-emerald-300 dark:border-slate-800">{{ table.rawDdl }}</pre>
                  </div>
                </div>
              } @else {
                <div class="flex flex-1 flex-col items-center justify-center text-center">
                  <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-200 text-2xl dark:bg-slate-800">
                    ⊞
                  </div>
                  <p class="mt-3 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                    {{ 'schema.selectTablePrompt' | t }}
                  </p>
                </div>
              }
            }
          </div>
        </div>
      </div>
    }
  `,
})
export class SchemaExplorerComponent {
  readonly store = inject(DatabaseConnectionStore);

  readonly searchTerm = signal('');
  readonly highlightedMember = signal<string | null>(null);
  readonly viewMode = signal<'diagram' | 'inspector'>('diagram');
  readonly isFullscreen = signal(false);
  readonly selectedTable = signal<ParsedTableNode | null>(null);
  readonly activeTableTooltip = signal<TableSemanticInsightDto | null>(null);
  readonly activeColumnTooltip = signal<{
    table: ParsedTableNode;
    insight: ColumnSemanticInsightDto;
  } | null>(null);

  readonly copiedDdl = signal(false);
  private readonly expandedNodes = signal<Record<string, boolean>>({});

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.activeColumnTooltip()) {
      this.activeColumnTooltip.set(null);
      return;
    }
    if (this.activeTableTooltip()) {
      this.activeTableTooltip.set(null);
      return;
    }
    if (this.isFullscreen()) {
      this.isFullscreen.set(false);
    }
  }

  readonly filteredSchemas = computed<ParsedSchemaGroup[]>(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const groups = this.store.parsedSchemas();
    if (!term) return groups;

    return groups
      .map((g) => ({
        schemaName: g.schemaName,
        tables: g.tables.filter(
          (t) =>
            t.name.toLowerCase().includes(term) ||
            t.columns.some((c) => c.name.toLowerCase().includes(term)) ||
            t.indexes.some((i) => i.name.toLowerCase().includes(term))
        ),
        views: g.views.filter((v) => v.name.toLowerCase().includes(term)),
      }))
      .filter((g) => g.tables.length > 0 || g.views.length > 0);
  });

  readonly allFilteredTables = computed<ParsedTableNode[]>(() =>
    this.filteredSchemas().flatMap((g) => [...g.tables, ...g.views])
  );

  readonly quickJumpMatches = computed<SearchMatchJumpItem[]>(() => {
    const term = this.searchTerm().trim().toLowerCase();
    if (!term) return [];

    const matches: SearchMatchJumpItem[] = [];
    for (const group of this.store.parsedSchemas()) {
      for (const table of group.tables) {
        if (table.name.toLowerCase().includes(term)) {
          matches.push({
            kind: 'TABLE',
            label: table.name,
            subLabel: group.schemaName,
            table,
          });
        }
        for (const idx of table.indexes) {
          if (idx.name.toLowerCase().includes(term)) {
            matches.push({
              kind: 'INDEX',
              label: idx.name,
              subLabel: table.name,
              table,
              highlightMember: idx.name,
            });
          }
        }
        for (const col of table.columns) {
          if (col.name.toLowerCase().includes(term)) {
            matches.push({
              kind: 'COLUMN',
              label: col.name,
              subLabel: table.name,
              table,
              highlightMember: col.name,
            });
          }
        }
      }
    }
    return matches.slice(0, 10);
  });

  clearSearch(): void {
    this.searchTerm.set('');
    this.highlightedMember.set(null);
  }

  isMemberHighlighted(memberName: string): boolean {
    const explicit = this.highlightedMember();
    if (explicit && explicit.toLowerCase() === memberName.toLowerCase()) {
      return true;
    }
    const term = this.searchTerm().trim().toLowerCase();
    return term.length > 1 && memberName.toLowerCase().includes(term);
  }

  isExpanded(key: string, defaultState: boolean): boolean {
    const map = this.expandedNodes();
    return key in map ? map[key] : defaultState;
  }

  toggleNode(key: string): void {
    this.expandedNodes.update((prev) => ({
      ...prev,
      [key]: !(key in prev ? prev[key] : true),
    }));
  }

  selectAndExplainTable(table: ParsedTableNode): void {
    this.selectedTable.set(table);
    const key = 'table:' + table.fullName;
    this.expandedNodes.update((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
    this.openTableSemanticTooltip(table);
    this.scrollToDiagramCard(table.fullName);
  }

  openTableSemanticTooltip(table: ParsedTableNode, event?: Event): void {
    event?.stopPropagation();
    this.selectedTable.set(table);
    this.activeColumnTooltip.set(null);
    const insight = this.store.getTableInsight(table.fullName);
    if (insight) {
      this.activeTableTooltip.set(insight);
    }
  }

  openColumnSemanticTooltip(table: ParsedTableNode, columnName: string, event?: Event): void {
    event?.stopPropagation();
    this.selectedTable.set(table);
    this.highlightedMember.set(columnName);
    this.activeTableTooltip.set(null);
    const colInsight = this.store.getColumnInsight(table.fullName, columnName);
    if (colInsight) {
      this.activeColumnTooltip.set({ table, insight: colInsight });
    }
    this.scrollToDiagramCard(table.fullName);
  }

  focusTableMember(table: ParsedTableNode, memberName: string): void {
    this.selectedTable.set(table);
    this.highlightedMember.set(memberName);
    this.viewMode.set('diagram');
    this.scrollToDiagramCard(table.fullName);
  }

  focusOnMatch(match: SearchMatchJumpItem): void {
    this.selectedTable.set(match.table);
    this.highlightedMember.set(match.highlightMember ?? null);
    this.viewMode.set('diagram');
    if (match.kind === 'COLUMN' && match.highlightMember) {
      this.openColumnSemanticTooltip(match.table, match.highlightMember);
    } else {
      this.openTableSemanticTooltip(match.table);
    }
    this.scrollToDiagramCard(match.table.fullName);
  }

  openTableInInspector(table: ParsedTableNode, event?: Event): void {
    event?.stopPropagation();
    this.selectedTable.set(table);
    this.viewMode.set('inspector');
  }

  private scrollToDiagramCard(fullName: string): void {
    setTimeout(() => {
      if (typeof document === 'undefined') return;
      const el = document.getElementById('er-card-' + fullName);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }

  formatFkShort(fkTarget: string): string {
    return fkTarget.replace(/"/g, '').replace(/^public\./i, '');
  }

  copyTableDdl(ddl: string): void {
    navigator.clipboard?.writeText(ddl);
    this.copiedDdl.set(true);
    setTimeout(() => this.copiedDdl.set(false), 1800);
  }

  querySelectedTable(table: ParsedTableNode, event?: Event): void {
    event?.stopPropagation();
    const dbType = this.store.selectedConnection()?.databaseType ?? 'POSTGRES';
    const sql =
      dbType === 'SQLSERVER'
        ? `SELECT TOP 50 *\nFROM [${table.schema}].[${table.name}];`
        : `SELECT *\nFROM "${table.schema}"."${table.name}"\nLIMIT 50;`;

    this.store.openSqlInConsole(sql);
  }
}
