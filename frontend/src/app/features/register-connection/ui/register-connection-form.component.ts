import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DatabaseConnectionStore } from '../../../entities/database-connection/model/connection.store';
import { DbMindApiService } from '../../../shared/api/dbmind-api.service';
import {
  ConnectionTestResult,
  DatabaseType,
  RegisterConnectionRequest,
  TestConnectionRequest,
} from '../../../shared/api/dbmind-api.models';

/**
 * FSD Feature Layer: register-connection
 * Provides a dedicated "Testar Conexão" button and preserves all form fields
 * (including password) if connectivity or persistence fails.
 * Only clears form fields after a successful 201 Created response.
 */
@Component({
  selector: 'app-register-connection-form',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="rounded-xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg">
      <h3 class="text-base font-semibold text-slate-100">
        Cofre de Conexões (Isolamento Zero-Trust)
      </h3>
      <p class="mt-1 text-xs text-slate-400">
        As credenciais são cifradas com AES-256-GCM no backend .NET 10 e jamais são enviadas para a IA.
      </p>

      <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input
          type="text"
          placeholder="Nome da Conexão (ex: ERP SQL Server)"
          [value]="name()"
          (input)="name.set($any($event.target).value)"
          class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        />

        <select
          [value]="databaseType()"
          (change)="onDatabaseTypeChange($any($event.target).value)"
          class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        >
          <option value="SQLSERVER">Microsoft SQL Server (T-SQL)</option>
          <option value="POSTGRES">PostgreSQL</option>
        </select>

        <input
          type="text"
          placeholder="Host / IP (ex: localhost)"
          [value]="host()"
          (input)="host.set($any($event.target).value)"
          class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        />

        <input
          type="number"
          placeholder="Porta (1433 / 5432)"
          [value]="port()"
          (input)="port.set(+$any($event.target).value)"
          class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        />

        <input
          type="text"
          placeholder="Database (ex: master ou dbmind_app_db)"
          [value]="databaseName()"
          (input)="databaseName.set($any($event.target).value)"
          class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        />

        <input
          type="text"
          placeholder="Usuário (ex: sa ou dbmind_admin)"
          [value]="username()"
          (input)="username.set($any($event.target).value)"
          class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        />

        <input
          type="password"
          autocomplete="off"
          placeholder="Senha do Banco"
          [value]="password()"
          (input)="password.set($any($event.target).value)"
          class="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        />
      </div>

      @if (testResult(); as test) {
        <div
          class="mt-3 rounded-lg border p-3 text-xs"
          [ngClass]="
            test.isReachable
              ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300'
              : 'border-amber-500/40 bg-amber-950/50 text-amber-200'
          "
        >
          <div class="font-semibold">
            {{ test.isReachable ? '✅ Conexão Verificada com Sucesso' : '⚠️ Falha no Teste de Conexão' }}
            @if (test.latencyMs > 0) {
              <span class="ml-1 opacity-80">({{ test.latencyMs }} ms)</span>
            }
          </div>
          <div class="mt-1">{{ test.message }}</div>
        </div>
      }

      @if (errorMessage()) {
        <div class="mt-3 rounded-lg border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-300">
          {{ errorMessage() }}
        </div>
      }

      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          (click)="testConnection()"
          [disabled]="isTesting() || isSubmitting()"
          class="rounded-lg border border-slate-600 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
        >
          {{ isTesting() ? 'Testando Conexão...' : '🔌 Testar Conexão' }}
        </button>

        <button
          type="button"
          (click)="submitConnection()"
          [disabled]="isSubmitting() || isTesting()"
          class="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          {{ isSubmitting() ? 'Salvando & Criptografando...' : 'Cadastrar Conexão Segura' }}
        </button>
      </div>
    </div>
  `,
})
export class RegisterConnectionFormComponent {
  private readonly api = inject(DbMindApiService);
  private readonly store = inject(DatabaseConnectionStore);

  readonly name = signal('');
  readonly databaseType = signal<DatabaseType>('SQLSERVER');
  readonly host = signal('');
  readonly port = signal(1433);
  readonly databaseName = signal('');
  readonly username = signal('');
  readonly password = signal('');

  readonly isTesting = signal(false);
  readonly isSubmitting = signal(false);
  readonly testResult = signal<ConnectionTestResult | null>(null);
  readonly errorMessage = signal<string | null>(null);

  onDatabaseTypeChange(type: DatabaseType): void {
    this.databaseType.set(type);
    if (type === 'SQLSERVER' && this.port() === 5432) {
      this.port.set(1433);
    } else if (type === 'POSTGRES' && this.port() === 1433) {
      this.port.set(5432);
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

    // Keeps all form fields (including password) intact!
    this.api.testConnection(payload).subscribe({
      next: (result) => {
        this.testResult.set(result);
        this.isTesting.set(false);
      },
      error: (err) => {
        this.testResult.set({
          isReachable: false,
          latencyMs: 0,
          message:
            err?.error?.detail ??
            'Não foi possível comunicar com a API do backend (.NET 10). Verifique se o projeto DbMind.Api está rodando.',
        });
        this.isTesting.set(false);
      },
    });
  }

  submitConnection(): void {
    this.errorMessage.set(null);
    this.isSubmitting.set(true);

    const payload: RegisterConnectionRequest = {
      name: this.name(),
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
        // Only clear form fields AFTER the connection has been successfully saved!
        this.name.set('');
        this.host.set('');
        this.databaseName.set('');
        this.username.set('');
        this.password.set('');
        this.testResult.set(null);
        this.isSubmitting.set(false);
      },
      error: (err) => {
        // Preserve all form fields (including password) when an error occurs
        this.errorMessage.set(
          err?.error?.detail ??
            'Falha ao validar ou salvar a conexão. Os dados do formulário foram mantidos para revisão.'
        );
        this.isSubmitting.set(false);
      },
    });
  }
}
