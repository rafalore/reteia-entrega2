/**
 * @file smtp.ts
 * @brief Minimal SMTP client for lead alerts.
 *
 * @description
 * Adapted from the panel's `panel/src/smtp.ts` (same protocol implementation:
 * implicit TLS on 465, STARTTLS upgrade otherwise, AUTH LOGIN,
 * multipart/alternative). Copied — not imported — to keep the site
 * assistant independent from the multi-tenant panel codebase.
 *
 * Related files:
 *   - `leads.ts`: builds and sends the lead alert.
 *   - `config.ts`: SMTP settings.
 */

import tls from 'tls';
import { connect } from 'net';

/** SmtpConfig - Connection and authentication settings for an SMTP server. */
export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  secure: boolean;
  fromAddress: string;
  fromName: string;
}

function encodeBase64(str: string): string {
  return Buffer.from(str).toString('base64');
}

async function readResponse(socket: any, timeout = 10000): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    const timer = setTimeout(() => reject(new Error('SMTP timeout')), timeout);
    function onData(chunk: Buffer) {
      data += chunk.toString();
      const lines = data.split('\r\n');
      // SMTP final replies end with a three-digit code followed by a space.
      for (const line of lines) {
        if (line.match(/^\d{3} /)) {
          clearTimeout(timer);
          socket.off('data', onData);
          socket.off('error', onError);
          resolve(data);
          return;
        }
      }
    }
    function onError(err: Error) {
      clearTimeout(timer);
      socket.off('data', onData);
      reject(err);
    }
    socket.on('data', onData);
    socket.on('error', onError);
  });
}

function sendCommand(socket: any, cmd: string) {
  socket.write(cmd + '\r\n');
}

function getCode(response: string): number {
  const match = response.match(/^(\d{3}) /);
  return match ? parseInt(match[1]) : 0;
}

function supportsStartTls(response: string): boolean {
  return response.toLowerCase().includes('starttls');
}

/**
 * sendEmailSmtp - Deliver an email message through an SMTP server.
 * @param cfg - SMTP server configuration.
 * @param to - Recipient email address.
 * @param subject - Email subject line.
 * @param textBody - Plain text body.
 * @param htmlBody - Optional HTML body.
 * @throws When any SMTP command fails or the connection errors.
 */
export async function sendEmailSmtp(
  cfg: SmtpConfig,
  to: string,
  subject: string,
  textBody: string,
  htmlBody?: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    const from = `"${cfg.fromName}" <${cfg.fromAddress}>`;
    const boundary = `----=_Part_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    let message = `From: ${from}\r\n`;
    message += `To: ${to}\r\n`;
    message += `Subject: ${subject}\r\n`;
    message += `MIME-Version: 1.0\r\n`;
    if (htmlBody) {
      message += `Content-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n`;
      message += `--${boundary}\r\n`;
      message += `Content-Type: text/plain; charset=utf-8\r\n\r\n`;
      message += `${textBody}\r\n\r\n`;
      message += `--${boundary}\r\n`;
      message += `Content-Type: text/html; charset=utf-8\r\n\r\n`;
      message += `${htmlBody}\r\n\r\n`;
      message += `--${boundary}--\r\n`;
    } else {
      message += `Content-Type: text/plain; charset=utf-8\r\n\r\n`;
      message += `${textBody}\r\n`;
    }
    message += '.';

    let socket: any;
    const host = cfg.host;
    const port = cfg.port;

    function handleSmtp(sock: any) {
      (async () => {
        try {
          let res = await readResponse(sock);
          if (getCode(res) !== 220) throw new Error(`SMTP greeting error: ${res}`);

          sendCommand(sock, `EHLO comway-assistant`);
          res = await readResponse(sock);
          if (getCode(res) !== 250) throw new Error(`EHLO error: ${res}`);

          // Upgrade a plain connection to TLS when STARTTLS is advertised and not overridden by port 465.
          if (!cfg.secure && supportsStartTls(res) && port !== 465) {
            sendCommand(sock, 'STARTTLS');
            res = await readResponse(sock);
            if (getCode(res) !== 220) throw new Error(`STARTTLS error: ${res}`);

            const tlsSocket = tls.connect({ socket: sock, host, servername: host, rejectUnauthorized: false });
            await new Promise<void>((r, j) => {
              tlsSocket.once('secureConnect', () => r());
              tlsSocket.once('error', j);
            });
            sock = tlsSocket;
            sendCommand(sock, `EHLO comway-assistant`);
            res = await readResponse(sock);
            if (getCode(res) !== 250) throw new Error(`EHLO after TLS error: ${res}`);
          }

          sendCommand(sock, `AUTH LOGIN`);
          res = await readResponse(sock);
          if (getCode(res) !== 334) throw new Error(`AUTH error: ${res}`);

          sendCommand(sock, encodeBase64(cfg.user));
          res = await readResponse(sock);
          if (getCode(res) !== 334) throw new Error(`AUTH username error: ${res}`);

          sendCommand(sock, encodeBase64(cfg.pass));
          res = await readResponse(sock);
          if (getCode(res) !== 235) throw new Error(`AUTH password error: ${res}`);

          sendCommand(sock, `MAIL FROM:<${cfg.fromAddress}>`);
          res = await readResponse(sock);
          if (getCode(res) !== 250) throw new Error(`MAIL FROM error: ${res}`);

          sendCommand(sock, `RCPT TO:<${to}>`);
          res = await readResponse(sock);
          if (getCode(res) !== 250 && getCode(res) !== 251) throw new Error(`RCPT TO error: ${res}`);

          sendCommand(sock, `DATA`);
          res = await readResponse(sock);
          if (getCode(res) !== 354) throw new Error(`DATA error: ${res}`);

          sendCommand(sock, message);
          res = await readResponse(sock);
          if (getCode(res) !== 250) throw new Error(`Send error: ${res}`);

          sendCommand(sock, `QUIT`);
          sock.end();
          resolve();
        } catch (err: any) {
          try { sock.end(); } catch {}
          reject(err);
        }
      })();
    }

    if (cfg.secure || port === 465) {
      socket = tls.connect({ host, port, rejectUnauthorized: false });
      socket.once('ready', () => handleSmtp(socket));
      socket.once('error', reject);
    } else {
      socket = connect({ host, port });
      socket.once('connect', () => handleSmtp(socket));
      socket.once('error', reject);
    }
  });
}
