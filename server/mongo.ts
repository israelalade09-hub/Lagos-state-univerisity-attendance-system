import { MongoClient } from 'mongodb';
import type { Db } from 'mongodb';
import type {
  PersistedData,
  ServerAttendance,
  ServerAuditEntry,
  ServerFraudFlag,
  ServerPolicySettings,
  ServerRebindRequest,
  ServerReverifyPrompt,
  ServerSession,
  ServerUser,
} from './store.ts';

export type MongoConnectionStatus = 'connected' | 'fallback' | 'connecting';

export interface MongoHealthReport {
  status: MongoConnectionStatus;
  configured: boolean;
  dbName: string;
  latencyMs: number | null;
  detail: string;
  collections: {
    users: number;
    sessions: number;
    attendance: number;
    fraudFlags: number;
    rebindRequests: number;
    auditLog: number;
  } | null;
}

interface SystemConfigDoc {
  _id: 'global';
  itAdminClaimedHash: string | null;
  policySettings: ServerPolicySettings;
  reverifyPrompt: ServerReverifyPrompt | null;
  updatedAt: string;
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Unable to reach MongoDB.';
  const redacted = raw.replace(/mongodb(\+srv)?:\/\/[^\s@]+@[^\s/]+/gi, 'mongodb://[redacted]');
  if (/bad auth|authentication failed|auth failed/i.test(redacted)) {
    return 'bad auth — verify your MongoDB username & password in Settings -> Secrets and confirm the user exists in Atlas Database Access.';
  }
  if (/tlsv1 alert internal error|alert number 80|ssl routines/i.test(redacted)) {
    return 'TLS handshake rejected by Atlas — add 0.0.0.0/0 (Allow Access from Anywhere) under MongoDB Atlas -> Network Access.';
  }
  if (/server selection timed out|etimedout|econnrefused/i.test(redacted)) {
    return 'connection timed out — in MongoDB Atlas -> Network Access, allow 0.0.0.0/0 and confirm the cluster is active (not paused).';
  }
  if (/enotfound|querysrv|eai_again/i.test(redacted)) {
    return 'cluster hostname not found — verify the mongodb+srv:// host in Settings -> Secrets.';
  }
  return redacted.slice(0, 220);
}

interface NormalizedMongoConfig {
  uri: string | null;
  dbNameFromUri: string | null;
  diagnostic: string | null;
}

