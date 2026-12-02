import { Injectable, computed, inject, signal } from '@angular/core';
import {
  AiAuthMode,
  AiModelOptionDto,
  AiProviderStatusResponse,
  AiProviderType,
} from '../../../shared/api/dbmind-api.models';
import { DbMindApiService } from '../../../shared/api/dbmind-api.service';

export type AiConsumptionType =
  | 'SQL_GENERATION'
  | 'VOICE_REFINEMENT'
  | 'DIAGNOSTIC_INSPECTION'
  | 'CATALOG_MAPPING';

export interface ModelQuotaItem {
  id: string;
  displayName: string;
  description: string;
  provider: AiProviderType;
  providerLabel: string;
  remainingPercent: number;
  isActive: boolean;
}

const STORAGE_KEY_QUOTA = 'dbmind.aiQuotaByModel.v2';
const STORAGE_KEY_PROVIDER_QUOTA = 'dbmind.aiQuotaByProvider.v2';
const STORAGE_KEY_ACTIVE_MODEL = 'dbmind.aiActiveModel.v1';

@Injectable({ providedIn: 'root' })
export class AiQuotaStore {
  private readonly api = inject(DbMindApiService);
  private hasProbedLiveCliFallback = false;

  readonly defaultCodexModels: AiModelOptionDto[] = [
    { id: 'gpt-6.1-sol', displayName: 'GPT-6.1-Sol', description: 'OpenAI Codex Flagship (Sol 6.1)' },
    { id: 'gpt-6-astra', displayName: 'GPT-6-Astra', description: 'OpenAI Codex Reasoning (Astra 6)' },
    { id: 'gpt-6-sol', displayName: 'GPT-6-Sol', description: 'OpenAI Codex High Intelligence (Sol 6)' },
    { id: 'gpt-6-luna', displayName: 'GPT-6-Luna', description: 'OpenAI Codex Fast (Luna 6)' },
    { id: 'gpt-5.6-sol', displayName: 'GPT-5.6-Sol', description: 'OpenAI Codex (5.6 Sol)' },
    { id: 'gpt-5.6-terra', displayName: 'GPT-5.6-Terra', description: 'OpenAI Codex Deep Analysis (5.6 Terra)' },
    { id: 'gpt-5.6-luna', displayName: 'GPT-5.6-Luna', description: 'OpenAI Codex Fast (5.6 Luna)' },
    { id: 'gpt-5.4', displayName: 'GPT-5.4', description: 'OpenAI GPT-5.4' },
    { id: 'o3', displayName: 'o3', description: 'OpenAI Reasoning o3' },
  ];

