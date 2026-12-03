---
title: NAME
description: backup.ts — backup.ts - Upload panel database backups to SFTP or S3 targets
audience: developer
tags: [man, pages, backup]
last_verified: 2026-09-29
status: draft
---
# NAME

backup.ts — upload panel database backups to SFTP or S3 targets, with a
read-only connection test probe per destination.

# SYNOPSIS

```ts
import { runBackup, runAllBackups, testBackupConnection } from './backup';
```

# DESCRIPTION

Reads the active SQLite database path, copies it to a timestamped file, and
pushes that file to a configured remote provider. Each run updates the
backup configuration row with the last successful timestamp or the latest
error message.

`testBackupConnection(configRow)` (CW-141) probes a configured destination
without transferring anything:

- SFTP: opens a session through the `sftp` CLI in batch mode and runs
  `pwd` + `ls <path>` (read-only). Credentials travel via the `SSHPASS`
  environment variable or `-i <private_key>`, exactly like the upload path.
- S3: runs `aws s3 ls s3://<bucket>/<path>` (read-only listing).

Both probes are capped at 30 s (well below the 120 s upload timeout), fail
closed into `{ success: false, error }`, and never log credentials.

# UI

`/admin/backups` lists every destination. Each row exposes **Test** (POST
`/admin/backups/:id/test`, permission `backups.manage`), which redirects back
with an inline `message`/`error` query pair — the same pattern as the
`Backup ahora` row action. **Test is not Backup ahora**: the probe never
uploads the database, so it is safe to run at any time.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/backup.ts`
- Route: `POST /admin/backups/:id/test` in `panel/src/index.ts` (backup routes block)
- View: `backupsPage` in `panel/src/views.ts`
- Tests: `panel/src/backup.test.ts` (mocked `child_process`)

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
