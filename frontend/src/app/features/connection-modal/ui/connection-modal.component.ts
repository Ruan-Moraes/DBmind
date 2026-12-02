import { Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ModalComponent } from '../../../shared/ui/modal/modal.component';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { DatabaseConnectionStore } from '../../../entities/database-connection/model/connection.store';
import { DbMindApiService } from '../../../shared/api/dbmind-api.service';
import {
  ConnectionTestResult,
  DatabaseType,
  RegisterConnectionRequest,
  TestConnectionRequest,
} from '../../../shared/api/dbmind-api.models';

@Component({
  selector: 'app-connection-modal',
  standalone: true,
  imports: [CommonModule, ModalComponent, TranslatePipe],
  template: `
    <app-modal
      [isOpen]="isOpen"
      [title]="'connModal.title' | t"
      [subtitle]="'connModal.subtitle' | t"
      icon="🔌"
      size="lg"
      (close)="close.emit()"
    >
      <div class="space-y-4">
        <!-- 1. Database Engine Selector (PostgreSQL vs SQL Server) -->
        <div>
          <label class="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
            {{ 'connModal.engineLabel' | t }}
          </label>
          <div class="grid grid-cols-2 gap-3">
            <button
              type="button"
              (click)="selectEngine('POSTGRES')"
              class="flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition"
              [ngClass]="
                databaseType() === 'POSTGRES'
                  ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950/40 dark:text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
              "
            >
              <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/10 font-mono text-xs font-bold text-sky-600 dark:text-sky-400">
                PG
              </span>
              <div>
                <div class="text-xs font-semibold">PostgreSQL</div>
                <div class="text-[11px] opacity-75">Porta padrão 5432</div>
              </div>
            </button>

            <button
              type="button"
              (click)="selectEngine('SQLSERVER')"
              class="flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition"
              [ngClass]="
                databaseType() === 'SQLSERVER'
                  ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950/40 dark:text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
              "
            >
              <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 font-mono text-xs font-bold text-rose-600 dark:text-rose-400">
                MS
              </span>
              <div>
                <div class="text-xs font-semibold">Microsoft SQL Server</div>
                <div class="text-[11px] opacity-75">Porta padrão 1433</div>
              </div>
            </button>
          </div>
        </div>

        <!-- 2. Display Name -->
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
            {{ 'connModal.nameLabel' | t }}
          </label>
          <input
            type="text"
            [placeholder]="'connModal.namePlaceholder' | t"
            [value]="name()"
            (input)="name.set($any($event.target).value)"
            class="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <!-- 3. Input Mode Switcher: Connection String vs Assisted Form -->
        <div class="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
          <button
            type="button"
            (click)="inputMode.set('connString')"
            class="rounded-lg py-1.5 text-xs font-medium transition"
            [ngClass]="
              inputMode() === 'connString'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            "
          >
            {{ 'connModal.modeConnString' | t }}
          </button>
          <button
            type="button"
            (click)="inputMode.set('assisted')"
            class="rounded-lg py-1.5 text-xs font-medium transition"
            [ngClass]="
              inputMode() === 'assisted'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            "
          >
            {{ 'connModal.modeAssisted' | t }}
          </button>
        </div>

        <!-- 4A. Direct Connection String Input -->
        @if (inputMode() === 'connString') {
          <div class="space-y-3">
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {{ 'connModal.connStringLabel' | t }}
              </label>
              <textarea
                rows="3"
                [placeholder]="
                  databaseType() === 'POSTGRES'
                    ? ('connModal.connStringPlaceholderPg' | t)
                    : ('connModal.connStringPlaceholderSql' | t)
                "
                [value]="rawConnectionString()"
                (input)="onConnectionStringInput($any($event.target).value)"
                class="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              ></textarea>
              <p class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {{ 'connModal.connStringHint' | t }}
              </p>
            </div>

            <!-- Live Parsed Summary -->
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div class="mb-1.5 font-medium text-slate-700 dark:text-slate-300">
                {{ 'connModal.parsedPreview' | t }}:
              </div>
              <div class="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-400 sm:grid-cols-4">
                <div>
                  <span class="opacity-70">Host:</span>
                  <strong class="ml-1 font-mono text-slate-900 dark:text-slate-200">{{ host() || '—' }}</strong>
                </div>
                <div>
                  <span class="opacity-70">Porta:</span>
                  <strong class="ml-1 font-mono text-slate-900 dark:text-slate-200">{{ port() }}</strong>
                </div>
                <div>
                  <span class="opacity-70">Banco:</span>
                  <strong class="ml-1 font-mono text-slate-900 dark:text-slate-200">{{ databaseName() || '—' }}</strong>
                </div>
                <div>
                  <span class="opacity-70">Usuário:</span>
                  <strong class="ml-1 font-mono text-slate-900 dark:text-slate-200">{{ username() || '—' }}</strong>
                </div>
              </div>
            </div>
          </div>
        }

        <!-- 4B. Assisted Form Input -->
        @if (inputMode() === 'assisted') {
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div class="sm:col-span-8">
              <label class="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {{ 'connModal.hostLabel' | t }}
              </label>
              <input
                type="text"
                [placeholder]="'connModal.hostPlaceholder' | t"
                [value]="host()"
                (input)="host.set($any($event.target).value)"
                class="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div class="sm:col-span-4">
              <label class="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {{ 'connModal.portLabel' | t }}
              </label>
              <input
                type="number"
                [value]="port()"
                (input)="port.set(+$any($event.target).value)"
                class="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div class="sm:col-span-6">
              <label class="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {{ 'connModal.databaseLabel' | t }}
              </label>
              <input
                type="text"
                [placeholder]="'connModal.databasePlaceholder' | t"
                [value]="databaseName()"
                (input)="databaseName.set($any($event.target).value)"
                class="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div class="sm:col-span-6">
              <label class="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {{ 'connModal.usernameLabel' | t }}
              </label>
              <input
                type="text"
                [placeholder]="'connModal.usernamePlaceholder' | t"
                [value]="username()"
                (input)="username.set($any($event.target).value)"
                class="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div class="sm:col-span-12">
              <label class="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {{ 'connModal.passwordLabel' | t }}
              </label>
              <input
                type="password"
                autocomplete="off"
                [placeholder]="'connModal.passwordPlaceholder' | t"
                [value]="password()"
                (input)="password.set($any($event.target).value)"
                class="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>
        }

        <!-- Test Connection Result Banner -->
        @if (testResult(); as test) {
          <div
            class="rounded-xl border p-3 text-xs"
            [ngClass]="
              test.isReachable
                ? 'border-emerald-500/40 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-amber-500/40 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
            "
          >
            <div class="font-semibold">
              {{ test.isReachable ? '✅ ' + ('connModal.testSuccess' | t) : '⚠️ ' + ('connModal.testFailed' | t) }}
              @if (test.latencyMs > 0) {
                <span class="ml-1 opacity-75">({{ test.latencyMs }} ms)</span>
              }
            </div>
            <div class="mt-0.5">{{ test.message }}</div>
          </div>
        }

        @if (errorMessage()) {
          <div class="rounded-xl border border-red-500/40 bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {{ errorMessage() }}
          </div>
        }
      </div>

      <!-- Standardized Footer Buttons -->
      <ng-container modal-footer>
        <button
          type="button"
          (click)="close.emit()"
          class="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          {{ 'connModal.cancelBtn' | t }}
        </button>

        <button
          type="button"
          (click)="testConnection()"
          [disabled]="isTesting() || isSubmitting() || !host() || !databaseName()"
          class="rounded-xl border border-indigo-500/40 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
        >
          {{ isTesting() ? ('connModal.testingBtn' | t) : ('connModal.testBtn' | t) }}
        </button>

        <button
          type="button"
          (click)="submitConnection()"
          [disabled]="isSubmitting() || isTesting() || !host() || !databaseName()"
          class="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
        >
          {{ isSubmitting() ? ('connModal.savingBtn' | t) : ('connModal.saveBtn' | t) }}
        </button>
      </ng-container>
    </app-modal>
  `,
})
export class ConnectionModalComponent {
  @Input() isOpen = false;
  @Output() close = new EventEmitter<void>();

