export type DatabaseType = 'POSTGRES' | 'SQLSERVER';
export type AiProviderType = 'OpenAiCodex' | 'GoogleGemini';
export type AiAuthMode = 'SubscriptionCli' | 'ApiKey';

export interface RegisterConnectionRequest {
  name: string;
  databaseType: DatabaseType;
  host: string;
  port: number;
  databaseName: string;
  username: string;
  password: string;
  encryptSsl: boolean;
}

export interface TestConnectionRequest {
  databaseType: DatabaseType;
  host: string;
  port: number;
  databaseName: string;
  username: string;
  password: string;
  encryptSsl: boolean;
}

export interface ConnectionTestResult {
  isReachable: boolean;
  latencyMs: number;
  message: string;
}

export interface ConnectionResponse {
  id: string;
  name: string;
  databaseType: DatabaseType;
  maskedHost: string;
  databaseName: string;
  createdAt: string;
}

export interface SubscriptionSessionStatus {
  isAuthenticated: boolean;
  statusMessage: string;
  credentialSource?: string | null;
}

export interface AiModelOptionDto {
  id: string;
  displayName: string;
  description: string;
  remainingQuotaPercent?: number | null;
}

export interface ProviderQuotaStatusDto {
  provider: AiProviderType;
  remainingPercent: number;
  usedPercent: number;
  isExhausted: boolean;
  planType?: string | null;
  resetAt?: string | null;
  statusMessage?: string | null;
  modelRemainingPercent?: Record<string, number> | null;
}

export interface AiProviderStatusResponse {
  activeProvider: AiProviderType;
  activeAuthMode: AiAuthMode;
  activeModelName: string;
  hasSavedApiKey: boolean;
  maskedApiKey?: string | null;
  codexSubscription: SubscriptionSessionStatus;
  googleSubscription: SubscriptionSessionStatus;
  codexModels?: AiModelOptionDto[];
  googleModels?: AiModelOptionDto[];
  codexQuota?: ProviderQuotaStatusDto | null;
  googleQuota?: ProviderQuotaStatusDto | null;
}

export interface SaveAiProviderConfigRequest {
  provider: AiProviderType;
  authMode: AiAuthMode;
  modelName: string;
  apiKey?: string | null;
}

export interface AiConnectivityTestResult {
  isSuccess: boolean;
  latencyMs: number;
  providerName: string;
  authModeName: string;
  modelName: string;
  message: string;
}

export interface SqlFirewallViolationDto {
  code: string;
  message: string;
  line: number;
  column: number;
}

export interface SqlValidationResponse {
  isApproved: boolean;
  databaseType: DatabaseType;
  detectedTempTables: string[];
  violations: SqlFirewallViolationDto[];
}

export interface SanitizedSchemaResponse {
  connectionId: string;
  databaseType: DatabaseType;
  ddlContext: string;
  tableCount: number;
}

export interface SuggestedColumnQueryDto {
  title: string;
  sqlScript: string;
}

export interface ColumnSemanticInsightDto {
  columnName: string;
  dataType: string;
  whyItExists: string;
  suggestedQueries: SuggestedColumnQueryDto[];
}

export interface TableSemanticInsightDto {
  schemaName: string;
  tableName: string;
  fullName: string;
  relationshipsSummary: string;
  architectureSummary: string;
  probablePurpose: string;
  columns: ColumnSemanticInsightDto[];
}

export interface DatabaseSemanticCatalogDto {
  connectionId: string;
  updatedAt: string;
  batchCountProcessed: number;
  tables: TableSemanticInsightDto[];
}

export interface DiagnosticInspectionResultDto {
  executedAt: string;
  executionTimeMs: number;
  rowsReturned: number;
  columns: string[];
  sampleRows: Record<string, unknown>[];
}

export type DiagnosticActionStatus = 'PENDING' | 'INSPECTED' | 'APPLIED';
export type DiagnosticAiVerdict = 'PENDING' | 'RECOMMENDED' | 'OPTIONAL' | 'NOT_NEEDED';

export interface DiagnosticActionRecordDto {
  id: string;
  connectionId: string;
  ruleKey: string;
  category: 'PERFORMANCE' | 'SECURITY' | 'INDEXING';
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  targetObject: string;
  explanation: string;
  pendingActionExplanation: string;
  expectedGain: string;
  analysisSql: string;
  aiInspectionPrompt: string;
  recommendedSql: string;
  status: DiagnosticActionStatus;
  aiVerdict: DiagnosticAiVerdict;
  aiEvaluationSummary?: string | null;
  lastInspectionSqlExecuted?: string | null;
  lastInspectionResult?: DiagnosticInspectionResultDto | null;
  appliedSqlScript?: string | null;
  implementationNotes?: string | null;
  appliedExecutionTimeMs?: number | null;
  isNewlyDiscovered: boolean;
  createdAt: string;
  inspectedAt?: string | null;
  appliedAt?: string | null;
  updatedAt: string;
}

export interface AnalyzeDiagnosticsResponseDto {
  connectionId: string;
  databaseType: DatabaseType;
  totalItemsCount: number;
  newlyDiscoveredCount: number;
  appliedCount: number;
  inspectedCount: number;
  items: DiagnosticActionRecordDto[];
}

export interface RunDiagnosticInspectionRequest {
  ruleKey: string;
  analysisSql: string;
  aiInspectionPrompt: string;
  proposedRemediationSql: string;
  runAiEvaluation: boolean;
}

export interface ImplementDiagnosticRemediationRequest {
  ruleKey: string;
  remediationSql: string;
}

export interface GenerateAiSqlRequest {
  connectionId: string;
  userPrompt: string;
}

export interface RefineVoiceResponse {
  rawTranscript: string;
  refinedPrompt: string;
  modelUsed: string;
}

export interface GenerateAiSqlResponse {
  connectionId: string;
  databaseType: DatabaseType;
  schemaTableCount: number;
  generatedSql: string;
  firewallValidation: SqlFirewallValidationDto;
}

export type SqlFirewallValidationDto = SqlValidationResponse;

export interface ExecuteValidatedSqlRequest {
  connectionId: string;
  sqlScript: string;
}

export interface AiQueryExecutionRequest {
  connectionId: string;
  userPrompt: string;
  executeQuery: boolean;
}

export interface AiQueryExecutionResponse {
  connectionId: string;
  generatedSql: string;
  firewallValidation: SqlValidationResponse;
  rowsAffected: number;
  executionTimeMs: number;
  columns: string[];
  data: Record<string, unknown>[];
}

export interface ProblemDetailsError {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  violations?: SqlFirewallViolationDto[];
}
