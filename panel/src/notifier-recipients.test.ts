import { describe, expect, test } from 'bun:test';
import { resolveNotificationRecipients } from './notifier';

// resolveNotificationRecipients: une suscriptores con el email de respaldo del
// wizard (notification_email_to) sin duplicar y sin romper con strings vacíos.

describe('resolveNotificationRecipients', () => {
  test('sin suscriptores devuelve solo el email de respaldo', () => {
    expect(resolveNotificationRecipients([], 'admin@empresa.com')).toEqual(['admin@empresa.com']);
  });

  test('con suscriptores y respaldo vacío devuelve solo suscriptores', () => {
    expect(resolveNotificationRecipients(['a@x.com', 'b@x.com'], '')).toEqual(['a@x.com', 'b@x.com']);
  });

  test('une suscriptores y respaldo sin duplicar', () => {
    expect(resolveNotificationRecipients(['a@x.com'], 'admin@x.com')).toEqual(['a@x.com', 'admin@x.com']);
    expect(resolveNotificationRecipients(['a@x.com'], 'a@x.com')).toEqual(['a@x.com']);
  });

  test('respaldo con espacios se normaliza; nada configurado da lista vacía', () => {
    expect(resolveNotificationRecipients([], '  admin@x.com  ')).toEqual(['admin@x.com']);
    expect(resolveNotificationRecipients([], '')).toEqual([]);
  });
});