  private readonly api = inject(DbMindApiService);
  private readonly store = inject(DatabaseConnectionStore);

  readonly inputMode = signal<'assisted' | 'connString'>('assisted');
  readonly rawConnectionString = signal('');

  readonly name = signal('');
  readonly databaseType = signal<DatabaseType>('POSTGRES');
  readonly host = signal('localhost');
  readonly port = signal(5432);
  readonly databaseName = signal('');
  readonly username = signal('');
  readonly password = signal('');

  readonly isTesting = signal(false);
  readonly isSubmitting = signal(false);
  readonly testResult = signal<ConnectionTestResult | null>(null);
  readonly errorMessage = signal<string | null>(null);

  selectEngine(engine: DatabaseType): void {
    this.databaseType.set(engine);
    if (engine === 'POSTGRES' && this.port() === 1433) {
      this.port.set(5432);
    } else if (engine === 'SQLSERVER' && this.port() === 5432) {
      this.port.set(1433);
    }
  }

  onConnectionStringInput(raw: string): void {
    this.rawConnectionString.set(raw);
    const trimmed = raw.trim();
    if (!trimmed) return;

    // 1. Check URI style: postgresql://user:pass@host:port/dbname
    if (/^postgres(?:ql)?:\/\//i.test(trimmed)) {
      this.databaseType.set('POSTGRES');
      try {
        const url = new URL(trimmed);
        if (url.hostname) this.host.set(url.hostname);
        if (url.port) this.port.set(Number(url.port));
        else this.port.set(5432);
        if (url.pathname && url.pathname.length > 1) {
          this.databaseName.set(decodeURIComponent(url.pathname.slice(1)));
        }
        if (url.username) this.username.set(decodeURIComponent(url.username));
        if (url.password) this.password.set(decodeURIComponent(url.password));
        if (!this.name() && this.databaseName()) {
          this.name.set(this.databaseName());
        }
        return;
      } catch {
        // Fall through to key=value parsing
      }
    }

    // 2. Key=Value style (ADO.NET / Npgsql / SqlClient)
    const pairs = trimmed.split(';').map((p) => p.trim()).filter(Boolean);
    for (const pair of pairs) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const key = pair.slice(0, eqIdx).trim().toLowerCase();
      const val = pair.slice(eqIdx + 1).trim();

      if (['host', 'server', 'data source', 'addr'].includes(key)) {
        if (val.includes(',')) {
          const [srv, prt] = val.split(',');
          this.host.set(srv.trim());
          if (prt && !Number.isNaN(Number(prt))) this.port.set(Number(prt));
        } else if (val.includes(':')) {
          const [srv, prt] = val.split(':');
          this.host.set(srv.trim());
          if (prt && !Number.isNaN(Number(prt))) this.port.set(Number(prt));
        } else {
          this.host.set(val);
        }
      } else if (key === 'port' && !Number.isNaN(Number(val))) {
        this.port.set(Number(val));
      } else if (['database', 'initial catalog'].includes(key)) {
        this.databaseName.set(val);
        if (!this.name()) {
          this.name.set(val);
        }
      } else if (['username', 'user id', 'uid', 'user'].includes(key)) {
        this.username.set(val);
      } else if (['password', 'pwd'].includes(key)) {
        this.password.set(val);
      }
    }
  }

  testConnection(): void {
    this.errorMessage.set(null);
    this.testResult.set(null);
    this.isTesting.set(true);

    const payload: TestConnectionRequest = {
      databaseType: this.databaseType(),
      host: this.host(),
      port: this.port(),
      databaseName: this.databaseName(),
      username: this.username(),
      password: this.password(),
      encryptSsl: true,
    };

    this.api.testConnection(payload).subscribe({
      next: (res) => {
        this.testResult.set(res);
        this.isTesting.set(false);
      },
      error: (err) => {
        this.testResult.set({
          isReachable: false,
          latencyMs: 0,
          message: err?.error?.detail ?? 'Não foi possível comunicar com o servidor.',
        });
        this.isTesting.set(false);
      },
    });
  }

  submitConnection(): void {
    this.errorMessage.set(null);
    this.isSubmitting.set(true);

    const displayName = this.name().trim() || `${this.databaseName()} (${this.databaseType()})`;
    const payload: RegisterConnectionRequest = {
      name: displayName,
      databaseType: this.databaseType(),
      host: this.host(),
      port: this.port(),
      databaseName: this.databaseName(),
      username: this.username(),
      password: this.password(),
      encryptSsl: true,
    };

    this.api.registerConnection(payload).subscribe({
      next: (created) => {
        this.store.addConnection(created);
        this.name.set('');
        this.databaseName.set('');
        this.password.set('');
        this.rawConnectionString.set('');
        this.testResult.set(null);
        this.isSubmitting.set(false);
        this.close.emit();
      },
      error: (err) => {
        this.errorMessage.set(
          err?.error?.detail ?? 'Não foi possível salvar a conexão. Verifique os dados informados.'
        );
        this.isSubmitting.set(false);
      },
    });
  }
}
