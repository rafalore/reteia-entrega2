import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { idParam, readFlash } from './http-helpers';

describe('http-helpers', () => {
  test('readFlash reads message and error flag', async () => {
    const app = new Hono().get('/', (c) => c.json(readFlash(c)));
    expect(await (await app.request('/?message=hola&error=1')).json()).toEqual({ message: 'hola', isError: true });
    expect(await (await app.request('/')).json()).toEqual({ isError: false });
  });
  test('idParam parses decimal ids, NaN otherwise', async () => {
    const app = new Hono().get('/x/:id', (c) => c.json({ id: String(idParam(c)) }));
    expect(await (await app.request('/x/42')).json()).toEqual({ id: '42' });
    expect(await (await app.request('/x/abc')).json()).toEqual({ id: 'NaN' });
    expect(await (await app.request('/x/0x10')).json()).toEqual({ id: '0' });
  });
});
