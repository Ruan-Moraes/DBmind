import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DbMindApiService } from '../../../shared/api/dbmind-api.service';
import {
  AiAuthMode,
  AiConnectivityTestResult,
  AiProviderStatusResponse,
  AiProviderType,
} from '../../../shared/api/dbmind-api.models';

/**
 * FSD Feature Layer: configure-ai-provider
 * Allows authenticating with OpenAI Codex or Google Gemini via Subscription Plan (OAuth/CLI)
 * or via API Key (stored encrypted with AES-256-GCM).
 */
@Component({
  selector: 'app-ai-provider-settings',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="rounded-xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg">
      <div class="flex items-center justify-between">
        <div>
          <h3 class="text-base font-semibold text-slate-100">
            Configuração de IA (Codex & Google Gemini)
          </h3>
          <p class="mt-0.5 text-xs text-slate-400">
            Autentique com seu plano de assinatura (Codex / Google OAuth) ou informe sua API Key.
          </p>
        </div>

        @if (status(); as st) {
          <span class="rounded-full border border-emerald-500/40 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
            Ativo: {{ st.activeProvider === 'OpenAiCodex' ? 'OpenAI / Codex' : 'Google Gemini' }}
            ({{ st.activeAuthMode === 'SubscriptionCli' ? 'Assinatura' : 'API Key' }})
          </span>
        }
      </div>

      <!-- 1. Escolha do Provedor -->
      <div class="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          (click)="selectProvider('OpenAiCodex')"
          class="rounded-lg border px-3 py-2 text-left text-xs transition"
          [ngClass]="
            provider() === 'OpenAiCodex'
              ? 'border-indigo-500 bg-indigo-950/50 text-white'
              : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
          "
        >
          <div class="font-semibold">OpenAI / Codex</div>
          <div class="text-[11px] opacity-80">ChatGPT Plus/Pro ou OpenAI API</div>
        </button>

        <button
          type="button"
          (click)="selectProvider('GoogleGemini')"
          class="rounded-lg border px-3 py-2 text-left text-xs transition"
          [ngClass]="
            provider() === 'GoogleGemini'
              ? 'border-indigo-500 bg-indigo-950/50 text-white'
              : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
          "
        >
          <div class="font-semibold">Google Gemini</div>
          <div class="text-[11px] opacity-80">Google AI Subscription ou Gemini API</div>
        </button>
      </div>

      <!-- 2. Modo de Autenticação: Assinatura vs API Key -->
      <div class="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-950 p-1 border border-slate-800">
        <button
          type="button"
          (click)="authMode.set('SubscriptionCli')"
          class="rounded-md py-1.5 text-xs font-medium transition"
          [ngClass]="
            authMode() === 'SubscriptionCli'
              ? 'bg-slate-800 text-white shadow'
              : 'text-slate-400 hover:text-slate-200'
          "
        >
          🪪 Plano de Assinatura (OAuth / CLI)
        </button>
        <button
          type="button"
          (click)="authMode.set('ApiKey')"
          class="rounded-md py-1.5 text-xs font-medium transition"
          [ngClass]="
            authMode() === 'ApiKey'
              ? 'bg-slate-800 text-white shadow'
              : 'text-slate-400 hover:text-slate-200'
          "
        >
          🔑 Chave de API (API Key)
        </button>
      </div>

      <!-- 3. Seleção de Modelo -->
      <div class="mt-3">
        <label class="block text-xs font-medium text-slate-300">Modelo</label>
        <select
          [value]="modelName()"
          (change)="modelName.set($any($event.target).value)"
          class="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
        >
          @for (m of availableModels(); track m) {
            <option [value]="m">{{ m }}</option>
          }
        </select>
      </div>

      <!-- 4A. Detalhes do Modo Assinatura -->
      @if (authMode() === 'SubscriptionCli') {
        <div class="mt-3 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
          @if (currentSubscriptionStatus(); as sub) {
            <div class="flex items-center justify-between gap-2">
              <span
                class="font-medium"
                [ngClass]="sub.isAuthenticated ? 'text-emerald-400' : 'text-amber-300'"
              >
                {{ sub.isAuthenticated ? '✅ Sessão de Assinatura Ativa' : '⚠️ Assinatura Aguardando Login' }}
              </span>

              <button
                type="button"
                (click)="triggerSubscriptionLogin()"
                [disabled]="isLoggingIn()"
                class="rounded bg-indigo-600/80 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {{ isLoggingIn() ? 'Abrindo Login...' : 'Autenticar Assinatura (Navegador)' }}
              </button>
            </div>
            <p class="mt-1 text-[11px] text-slate-400">{{ sub.statusMessage }}</p>
          }
        </div>
      }

      <!-- 4B. Detalhes do Modo API Key -->
      @if (authMode() === 'ApiKey') {
        <div class="mt-3">
          <div class="flex items-center justify-between">
            <label class="block text-xs font-medium text-slate-300">
              API Key ({{ provider() === 'OpenAiCodex' ? 'OpenAI sk-...' : 'Google AI Studio AIza...' }})
            </label>
            @if (status()?.hasSavedApiKey && status()?.maskedApiKey) {
              <span class="text-[11px] text-emerald-400">
                Chave salva: {{ status()?.maskedApiKey }}
              </span>
            }
          </div>
          <input
            type="password"
            autocomplete="off"
            [placeholder]="
              status()?.hasSavedApiKey
                ? 'Deixe em branco para manter a chave salva (' + status()?.maskedApiKey + ') ou digite uma nova'
                : 'Cole sua API Key aqui (será criptografada com AES-256-GCM)'
            "
            [value]="apiKey()"
            (input)="apiKey.set($any($event.target).value)"
            class="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          />
        </div>
      }

      <!-- Feedback de Teste ou Erro -->
      @if (testResult(); as tr) {
        <div
          class="mt-3 rounded-lg border p-3 text-xs"
          [ngClass]="
            tr.isSuccess
              ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300'
              : 'border-amber-500/40 bg-amber-950/50 text-amber-200'
          "
        >
          <div class="font-semibold">
            {{ tr.isSuccess ? '✅ IA Respondendo Corretamente' : '⚠️ Falha ao Comunicar com a IA' }}
            @if (tr.latencyMs > 0) {
              <span class="ml-1 opacity-80">({{ tr.latencyMs }} ms)</span>
            }
          </div>
          <div class="mt-1 break-words">{{ tr.message }}</div>
        </div>
      }

      @if (errorMessage()) {
        <div class="mt-3 rounded-lg border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-300">
          {{ errorMessage() }}
        </div>
      }

      @if (saveSuccessMessage()) {
        <div class="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-2.5 text-xs text-emerald-300">
          {{ saveSuccessMessage() }}
        </div>
      }

      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          (click)="testAiConnectivity()"
          [disabled]="isTesting() || isSaving()"
          class="rounded-lg border border-slate-600 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
        >
          {{ isTesting() ? 'Testando IA...' : '⚡ Testar IA' }}
        </button>

        <button
          type="button"
          (click)="saveConfiguration()"
          [disabled]="isSaving() || isTesting()"
          class="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {{ isSaving() ? 'Salvando...' : 'Salvar Configuração de IA' }}
        </button>
      </div>
    </div>
  `,
})
export class AiProviderSettingsComponent implements OnInit {
  private readonly api = inject(DbMindApiService);

  readonly status = signal<AiProviderStatusResponse | null>(null);
  readonly provider = signal<AiProviderType>('OpenAiCodex');
  readonly authMode = signal<AiAuthMode>('SubscriptionCli');
  readonly modelName = signal<string>('gpt-4o');
  readonly apiKey = signal<string>('');

  readonly isLoggingIn = signal(false);
  readonly isTesting = signal(false);
  readonly isSaving = signal(false);
  readonly testResult = signal<AiConnectivityTestResult | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly saveSuccessMessage = signal<string | null>(null);

  readonly availableModels = computed(() => {
    return this.provider() === 'OpenAiCodex'
      ? ['gpt-4o', 'gpt-4.1', 'o3-mini', 'codex-mini-latest']
      : ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  });

  readonly currentSubscriptionStatus = computed(() => {
    const st = this.status();
    if (!st) return null;
    return this.provider() === 'OpenAiCodex' ? st.codexSubscription : st.googleSubscription;
  });

  ngOnInit(): void {
    this.loadConfig();
  }

  loadConfig(): void {
    this.api.getAiProviderConfig().subscribe({
      next: (res) => {
        this.status.set(res);
        this.provider.set(res.activeProvider);
        this.authMode.set(res.activeAuthMode);
        this.modelName.set(res.activeModelName);
      },
    });
  }

  selectProvider(nextProvider: AiProviderType): void {
    this.provider.set(nextProvider);
    this.testResult.set(null);
    this.errorMessage.set(null);
    this.saveSuccessMessage.set(null);
    this.modelName.set(nextProvider === 'OpenAiCodex' ? 'gpt-4o' : 'gemini-2.5-pro');
  }

  triggerSubscriptionLogin(): void {
    this.isLoggingIn.set(true);
    this.errorMessage.set(null);
    this.api.initiateSubscriptionLogin(this.provider()).subscribe({
      next: (subStatus) => {
        this.loadConfig();
        this.testResult.set({
          isSuccess: subStatus.isAuthenticated,
          latencyMs: 0,
          providerName: this.provider(),
          authModeName: 'SubscriptionCli',
          modelName: this.modelName(),
          message: subStatus.statusMessage,
        });
        this.isLoggingIn.set(false);
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.detail ?? 'Erro ao iniciar autenticação da assinatura.');
        this.isLoggingIn.set(false);
      },
    });
  }

  testAiConnectivity(): void {
    this.isTesting.set(true);
    this.testResult.set(null);
    this.errorMessage.set(null);
    this.saveSuccessMessage.set(null);

    this.api
      .testAiProvider({
        provider: this.provider(),
        authMode: this.authMode(),
        modelName: this.modelName(),
        apiKey: this.apiKey() || null,
      })
      .subscribe({
        next: (result) => {
          this.testResult.set(result);
          this.isTesting.set(false);
        },
        error: (err) => {
          this.errorMessage.set(err?.error?.detail ?? 'Falha ao testar comunicação com a IA.');
          this.isTesting.set(false);
        },
      });
  }

  saveConfiguration(): void {
    this.isSaving.set(true);
    this.errorMessage.set(null);
    this.saveSuccessMessage.set(null);

    this.api
      .saveAiProviderConfig({
        provider: this.provider(),
        authMode: this.authMode(),
        modelName: this.modelName(),
        apiKey: this.apiKey() || null,
      })
      .subscribe({
        next: (updated) => {
          this.status.set(updated);
          this.apiKey.set('');
          this.saveSuccessMessage.set('Configuração de IA salva e ativada com sucesso!');
          this.isSaving.set(false);
        },
        error: (err) => {
          // Never wipe apiKey field on error!
          this.errorMessage.set(
            err?.error?.detail ?? 'Falha ao salvar configuração de IA. Os campos foram mantidos.'
          );
          this.isSaving.set(false);
        },
      });
  }
}
