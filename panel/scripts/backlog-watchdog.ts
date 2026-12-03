#!/usr/bin/env bun
/**
 * Backlog watchdog for Reteia.
 * Monitors the remaining backlog, panel health and service state, and writes
 * a JSON report. It does not perform development by itself; it tracks progress
 * and alerts when critical items stall or the panel is unhealthy.
 */
import { readFile, writeFile, mkdir } from 'fs/promises';
import { exec } from 'child_process';
import { promisify } from 'util';
import { existsSync } from 'fs';
import { dirname, resolve } from 'path';

const execAsync = promisify(exec);

const BACKLOG_PATH = process.env.BACKLOG_PATH || resolve(import.meta.dir, '../BACKLOG.md');
const HEALTH_URL = process.env.BACKLOG_WATCHDOG_HEALTH_URL || 'http://localhost:4322/health';
const REPORT_PATH = process.env.BACKLOG_WATCHDOG_REPORT || resolve(import.meta.dir, '../database/ops/backlog-watchdog.json');
const PANEL_SERVICE = process.env.BACKLOG_WATCHDOG_PANEL_SERVICE || 'comway-panel';
const WATCHDOG_SERVICE = process.env.BACKLOG_WATCHDOG_WATCHDOG_SERVICE || 'comway-watchdog';

interface BacklogItem {
  text: string;
  section: string;
  priority: 'critical' | 'blocked' | 'pending' | 'optional';
}

interface Report {
  generatedAt: string;
  summary: {
    totalPending: number;
    critical: number;
    blocked: number;
    optional: number;
  };
  services: {
    panelActive: boolean;
    watchdogActive: boolean;
    health: {
      status: string;
      db: boolean;
      llm: boolean;
      image: boolean;
    } | null;
  };
  items: BacklogItem[];
}

function log(message: string) {
  console.log(`[BacklogWatchdog ${new Date().toISOString()}] ${message}`);
}

async function parseBacklog(): Promise<BacklogItem[]> {
  const raw = await readFile(BACKLOG_PATH, 'utf-8');
  const lines = raw.split('\n');
  const items: BacklogItem[] = [];
  let currentSection = 'General';

  for (const line of lines) {
    const sectionMatch = line.match(/^(#{1,4})\s+(.*)/);
    if (sectionMatch) {
      currentSection = sectionMatch[2].replace(/\[|\]/g, '').trim();
      continue;
    }
    const itemMatch = line.match(/^- \[ \]\s+(.*)/);
    if (itemMatch) {
      const text = itemMatch[1].trim();
      let priority: BacklogItem['priority'] = 'pending';
      const lower = text.toLowerCase();
      if (lower.includes('linkedin') || lower.includes('oauth') || lower.includes('ffmpeg') || lower.includes('legal review') || lower.includes('community management api')) {
        priority = 'blocked';
      } else if (lower.includes('security') || lower.includes('pentest') || lower.includes('vulnerability') || lower.includes('dependency')) {
        priority = 'critical';
      } else if (lower.includes('browser extension') || lower.includes('slack notification') || lower.includes('fine-tuning') || lower.includes('demo video') || lower.includes('testimonial') || lower.includes('case-study')) {
        priority = 'optional';
      }
      items.push({ text, section: currentSection, priority });
    }
  }

  return items;
}

async function isServiceActive(name: string): Promise<boolean> {
  try {
    const { stdout } = await execAsync(`systemctl --user is-active ${name}.service`);
    return stdout.trim() === 'active';
  } catch {
    return false;
  }
}

async function fetchHealth(): Promise<Report['services']['health']> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(HEALTH_URL, { signal: controller.signal });
    clearTimeout(timeout);
    const body = await res.json().catch(() => ({}));
    return {
      status: body.status || 'unknown',
      db: body.db === true,
      llm: body.llm === true,
      image: body.image === true,
    };
  } catch {
    return null;
  }
}

async function main() {
  log('Starting backlog watchdog run.');
  const items = await parseBacklog();
  const critical = items.filter(i => i.priority === 'critical').length;
  const blocked = items.filter(i => i.priority === 'blocked').length;
  const optional = items.filter(i => i.priority === 'optional').length;

  const [panelActive, watchdogActive, health] = await Promise.all([
    isServiceActive(PANEL_SERVICE),
    isServiceActive(WATCHDOG_SERVICE),
    fetchHealth(),
  ]);

  const report: Report = {
    generatedAt: new Date().toISOString(),
    summary: {
      totalPending: items.length,
      critical,
      blocked,
      optional,
    },
    services: {
      panelActive,
      watchdogActive,
      health,
    },
    items,
  };

  await mkdir(dirname(REPORT_PATH), { recursive: true });
  await writeFile(REPORT_PATH, JSON.stringify(report, null, 2));

  log(`Pending items: ${items.length} (critical=${critical}, blocked=${blocked}, optional=${optional}).`);
  log(`Panel active=${panelActive}, watchdog active=${watchdogActive}, health=${health?.status || 'unreachable'}.`);
  log(`Report written to ${REPORT_PATH}.`);
}

main().catch(err => {
  console.error('[BacklogWatchdog] Fatal error:', err);
  process.exit(1);
});