  readonly defaultGoogleModels: AiModelOptionDto[] = [
    { id: 'gemini-3.1-pro', displayName: 'Gemini 3.1 Pro', description: 'Google Flagship Reasoning & SQL' },
    { id: 'gemini-3.1-flash', displayName: 'Gemini 3.1 Flash', description: 'Google High-Speed Coding' },
    { id: 'claude-3.8-sonnet', displayName: 'Claude 3.8 Sonnet', description: 'Anthropic Claude 3.8 Sonnet' },
    { id: 'claude-3.8-haiku', displayName: 'Claude 3.8 Haiku', description: 'Anthropic Claude 3.8 Haiku' },
    { id: 'claude-sonnet-4.6', displayName: 'Claude Sonnet 4.6', description: 'Anthropic Claude Sonnet 4.6' },
    { id: 'claude-opus-4.6', displayName: 'Claude Opus 4.6', description: 'Anthropic Claude Opus 4.6' },
    { id: 'gemini-3.0-pro', displayName: 'Gemini 3.0 Pro', description: 'Google Gemini 3.0 Pro' },
    { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', description: 'Google Gemini 2.5 Pro' },
  ];

  readonly activeProvider = signal<AiProviderType>('OpenAiCodex');
  readonly activeAuthMode = signal<AiAuthMode>('SubscriptionCli');
  readonly activeModelId = signal<string>('gpt-6.1-sol');

  private readonly _codexModels = signal<AiModelOptionDto[]>(this.defaultCodexModels);
  private readonly _googleModels = signal<AiModelOptionDto[]>(this.defaultGoogleModels);
  private readonly _quotaByModel = signal<Record<string, number>>(this.loadInitialQuotas());
  private readonly _quotaByProvider = signal<Record<AiProviderType, number>>(
    this.loadInitialProviderQuotas()
  );

  readonly isSwitchingModel = signal<boolean>(false);
  readonly isSyncingRealQuota = signal<boolean>(false);
  readonly quotaExhaustedAlertMessage = signal<string | null>(null);
  readonly codexResetHint = signal<string | null>(null);

  readonly allModelsWithQuota = computed<ModelQuotaItem[]>(() => {
    const activeId = this.activeModelId();
    const quotas = this._quotaByModel();
    const providerQuotas = this._quotaByProvider();

    const codex = this._codexModels().map((m) => ({
      id: m.id,
      displayName: m.displayName,
      description: m.description,
      provider: 'OpenAiCodex' as AiProviderType,
      providerLabel: 'Codex',
      remainingPercent: this.getEffectiveQuota(
        quotas,
        providerQuotas,
        'OpenAiCodex',
        m.id,
        m.remainingQuotaPercent
      ),
      isActive: m.id.toLowerCase() === activeId.toLowerCase(),
    }));
    const google = this._googleModels().map((m) => ({
      id: m.id,
      displayName: m.displayName,
      description: m.description,
      provider: 'GoogleGemini' as AiProviderType,
      providerLabel: 'Gemini / AGY',
      remainingPercent: this.getEffectiveQuota(
        quotas,
        providerQuotas,
        'GoogleGemini',
        m.id,
        m.remainingQuotaPercent
      ),
      isActive: m.id.toLowerCase() === activeId.toLowerCase(),
    }));

    return this.activeProvider() === 'OpenAiCodex'
      ? [...codex, ...google]
      : [...google, ...codex];
  });

  readonly activeModelItem = computed<ModelQuotaItem>(() => {
    const all = this.allModelsWithQuota();
    const match = all.find((m) => m.isActive);
    if (match) return match;

    const id = this.activeModelId();
    const prov = this.activeProvider();
    const remaining = this.getEffectiveQuota(
      this._quotaByModel(),
      this._quotaByProvider(),
      prov,
      id,
      null
    );
    return {
      id,
      displayName: id,
      description: 'Modelo de IA Ativo',
      provider: prov,
      providerLabel: prov === 'OpenAiCodex' ? 'Codex' : 'Gemini / AGY',
      remainingPercent: remaining,
      isActive: true,
    };
  });

  /**
   * Percentage from 100% (full quota available to consume) down to 0% (quota exhausted).
   */
  readonly activeModelQuota = computed<number>(() => this.activeModelItem().remainingPercent);
  readonly activeQuotaPercent = this.activeModelQuota;

  readonly canConsume = computed<boolean>(() => this.activeModelQuota() > 0);
  readonly isQuotaExhausted = computed<boolean>(() => this.activeModelQuota() <= 0);
  readonly isQuotaLow = computed<boolean>(() => {
    const q = this.activeModelQuota();
    return q > 0 && q <= 25;
  });

  readonly nextAvailableModel = computed<ModelQuotaItem | null>(() => {
    const all = this.allModelsWithQuota();
    const sameProviderAvailable = all.find(
      (m) => !m.isActive && m.provider === this.activeProvider() && m.remainingPercent > 0
    );
    if (sameProviderAvailable) return sameProviderAvailable;
    return all.find((m) => !m.isActive && m.remainingPercent > 0) ?? null;
  });

  constructor() {
    this.restoreSavedActiveModelLocally();
  }

  loadConfigFromBackend(): void {
    this.isSyncingRealQuota.set(true);
    this.api.getAiProviderConfig().subscribe({
      next: (res) => {
        this.syncFromExternalStatus(res);
        this.isSyncingRealQuota.set(false);
      },
      error: () => {
        this.isSyncingRealQuota.set(false);
      },
    });
  }

  refreshRealQuota(): void {
    this.hasProbedLiveCliFallback = false;
    this.loadConfigFromBackend();
  }

  syncFromExternalStatus(res: AiProviderStatusResponse): void {
    this.activeProvider.set(res.activeProvider);
    this.activeAuthMode.set(res.activeAuthMode);
    if (res.codexModels && res.codexModels.length > 0) {
      this._codexModels.set(res.codexModels);
    }
    if (res.googleModels && res.googleModels.length > 0) {
      this._googleModels.set(res.googleModels);
    }
    if (res.activeModelName) {
      this.activeModelId.set(res.activeModelName);
      this.persistActiveModelLocally(res.activeProvider, res.activeAuthMode, res.activeModelName);
    }

    // 1. If the backend returned real provider quota (from ChatGPT wham/usage or ~/.codex/sessions)
    if (res.codexQuota) {
      const pct = Math.max(0, Math.min(100, Math.round(res.codexQuota.remainingPercent)));
      this.setProviderQuota('OpenAiCodex', pct, res.codexQuota.modelRemainingPercent ?? undefined);
      if (res.codexQuota.resetAt) {
        try {
          const dt = new Date(res.codexQuota.resetAt);
          this.codexResetHint.set(
            dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          );
        } catch {
          // Ignore date parse error
        }
      } else if (pct > 0) {
        this.codexResetHint.set(null);
      }
    } else if (!this.hasProbedLiveCliFallback && res.codexSubscription?.isAuthenticated) {
      // 2. Fallback when the backend process in Rider hasn't been restarted yet with the new C# quota field:
      // Probe POST /api/v1/ai-providers/test to detect real Codex CLI usage_limit_exceeded!
      this.hasProbedLiveCliFallback = true;
      this.probeLiveProviderQuotaViaCliTest(
        'OpenAiCodex',
        res.activeProvider === 'OpenAiCodex' ? res.activeModelName : 'gpt-6.1-sol'
      );
    }

    if (res.googleQuota) {
      const pct = Math.max(0, Math.min(100, Math.round(res.googleQuota.remainingPercent)));
      this.setProviderQuota(
        'GoogleGemini',
        pct,
        res.googleQuota.modelRemainingPercent ?? undefined
      );
    }
  }

  private probeLiveProviderQuotaViaCliTest(provider: AiProviderType, modelName: string): void {
    this.isSyncingRealQuota.set(true);
    this.api
      .testAiProvider({
        provider,
        authMode: 'SubscriptionCli',
        modelName: modelName || 'gpt-6.1-sol',
        apiKey: null,
      })
      .subscribe({
        next: (testRes) => {
          this.inspectConnectivityTestResult(testRes, provider);
          this.isSyncingRealQuota.set(false);
        },
        error: (err) => {
          this.handlePotentialQuotaError(err, provider);
          this.isSyncingRealQuota.set(false);
        },
      });
  }

  inspectConnectivityTestResult(
    testRes: { isSuccess: boolean; message?: string | null },
    provider: AiProviderType
  ): void {
    const msg = String(testRes?.message ?? '');
    if (!testRes.isSuccess && this.isQuotaExhaustedText(msg)) {
      const matchTime = msg.match(/try again at\s+([0-9]{1,2}:[0-9]{2}\s*(?:AM|PM)?)/i);
      if (matchTime?.[1] && provider === 'OpenAiCodex') {
        this.codexResetHint.set(matchTime[1].trim());
      }
      this.setProviderQuota(provider, 0);
      this.ensureQuotaAvailableForExecution();
    } else if (testRes.isSuccess) {
      // If it succeeded and was previously marked 0%, restore if needed
      if (this._quotaByProvider()[provider] <= 0) {
        this.setProviderQuota(provider, 100);
      }
    }
  }

  setProviderQuota(
    provider: AiProviderType,
    remainingPercent: number,
    modelOverrides?: Record<string, number>
  ): void {
    const clamped = Math.max(0, Math.min(100, Math.round(remainingPercent)));

    this._quotaByProvider.update((prev) => {
      const updated = { ...prev, [provider]: clamped };
      this.saveProviderQuotasToStorage(updated);
      return updated;
    });

    const targetModels =
      provider === 'OpenAiCodex' ? this._codexModels() : this._googleModels();

    this._quotaByModel.update((prev) => {
      const updated = { ...prev };
      for (const m of targetModels) {
        const key = m.id.toLowerCase();
        const specific = modelOverrides?.[key];
        updated[key] =
          typeof specific === 'number' ? Math.min(clamped, specific) : clamped;
      }
      this.saveQuotasToStorage(updated);
      return updated;
    });

    if (clamped <= 0 && this.activeProvider() === provider) {
      this.ensureQuotaAvailableForExecution();
    } else if (clamped > 0 && this.activeProvider() === provider) {
      this.quotaExhaustedAlertMessage.set(null);
    }
  }

  selectModel(modelId: string, provider?: AiProviderType): void {
    const targetProvider = provider ?? this.inferProviderForModel(modelId);
    const currentAuth = this.activeAuthMode();

    this.activeProvider.set(targetProvider);
    this.activeModelId.set(modelId);
    this.quotaExhaustedAlertMessage.set(null);
    this.persistActiveModelLocally(targetProvider, currentAuth, modelId);

    this.isSwitchingModel.set(true);
    this.api
      .saveAiProviderConfig({
        provider: targetProvider,
        authMode: currentAuth,
        modelName: modelId,
        apiKey: null,
      })
      .subscribe({
        next: (updated) => {
          this.syncFromExternalStatus(updated);
          this.isSwitchingModel.set(false);
        },
        error: () => {
          this.isSwitchingModel.set(false);
        },
      });
  }

  switchToNextAvailableModel(): ModelQuotaItem | null {
    const candidate = this.nextAvailableModel();
    if (!candidate) {
      return null;
    }
    this.selectModel(candidate.id, candidate.provider);
    return candidate;
  }

  /**
   * Checks if the active model has available quota (> 0%).
   * If at 0%, sets a clear warning message and returns false.
   */
  ensureQuotaAvailableForExecution(): boolean {
    if (this.canConsume()) {
      this.quotaExhaustedAlertMessage.set(null);
      return true;
    }

    const active = this.activeModelItem();
    const alternative = this.nextAvailableModel();
    const altHint = alternative
      ? ` Selecione "${alternative.displayName}" (${alternative.remainingPercent}% disponível) no canto inferior esquerdo ou clique em "Alternar para Modelo com Cota".`
      : ' Restaure a cota ou configure uma nova chave de API nas Configurações.';

    this.quotaExhaustedAlertMessage.set(
      `⚠️ A cota de IA do modelo "${active.displayName}" chegou a 0% (Cota Esgotada).${altHint}`
    );
    return false;
  }

  /**
   * Consumes quota after an AI operation.
   * Starts at 100% (can consume) and decreases toward 0% (quota exhausted).
   */
  consumeQuota(operation: AiConsumptionType, modelOverride?: string): void {
    const targetId = (modelOverride || this.activeModelId()).toLowerCase();
    const provider = this.inferProviderForModel(targetId);
    const cost = this.calculateConsumptionCost(targetId, operation);

    this._quotaByModel.update((prev) => {
      const current = this.getEffectiveQuota(
        prev,
        this._quotaByProvider(),
        provider,
        targetId,
        null
      );
      const nextVal = Math.max(0, current - cost);
      const updated = { ...prev, [targetId]: nextVal };
      this.saveQuotasToStorage(updated);
      return updated;
    });

    if (this.activeModelQuota() <= 0) {
      this.ensureQuotaAvailableForExecution();
    }
  }

  /**
   * Inspects backend errors for HTTP 429 / Quota Exhausted / Usage Limit / Rate Limit patterns
   * and automatically marks the provider/model quota as 0% if triggered.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handlePotentialQuotaError(err: any, providerOverride?: AiProviderType): boolean {
    const status = err?.status;
    const rawDetail = String(
      err?.error?.detail ?? err?.error?.message ?? err?.message ?? ''
    );

    if (status === 429 || this.isQuotaExhaustedText(rawDetail)) {
      const targetProvider = providerOverride ?? this.activeProvider();
      const matchTime = rawDetail.match(/try again at\s+([0-9]{1,2}:[0-9]{2}\s*(?:AM|PM)?)/i);
      if (matchTime?.[1] && targetProvider === 'OpenAiCodex') {
        this.codexResetHint.set(matchTime[1].trim());
      }
      this.setProviderQuota(targetProvider, 0);
      return true;
    }
    return false;
  }

  isQuotaExhaustedText(text: string): boolean {
    const lower = text.toLowerCase();
    return (
      lower.includes('429') ||
      lower.includes('usage limit') ||
      lower.includes('usage_limit_exceeded') ||
      lower.includes('hit your usage limit') ||
      lower.includes('out of codex messages') ||
      lower.includes('quota') ||
      lower.includes('insufficient_quota') ||
      lower.includes('resource_exhausted') ||
      lower.includes('rate_limit') ||
      lower.includes('rate limit') ||
      lower.includes('cota esgotada')
    );
  }

  markModelQuotaExhausted(modelId?: string): void {
    const targetId = (modelId || this.activeModelId()).toLowerCase();
    const provider = this.inferProviderForModel(targetId);
    if (this.activeAuthMode() === 'SubscriptionCli') {
      this.setProviderQuota(provider, 0);
      return;
    }

    this._quotaByModel.update((prev) => {
      const updated = { ...prev, [targetId]: 0 };
      this.saveQuotasToStorage(updated);
      return updated;
    });
    this.ensureQuotaAvailableForExecution();
  }

  restoreModelQuota(modelId?: string): void {
    const targetId = (modelId || this.activeModelId()).toLowerCase();
    const provider = this.inferProviderForModel(targetId);

    this._quotaByProvider.update((prev) => {
      const updated = { ...prev, [provider]: 100 };
      this.saveProviderQuotasToStorage(updated);
      return updated;
    });

    const targetModels =
      provider === 'OpenAiCodex' ? this._codexModels() : this._googleModels();

    this._quotaByModel.update((prev) => {
      const updated = { ...prev, [targetId]: 100 };
      for (const m of targetModels) {
        updated[m.id.toLowerCase()] = 100;
      }
      this.saveQuotasToStorage(updated);
      return updated;
    });

    this.quotaExhaustedAlertMessage.set(null);
  }

  restoreAllModelsQuota(): void {
    const resetProv: Record<AiProviderType, number> = {
      OpenAiCodex: 100,
      GoogleGemini: 100,
    };
    this._quotaByProvider.set(resetProv);
    this.saveProviderQuotasToStorage(resetProv);
    this._quotaByModel.set({});
    this.saveQuotasToStorage({});
    this.quotaExhaustedAlertMessage.set(null);
  }

  private calculateConsumptionCost(modelId: string, operation: AiConsumptionType): number {
    const isLightweight =
      modelId.includes('luna') ||
      modelId.includes('flash') ||
      modelId.includes('haiku') ||
      modelId.includes('mini');

    const isFlagship =
      modelId.includes('6.1') ||
      modelId.includes('astra') ||
      modelId.includes('opus') ||
      modelId.includes('3.1-pro') ||
      modelId.includes('terra');

    switch (operation) {
      case 'VOICE_REFINEMENT':
        return isLightweight ? 2 : 4;
      case 'CATALOG_MAPPING':
        return isLightweight ? 3 : 6;
      case 'DIAGNOSTIC_INSPECTION':
        return isFlagship ? 10 : isLightweight ? 4 : 7;
      case 'SQL_GENERATION':
      default:
        return isFlagship ? 10 : isLightweight ? 5 : 8;
    }
  }

  private inferProviderForModel(modelId: string): AiProviderType {
    const lower = modelId.toLowerCase();
    if (lower.includes('gemini') || lower.includes('claude')) {
      return 'GoogleGemini';
    }
    return 'OpenAiCodex';
  }

  private getEffectiveQuota(
    modelMap: Record<string, number>,
    providerMap: Record<AiProviderType, number>,
    provider: AiProviderType,
    modelId: string,
    backendModelPct?: number | null
  ): number {
    const key = modelId.toLowerCase();
    const provPct =
      typeof providerMap[provider] === 'number' && !Number.isNaN(providerMap[provider])
        ? Math.max(0, Math.min(100, Math.round(providerMap[provider])))
        : 100;

    if (typeof backendModelPct === 'number' && !Number.isNaN(backendModelPct)) {
      return Math.max(0, Math.min(provPct, Math.round(backendModelPct)));
    }

    const val = modelMap[key];
    if (typeof val === 'number' && !Number.isNaN(val)) {
      return Math.max(0, Math.min(provPct, Math.round(val)));
    }

    return provPct;
  }

  private loadInitialProviderQuotas(): Record<AiProviderType, number> {
    const fallback: Record<AiProviderType, number> = {
      OpenAiCodex: 100,
      GoogleGemini: 100,
    };
    if (typeof localStorage === 'undefined') return fallback;
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PROVIDER_QUOTA);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<AiProviderType, number>>;
        return {
          OpenAiCodex:
            typeof parsed.OpenAiCodex === 'number' ? parsed.OpenAiCodex : 100,
          GoogleGemini:
            typeof parsed.GoogleGemini === 'number' ? parsed.GoogleGemini : 100,
        };
      }
    } catch {
      // Ignore storage error
    }
    return fallback;
  }

  private saveProviderQuotasToStorage(map: Record<AiProviderType, number>): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY_PROVIDER_QUOTA, JSON.stringify(map));
    } catch {
      // Ignore storage error
    }
  }

  private loadInitialQuotas(): Record<string, number> {
    if (typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(STORAGE_KEY_QUOTA);
      if (raw) {
        return JSON.parse(raw) as Record<string, number>;
      }
    } catch {
      // Ignore storage error
    }
    return {};
  }

  private saveQuotasToStorage(map: Record<string, number>): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY_QUOTA, JSON.stringify(map));
    } catch {
      // Ignore storage error
    }
  }

  private persistActiveModelLocally(
    provider: AiProviderType,
    authMode: AiAuthMode,
    modelName: string
  ): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(
        STORAGE_KEY_ACTIVE_MODEL,
        JSON.stringify({ provider, authMode, modelName })
      );
    } catch {
      // Ignore
    }
  }

  private restoreSavedActiveModelLocally(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY_ACTIVE_MODEL);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          provider?: AiProviderType;
          authMode?: AiAuthMode;
          modelName?: string;
        };
        if (parsed.provider) this.activeProvider.set(parsed.provider);
        if (parsed.authMode) this.activeAuthMode.set(parsed.authMode);
        if (parsed.modelName) this.activeModelId.set(parsed.modelName);
      }
    } catch {
      // Ignore
    }
  }
}