function encodeMongoCredentialPart(raw: string): string {
  // If already cleanly percent-encoded with no raw reserved characters, keep as-is
  if (/%[0-9A-Fa-f]{2}/.test(raw) && !/[@:/?#\[\]\s]/.test(raw)) {
    return raw;
  }
  // Otherwise decode safely once (to avoid double-encoding) and re-encode strictly
  try {
    return encodeURIComponent(decodeURIComponent(raw));
  } catch {
    return encodeURIComponent(raw);
  }
}

function normalizeMongoUri(rawEnv: string | undefined): NormalizedMongoConfig {
  if (!rawEnv) return { uri: null, dbNameFromUri: null, diagnostic: 'MONGODB_URI secret not configured yet.' };
  let cleaned = rawEnv.trim();

  // Strip accidental "MONGODB_URI=" prefix if pasted directly from a .env snippet
  cleaned = cleaned.replace(/^MONGODB_URI\s*=\s*/i, '').trim();

  // Strip accidental surrounding single or double quotes
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  // Strip any accidental embedded newlines/whitespace
  cleaned = cleaned.replace(/\r?\n/g, '').trim();

  if (!cleaned) {
    return { uri: null, dbNameFromUri: null, diagnostic: 'MONGODB_URI secret is empty.' };
  }
  const match = cleaned.match(/^(mongodb(?:\+srv)?:\/\/)(.+)$/i);
  if (!match) {
    return {
      uri: null,
      dbNameFromUri: null,
      diagnostic: 'MONGODB_URI must start with mongodb:// or mongodb+srv://.',
    };
  }

  const scheme = match[1];
  const rest = match[2];

  // Find the LAST '@' before any query string so '/', '?', or '@' inside a password won't break parsing
  const queryIdx = rest.indexOf('?retryWrites=');
  const searchBound = queryIdx !== -1 ? rest.slice(0, queryIdx) : rest;
  const hostSeparatorAt = searchBound.lastIndexOf('@');

  let authorityAndCreds: string;
  let suffix: string;
  let creds: string | null = null;
  let hostPart: string;

  if (hostSeparatorAt !== -1) {
    creds = rest.slice(0, hostSeparatorAt);
    const afterAt = rest.slice(hostSeparatorAt + 1);
    const pathStartInHost = afterAt.search(/[/?]/);
    hostPart = pathStartInHost === -1 ? afterAt : afterAt.slice(0, pathStartInHost);
    suffix = pathStartInHost === -1 ? '' : afterAt.slice(pathStartInHost);
    authorityAndCreds = `${creds}@${hostPart}`;
  } else {
    const pathStartIdx = rest.search(/[/?]/);
    authorityAndCreds = pathStartIdx === -1 ? rest : rest.slice(0, pathStartIdx);
    hostPart = authorityAndCreds;
    suffix = pathStartIdx === -1 ? '' : rest.slice(pathStartIdx);
  }

  let dbNameFromUri: string | null = null;
  if (suffix.startsWith('/')) {
    const rawPath = suffix.slice(1).split('?')[0]?.trim() || '';
    if (rawPath && !rawPath.includes('/')) {
      dbNameFromUri = rawPath;
    }
  }

  if (creds !== null) {
    const colonIdx = creds.indexOf(':');
    if (colonIdx !== -1) {
      const rawUser = creds.slice(0, colonIdx);
      const rawPass = creds.slice(colonIdx + 1);
      if (/^<.*>$/.test(rawPass) || /<db_password>|<password>/i.test(rawPass)) {
        return {
          uri: null,
          dbNameFromUri,
          diagnostic: 'Replace the <db_password> placeholder in MONGODB_URI with your actual database user password.',
        };
      }
      if (/^<.*>$/.test(rawUser) || /<username>|<db_username>/i.test(rawUser)) {
        return {
          uri: null,
          dbNameFromUri,
          diagnostic: 'Replace the <username> placeholder in MONGODB_URI with your actual database username.',
        };
      }
      const safeUser = encodeMongoCredentialPart(rawUser);
      const safePass = encodeMongoCredentialPart(rawPass);
      cleaned = `${scheme}${safeUser}:${safePass}@${hostPart}${suffix}`;
    } else {
      cleaned = `${scheme}${authorityAndCreds}${suffix}`;
    }
  } else {
    cleaned = `${scheme}${rest}`;
  }

  return { uri: cleaned, dbNameFromUri, diagnostic: null };
}

class MongoPersistenceAdapter {
  private client: MongoClient | null = null;
  private db: Db | null = null;
  private status: MongoConnectionStatus = 'fallback';
  private dbName: string = process.env.MONGODB_DB_NAME?.trim() || 'veriroll';
  private lastError: string | null = null;
  private syncing = false;
  private pendingSnapshot: PersistedData | null = null;

  public isConfigured(): boolean {
    return Boolean(process.env.MONGODB_URI?.trim());
  }

  public isConnected(): boolean {
    return this.status === 'connected' && this.db !== null;
  }

  public async connectAndHydrate(fallbackSeed: PersistedData): Promise<PersistedData | null> {
    if (this.client) {
      await this.client.close().catch(() => undefined);
      this.client = null;
      this.db = null;
    }

    const normalized = normalizeMongoUri(process.env.MONGODB_URI);
    this.dbName = process.env.MONGODB_DB_NAME?.trim() || normalized.dbNameFromUri || 'veriroll';

    if (!normalized.uri) {
      this.status = 'fallback';
      this.lastError = normalized.diagnostic ?? 'MONGODB_URI secret not configured yet.';
      if (this.isConfigured()) {
        console.warn(`MongoDB config issue (${this.lastError}) — running on local fallback store.`);
      }
      return null;
    }

    this.status = 'connecting';
    try {
      const client = new MongoClient(normalized.uri, {
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
      });
      await client.connect();
      const db = client.db(this.dbName);
      await db.command({ ping: 1 });

      this.client = client;
      this.db = db;

      await this.ensureIndexes(db);

      const userCount = await db.collection<ServerUser>('users').countDocuments();
      if (userCount === 0) {
        await this.writeFullSnapshot(db, fallbackSeed);
        this.status = 'connected';
        this.lastError = null;
        console.log(`MongoDB connected (${this.dbName}) — initial collections seeded.`);
        return fallbackSeed;
      }

      const [
        configDoc,
        users,
        sessions,
        attendance,
        fraudFlags,
        rebindRequests,
        auditLog,
      ] = await Promise.all([
        db.collection<SystemConfigDoc>('system_config').findOne({ _id: 'global' }),
        db.collection<ServerUser>('users').find({}, { projection: { _id: 0 } }).toArray(),
        db.collection<ServerSession>('sessions').find({}, { projection: { _id: 0 } }).toArray(),
        db.collection<ServerAttendance>('attendance').find({}, { projection: { _id: 0 } }).toArray(),
        db.collection<ServerFraudFlag>('fraud_flags').find({}, { projection: { _id: 0 } }).toArray(),
        db.collection<ServerRebindRequest>('rebind_requests').find({}, { projection: { _id: 0 } }).toArray(),
        db
          .collection<ServerAuditEntry>('audit_log')
          .find({}, { projection: { _id: 0 } })
          .sort({ timestamp: 1, id: 1 })
          .toArray(),
      ]);

      this.status = 'connected';
      this.lastError = null;
      console.log(`MongoDB connected (${this.dbName}) — loaded ${users.length} users, ${auditLog.length} audit entries.`);

      return {
        itAdminClaimedHash: configDoc?.itAdminClaimedHash ?? fallbackSeed.itAdminClaimedHash,
        policySettings: configDoc?.policySettings ?? fallbackSeed.policySettings,
        reverifyPrompt: configDoc?.reverifyPrompt ?? null,
        users: users as ServerUser[],
        sessions: (sessions.length > 0 ? sessions : fallbackSeed.sessions) as ServerSession[],
        attendance: attendance as ServerAttendance[],
        fraudFlags: fraudFlags as ServerFraudFlag[],
        rebindRequests: rebindRequests as ServerRebindRequest[],
        auditLog: (auditLog.length > 0 ? auditLog : fallbackSeed.auditLog) as ServerAuditEntry[],
      };
    } catch (err) {
      this.status = 'fallback';
      this.lastError = sanitizeErrorMessage(err);
      this.db = null;
      if (this.client) {
        await this.client.close().catch(() => undefined);
        this.client = null;
      }
      console.warn(`MongoDB unavailable (${this.lastError}) — running on local fallback store.`);
      return null;
    }
  }

  private async ensureIndexes(db: Db): Promise<void> {
    const tasks = [
      db.collection('users').createIndex({ id: 1 }, { unique: true }),
      db.collection('users').createIndex({ email: 1 }, { unique: true }),
      db.collection('users').createIndex({ universityId: 1 }, { unique: true }),
      db.collection('users').createIndex(
        { matricNumber: 1 },
        { unique: true, partialFilterExpression: { matricNumber: { $type: 'string' } } }
      ),
      db.collection('users').createIndex(
        { phone: 1 },
        { unique: true, partialFilterExpression: { phone: { $type: 'string' } } }
      ),
      db.collection('sessions').createIndex({ id: 1 }, { unique: true }),
      db.collection('attendance').createIndex({ id: 1 }, { unique: true }),
      db.collection('attendance').createIndex({ sessionId: 1, userId: 1 }),
      db.collection('fraud_flags').createIndex({ id: 1 }, { unique: true }),
      db.collection('rebind_requests').createIndex({ id: 1 }, { unique: true }),
      db.collection('audit_log').createIndex({ id: 1 }, { unique: true }),
    ];
    const results = await Promise.allSettled(tasks);
    for (const r of results) {
      if (r.status === 'rejected') {
        console.warn('MongoDB index warning:', sanitizeErrorMessage(r.reason));
      }
    }
  }

  private async writeFullSnapshot(db: Db, data: PersistedData): Promise<void> {
    const configDoc: SystemConfigDoc = {
      _id: 'global',
      itAdminClaimedHash: data.itAdminClaimedHash,
      policySettings: data.policySettings,
      reverifyPrompt: data.reverifyPrompt,
      updatedAt: new Date().toISOString(),
    };

    const ops: Promise<unknown>[] = [
      db.collection<SystemConfigDoc>('system_config').replaceOne({ _id: 'global' }, configDoc, { upsert: true }),
    ];

    if (data.users.length > 0) {
      ops.push(
        db.collection('users').bulkWrite(
          data.users.map((doc) => ({
            replaceOne: { filter: { id: doc.id }, replacement: { ...doc }, upsert: true },
          })),
          { ordered: false }
        )
      );
    }

    if (data.sessions.length > 0) {
      ops.push(
        db.collection('sessions').bulkWrite(
          data.sessions.map((doc) => ({
            replaceOne: { filter: { id: doc.id }, replacement: { ...doc }, upsert: true },
          })),
          { ordered: false }
        )
      );
    }

    if (data.attendance.length > 0) {
      // Remove any replaced session+user entries and upsert current records cleanly
      ops.push(
        db.collection('attendance').bulkWrite(
          data.attendance.map((doc) => ({
            replaceOne: { filter: { id: doc.id }, replacement: { ...doc }, upsert: true },
          })),
          { ordered: false }
        )
      );
    }

    if (data.fraudFlags.length > 0) {
      ops.push(
        db.collection('fraud_flags').bulkWrite(
          data.fraudFlags.map((doc) => ({
            replaceOne: { filter: { id: doc.id }, replacement: { ...doc }, upsert: true },
          })),
          { ordered: false }
        )
      );
    }

    if (data.rebindRequests.length > 0) {
      ops.push(
        db.collection('rebind_requests').bulkWrite(
          data.rebindRequests.map((doc) => ({
            replaceOne: { filter: { id: doc.id }, replacement: { ...doc }, upsert: true },
          })),
          { ordered: false }
        )
      );
    }

    if (data.auditLog.length > 0) {
      // Append-only insert for immutable audit entries (ignore duplicates)
      ops.push(
        db.collection('audit_log').bulkWrite(
          data.auditLog.map((doc) => ({
            updateOne: {
              filter: { id: doc.id },
              update: { $setOnInsert: { ...doc } },
              upsert: true,
            },
          })),
          { ordered: false }
        )
      );
    }

    await Promise.all(ops);
  }

  public async deleteStudentCascade(userId: string): Promise<void> {
    await this.deleteAccountCascade(userId, 'student');
  }

  public async deleteAccountCascade(userId: string, role: 'student' | 'teacher' | 'it'): Promise<void> {
    if (!this.isConnected() || !this.db) return;
    try {
      const ops: Promise<unknown>[] = [
        this.db.collection('users').deleteOne({ id: userId }),
      ];
      if (role === 'student') {
        ops.push(
          this.db.collection('attendance').deleteMany({ userId }),
          this.db.collection('fraud_flags').deleteMany({ userId }),
          this.db.collection('rebind_requests').deleteMany({ userId }),
          this.db.collection('sessions').updateMany(
            { enrolledStudentIds: userId },
            { $pull: { enrolledStudentIds: userId } } as unknown as Record<string, unknown>
          )
        );
      }
      await Promise.all(ops);
    } catch (err) {
      this.lastError = sanitizeErrorMessage(err);
    }
  }

  public async listAllAccounts(): Promise<ServerUser[] | null> {
    if (!this.isConnected() || !this.db) return null;
    try {
      const docs = await this.db
        .collection<ServerUser>('users')
        .find({}, { projection: { _id: 0 } })
        .toArray();
      return docs as ServerUser[];
    } catch (err) {
      this.lastError = sanitizeErrorMessage(err);
      return null;
    }
  }

  public async listITAccounts(): Promise<ServerUser[] | null> {
    if (!this.isConnected() || !this.db) return null;
    try {
      const docs = await this.db
        .collection<ServerUser>('users')
        .find({ role: 'it' }, { projection: { _id: 0 } })
        .toArray();
      return docs as ServerUser[];
    } catch (err) {
      this.lastError = sanitizeErrorMessage(err);
      return null;
    }
  }

  public queueSync(data: PersistedData): void {
    if (!this.isConnected() || !this.db) return;
    // Clone cheaply to avoid mutation races during async flush
    this.pendingSnapshot = JSON.parse(JSON.stringify(data)) as PersistedData;
    void this.flushQueue();
  }

  private async flushQueue(): Promise<void> {
    if (this.syncing || !this.pendingSnapshot || !this.db) return;
    this.syncing = true;
    while (this.pendingSnapshot && this.db) {
      const next = this.pendingSnapshot;
      this.pendingSnapshot = null;
      try {
        await this.writeFullSnapshot(this.db, next);
      } catch (err) {
        this.lastError = sanitizeErrorMessage(err);
      }
    }
    this.syncing = false;
  }

  public async getHealth(): Promise<MongoHealthReport> {
    const configured = this.isConfigured();
    if (!this.db || this.status !== 'connected') {
      return {
        status: this.status,
        configured,
        dbName: this.dbName,
        latencyMs: null,
        detail: configured
          ? `Fallback store active (${this.lastError ?? 'reconnecting'})`
          : 'Add MONGODB_URI in Settings -> Secrets to enable cloud MongoDB persistence',
        collections: null,
      };
    }

    const start = Date.now();
    try {
      await this.db.command({ ping: 1 });
      const latencyMs = Date.now() - start;
      const [users, sessions, attendance, fraudFlags, rebindRequests, auditLog] = await Promise.all([
        this.db.collection('users').countDocuments(),
        this.db.collection('sessions').countDocuments(),
        this.db.collection('attendance').countDocuments(),
        this.db.collection('fraud_flags').countDocuments(),
        this.db.collection('rebind_requests').countDocuments(),
        this.db.collection('audit_log').countDocuments(),
      ]);
      return {
        status: 'connected',
        configured: true,
        dbName: this.dbName,
        latencyMs,
        detail: `Connected to ${this.dbName} · ${users} users, ${attendance} check-ins, ${auditLog} audit entries`,
        collections: { users, sessions, attendance, fraudFlags, rebindRequests, auditLog },
      };
    } catch (err) {
      this.lastError = sanitizeErrorMessage(err);
      this.status = 'fallback';
      return {
        status: 'fallback',
        configured: true,
        dbName: this.dbName,
        latencyMs: null,
        detail: `MongoDB ping failed (${this.lastError}) — local fallback active`,
        collections: null,
      };
    }
  }
}

export const mongoAdapter = new MongoPersistenceAdapter();
