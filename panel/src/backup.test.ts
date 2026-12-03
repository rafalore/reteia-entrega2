/**
 * backup.test.ts - Tests for the read-only backup destination test probe (CW-141).
 *
 * Covers `testBackupConnection` with an injected exec stub (no real sftp/aws
 * CLI calls) and the Test button presence in the backups settings view.
 * Uses the __setBackupExecForTests seam instead of mock.module: the
 * child_process mock registry is process-wide in bun test and leaks into
 * unrelated suites that shell out (e.g. geo.test.ts).
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { testBackupConnection, __setBackupExecForTests } from './backup';

// Capture the execFileSync calls so each test can assert on command, args and
// stdin batch, and decide whether to simulate success or failure.
const execCalls: Array<{ cmd: string; args: string[]; input?: string; env?: any; timeout?: number }> = [];
let execFailure: { stderr?: string; message?: string } | null = null;

function stubExecFileSync(cmd: string, args: string[], opts?: any): Buffer {
  execCalls.push({ cmd, args, input: opts?.input, env: opts?.env, timeout: opts?.timeout });
  if (execFailure) {
    const err: any = new Error(execFailure.message || 'command failed');
    err.stderr = execFailure.stderr;
    throw err;
  }
  return Buffer.from('');
}

beforeEach(() => {
  execCalls.length = 0;
  execFailure = null;
  __setBackupExecForTests(stubExecFileSync as any);
});

afterEach(() => {
  __setBackupExecForTests(null);
});

const SFTP_CFG: any = {
  id: 1, provider: 'sftp', name: 'NAS', host: 'nas.example.com', port: 22,
  username: 'backup', password: 's3cr3t-pass', private_key: '', bucket: '',
  path: '/backups', region: '', enabled: 1,
};

const S3_CFG: any = {
  id: 2, provider: 's3', name: 'AWS', host: '', port: null,
  username: 'AKIAEXAMPLE', password: 'aws-secret-key', private_key: '',
  bucket: 'my-bucket', path: 'panel/backups', region: 'us-east-1', enabled: 1,
};

describe('testBackupConnection — SFTP', () => {
  it('runs read-only batch commands (pwd + ls, no put)', async () => {
    const result = await testBackupConnection(SFTP_CFG);
    expect(result.success).toBe(true);
    expect(result.path).toBe('sftp://nas.example.com:22/backups/');
    expect(execCalls).toHaveLength(1);
    const call = execCalls[0];
    expect(call.cmd).toBe('sftp');
    expect(call.args).toContain('backup@nas.example.com');
    expect(call.input).toContain('pwd');
    expect(call.input).toContain('ls "/backups"');
    expect(call.input).not.toContain('put ');
    expect(call.timeout).toBeLessThanOrEqual(60_000);
  });

  it('passes the password via SSHPASS env, never in args', async () => {
    const result = await testBackupConnection(SFTP_CFG);
    expect(result.success).toBe(true);
    const call = execCalls[0];
    expect(call.env.SSHPASS).toBe('s3cr3t-pass');
    expect(call.args.join(' ')).not.toContain('s3cr3t-pass');
    expect(call.input).not.toContain('s3cr3t-pass');
  });

  it('fails closed with the CLI error when the probe fails', async () => {
    execFailure = { stderr: 'Permission denied' };
    const result = await testBackupConnection(SFTP_CFG);
    expect(result.success).toBe(false);
    expect(result.error).toContain('Permission denied');
  });

  it('requires host and username', async () => {
    const result = await testBackupConnection({ ...SFTP_CFG, host: '' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('host');
    expect(execCalls).toHaveLength(0);
  });
});

describe('testBackupConnection — S3', () => {
  it('lists the bucket prefix read-only', async () => {
    const result = await testBackupConnection(S3_CFG);
    expect(result.success).toBe(true);
    expect(result.path).toBe('s3://my-bucket/panel/backups');
    expect(execCalls).toHaveLength(1);
    const call = execCalls[0];
    expect(call.cmd).toBe('aws');
    expect(call.args).toEqual(['s3', 'ls', 's3://my-bucket/panel/backups']);
    expect(call.env.AWS_ACCESS_KEY_ID).toBe('AKIAEXAMPLE');
    expect(call.env.AWS_SECRET_ACCESS_KEY).toBe('aws-secret-key');
    expect(call.env.AWS_REGION).toBe('us-east-1');
  });

  it('fails closed with the CLI error and never leaks the secret', async () => {
    execFailure = { stderr: 'An error occurred (SignatureDoesNotMatch)' };
    const result = await testBackupConnection(S3_CFG);
    expect(result.success).toBe(false);
    expect(result.error).toContain('SignatureDoesNotMatch');
    expect(result.error).not.toContain('aws-secret-key');
  });

  it('requires a bucket', async () => {
    const result = await testBackupConnection({ ...S3_CFG, bucket: '' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('bucket');
    expect(execCalls).toHaveLength(0);
  });
});

describe('testBackupConnection — misc', () => {
  it('rejects unsupported providers without touching the CLI', async () => {
    const result = await testBackupConnection({ ...S3_CFG, provider: 'ftp' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Provider no soportado');
    expect(execCalls).toHaveLength(0);
  });

  it('catches unexpected exceptions into a failed result', async () => {
    execFailure = { message: 'spawn sftp ENOENT' };
    const result = await testBackupConnection(SFTP_CFG);
    expect(result.success).toBe(false);
    expect(result.error).toContain('ENOENT');
  });
});

describe('backupsPage view', () => {
  it('renders a Test button per configured destination', async () => {
    const { backupsPage } = await import('./views');
    const html = backupsPage({ username: 'admin', role: 'owner' }, [SFTP_CFG, S3_CFG]);
    expect(html).toContain('action="/admin/backups/1/test"');
    expect(html).toContain('action="/admin/backups/2/test"');
    expect(html).toContain('Backup ahora');
  });
});
