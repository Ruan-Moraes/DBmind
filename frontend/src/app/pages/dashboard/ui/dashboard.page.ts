import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DatabaseConnectionStore } from '../../../entities/database-connection/model/connection.store';
import { ThemeService } from '../../../shared/theme/theme.service';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { SidebarComponent } from '../../../widgets/sidebar/ui/sidebar.component';
import { TopbarComponent } from '../../../widgets/topbar/ui/topbar.component';
import { ConnectionsViewComponent } from '../../../widgets/connections-view/ui/connections-view.component';
import { SchemaExplorerComponent } from '../../../widgets/schema-explorer/ui/schema-explorer.component';
import { AiInsightsComponent } from '../../../widgets/ai-insights/ui/ai-insights.component';
import { SqlConsoleComponent } from '../../../widgets/sql-console/ui/sql-console.component';
import { ConnectionModalComponent } from '../../../features/connection-modal/ui/connection-modal.component';
import { GlobalSettingsModalComponent } from '../../../features/settings-modal/ui/global-settings-modal.component';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [
    CommonModule,
    SidebarComponent,
    TopbarComponent,
    ConnectionsViewComponent,
    SchemaExplorerComponent,
    AiInsightsComponent,
    SqlConsoleComponent,
    ConnectionModalComponent,
    GlobalSettingsModalComponent,
  ],
  template: `
    <div class="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 transition-colors duration-200 dark:bg-slate-950 dark:text-slate-100">
      <!-- Left Navigation Sidebar (4 Tabs + Settings Gear Footer) -->
      <app-sidebar />

      <!-- Main Workspace Column (Topbar + Active Tab Content) -->
      <div class="flex flex-1 flex-col overflow-hidden">
        <app-topbar />

        <main class="flex-1 overflow-y-auto p-6">
          <div class="mx-auto max-w-7xl">
            @switch (store.activeTab()) {
              @case ('connections') {
                <app-connections-view />
              }
              @case ('schema-explorer') {
                <app-schema-explorer />
              }
              @case ('ai-insights') {
                <app-ai-insights />
              }
              @case ('sql-console') {
                <app-sql-console />
              }
            }
          </div>
        </main>
      </div>

      <!-- Standardized Modals -->
      <app-connection-modal
        [isOpen]="store.isConnectionModalOpen()"
        (close)="store.isConnectionModalOpen.set(false)"
      />

      <app-global-settings-modal
        [isOpen]="store.isSettingsModalOpen()"
        (close)="store.isSettingsModalOpen.set(false)"
      />
    </div>
  `,
})
export class DashboardPageComponent implements OnInit {
  readonly store = inject(DatabaseConnectionStore);
  // Eagerly initialize Theme and i18n services on startup
  private readonly _theme = inject(ThemeService);
  private readonly _i18n = inject(I18nService);

  ngOnInit(): void {
    this.store.loadConnections();
  }
}
