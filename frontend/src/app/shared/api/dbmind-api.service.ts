import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AiConnectivityTestResult,
  AiProviderStatusResponse,
  AiProviderType,
  AiQueryExecutionRequest,
  AiQueryExecutionResponse,
  AnalyzeDiagnosticsResponseDto,
  ConnectionResponse,
  ConnectionTestResult,
  DatabaseSemanticCatalogDto,
  DatabaseType,
  DiagnosticActionRecordDto,
  ExecuteValidatedSqlRequest,
  GenerateAiSqlRequest,
  GenerateAiSqlResponse,
  ImplementDiagnosticRemediationRequest,
  RefineVoiceResponse,
  RegisterConnectionRequest,
  RunDiagnosticInspectionRequest,
  SanitizedSchemaResponse,
  SaveAiProviderConfigRequest,
  SqlValidationResponse,
  SubscriptionSessionStatus,
  TestConnectionRequest,
} from './dbmind-api.models';

@Injectable({ providedIn: 'root' })
export class DbMindApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = '/api/v1';

  // Connection Vault
  listConnections(): Observable<ConnectionResponse[]> {
    return this.http.get<ConnectionResponse[]>(`${this.baseUrl}/connections`);
  }

  testConnection(payload: TestConnectionRequest): Observable<ConnectionTestResult> {
    return this.http.post<ConnectionTestResult>(`${this.baseUrl}/connections/test`, payload);
  }

  registerConnection(payload: RegisterConnectionRequest): Observable<ConnectionResponse> {
    return this.http.post<ConnectionResponse>(`${this.baseUrl}/connections`, payload);
  }

  deleteConnection(connectionId: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/connections/${connectionId}`);
  }

  getSanitizedSchema(connectionId: string): Observable<SanitizedSchemaResponse> {
    return this.http.get<SanitizedSchemaResponse>(
      `${this.baseUrl}/connections/${connectionId}/schema`
    );
  }

  getSemanticCatalog(connectionId: string): Observable<DatabaseSemanticCatalogDto> {
    return this.http.get<DatabaseSemanticCatalogDto>(
      `${this.baseUrl}/connections/${connectionId}/semantic-catalog`
    );
  }

  refreshSemanticCatalog(connectionId: string): Observable<DatabaseSemanticCatalogDto> {
    return this.http.post<DatabaseSemanticCatalogDto>(
      `${this.baseUrl}/connections/${connectionId}/semantic-catalog/refresh`,
      {}
    );
  }

  // AI Diagnostics, Inspection & Persistent Remediation History
  listDiagnostics(connectionId: string): Observable<DiagnosticActionRecordDto[]> {
    return this.http.get<DiagnosticActionRecordDto[]>(
      `${this.baseUrl}/connections/${connectionId}/diagnostics`
    );
  }

  analyzeDiagnostics(
    connectionId: string,
    isReanalysis: boolean
  ): Observable<AnalyzeDiagnosticsResponseDto> {
    return this.http.post<AnalyzeDiagnosticsResponseDto>(
      `${this.baseUrl}/connections/${connectionId}/diagnostics/analyze`,
      { isReanalysis }
    );
  }

  runDiagnosticInspection(
    connectionId: string,
    payload: RunDiagnosticInspectionRequest
  ): Observable<DiagnosticActionRecordDto> {
    return this.http.post<DiagnosticActionRecordDto>(
      `${this.baseUrl}/connections/${connectionId}/diagnostics/inspect`,
      payload
    );
  }

  implementDiagnosticRemediation(
    connectionId: string,
    payload: ImplementDiagnosticRemediationRequest
  ): Observable<DiagnosticActionRecordDto> {
    return this.http.post<DiagnosticActionRecordDto>(
      `${this.baseUrl}/connections/${connectionId}/diagnostics/implement`,
      payload
    );
  }

  // AI Provider Configuration (Codex / Google Gemini via Subscription or API Key)
  getAiProviderConfig(): Observable<AiProviderStatusResponse> {
    return this.http.get<AiProviderStatusResponse>(`${this.baseUrl}/ai-providers/config`);
  }

  saveAiProviderConfig(payload: SaveAiProviderConfigRequest): Observable<AiProviderStatusResponse> {
    return this.http.post<AiProviderStatusResponse>(`${this.baseUrl}/ai-providers/config`, payload);
  }

  testAiProvider(payload: SaveAiProviderConfigRequest): Observable<AiConnectivityTestResult> {
    return this.http.post<AiConnectivityTestResult>(`${this.baseUrl}/ai-providers/test`, payload);
  }

  initiateSubscriptionLogin(provider: AiProviderType): Observable<SubscriptionSessionStatus> {
    return this.http.post<SubscriptionSessionStatus>(
      `${this.baseUrl}/ai-providers/subscription-login`,
      { provider }
    );
  }

  // SQL Firewall AST & Execution
  validateSqlPreFlight(sqlScript: string, databaseType: DatabaseType): Observable<SqlValidationResponse> {
    return this.http.post<SqlValidationResponse>(`${this.baseUrl}/sql-firewall/validate`, {
      sqlScript,
      databaseType,
    });
  }

  executeValidatedSql(payload: ExecuteValidatedSqlRequest): Observable<AiQueryExecutionResponse> {
    return this.http.post<AiQueryExecutionResponse>(`${this.baseUrl}/sql-firewall/execute`, payload);
  }

  refineVoiceTranscript(rawTranscript: string, locale: string): Observable<RefineVoiceResponse> {
    return this.http.post<RefineVoiceResponse>(`${this.baseUrl}/ai-query/refine-voice`, {
      rawTranscript,
      locale,
    });
  }

  generateAiSql(payload: GenerateAiSqlRequest): Observable<GenerateAiSqlResponse> {
    return this.http.post<GenerateAiSqlResponse>(`${this.baseUrl}/ai-query/generate`, payload);
  }

  generateAndExecuteAiSql(payload: AiQueryExecutionRequest): Observable<AiQueryExecutionResponse> {
    return this.http.post<AiQueryExecutionResponse>(
      `${this.baseUrl}/ai-query/generate-and-execute`,
      payload
    );
  }
}
