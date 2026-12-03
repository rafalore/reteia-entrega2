#!/usr/bin/env bun
import { cpSync, mkdirSync } from 'fs';
import { resolve } from 'path';

const root = resolve(import.meta.dir, '..');
const source = resolve(root, 'public');
const dest = resolve(root, 'dist');

mkdirSync(dest, { recursive: true });
cpSync(source, dest, { recursive: true, dereference: true });
console.log(`[copy-public] Copied ${source} -> ${dest}`);
