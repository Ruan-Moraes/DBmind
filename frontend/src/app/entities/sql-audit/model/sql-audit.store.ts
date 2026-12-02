import { Injectable, signal } from '@angular/core';
import { DatabaseType } from '../../../shared/api/dbmind-api.models';

export interface SqlAuditEntry {
  id: string;
  timestamp: Date;
  connectionName: string;
  databaseType: DatabaseType;
  sqlScript: string;
  status: 'APPROVED' | 'BLOCKED' | 'EXECUTED';
  executionTimeMs?: number;
  rowsAffected?: number;
  details: string;
}

@Injectable({ providedIn: 'root' })
export class SqlAuditStore {
  private readonly _entries = signal<SqlAuditEntry[]>([]);
  readonly entries = this._entries.asReadonly();

  recordEntry(entry: Omit<SqlAuditEntry, 'id' | 'timestamp'>): void {
    const item: SqlAuditEntry = {
      ...entry,
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      timestamp: new Date(),
    };
    this._entries.update((prev) => [item, ...prev].slice(0, 50));
  }
}
