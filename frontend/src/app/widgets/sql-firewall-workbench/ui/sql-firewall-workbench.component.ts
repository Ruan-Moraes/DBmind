import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DatabaseConnectionStore } from '../../../entities/database-connection/model/connection.store';
import { RegisterConnectionFormComponent } from '../../../features/register-connection/ui/register-connection-form.component';
import { AiProviderSettingsComponent } from '../../../features/configure-ai-provider/ui/ai-provider-settings.component';
import { AiSqlCopilotComponent } from '../../../features/ai-sql-copilot/ui/ai-sql-copilot.component';

/**
 * FSD Widget Layer: sql-firewall-workbench
 * Composes AI Provider configuration (Subscription & API Key), Zero-Trust connection vault,
 * and the interactive AI SQL Copilot + Pre-Flight AST Firewall workbench.
 */
@Component({
  selector: 'app-sql-firewall-workbench',
  standalone: true,
  imports: [
    CommonModule,
    RegisterConnectionFormComponent,
    AiProviderSettingsComponent,
    AiSqlCopilotComponent,
  ],
  template: `
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div class="space-y-6 lg:col-span-5">
        <app-ai-provider-settings />

        <app-register-connection-form />

        <div class="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h4 class="text-sm font-semibold text-slate-200">Conexões Isoladas Ativas</h4>
          <div class="mt-3 space-y-2">
            @for (conn of store.connections(); track conn.id) {
              <button
                type="button"
                (click)="store.selectConnection(conn.id)"
                class="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition"
                [ngClass]="
                  store.selectedConnectionId() === conn.id
                    ? 'border-indigo-500 bg-indigo-950/40'
                    : 'border-slate-800'
                "
              >
                <div>
                  <div class="font-semibold text-slate-100">{{ conn.name }}</div>
                  <div class="text-slate-400">{{ conn.databaseName }} • {{ conn.maskedHost }}</div>
                </div>
                <span class="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                  {{ conn.databaseType }}
                </span>
              </button>
            } @empty {
              <p class="text-xs text-slate-500">Nenhuma conexão cadastrada.</p>
            }
          </div>
        </div>
      </div>

      <div class="lg:col-span-7">
        <app-ai-sql-copilot />
      </div>
    </div>
  `,
})
export class SqlFirewallWorkbenchComponent implements OnInit {
  readonly store = inject(DatabaseConnectionStore);

  ngOnInit(): void {
    this.store.loadConnections();
  }
}
