/**
 * smtp.ts - Low-level SMTP client for sending email
 *
 * Implements a minimal SMTP sender using Node.js TLS/TCP sockets. Supports
 * implicit TLS on port 465, STARTTLS upgrade on plain connections, and
 * multipart/alternative messages with plain text and HTML parts.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import tls from 'tls';
import { connect } from 'net';

/**
 * SmtpConfig - Connection and authentication settings for an SMTP server.
 */
export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  secure: boolean;
  fromAddress: string;
  fromName: string;
}

/**
 * encodeBase64 - Encode a string as Base64 for SMTP AUTH.
 * @param str - String to encode.
 * @returns Base64-encoded string.
 */
function encodeBase64(str: string): string {
  return Buffer.from(str).toString('base64');
}

/**
 * readResponse - Read a complete SMTP response from the socket.
 * @param socket - Active socket connected to the SMTP server.
 * @param timeout - Maximum time to wait for a response in milliseconds.
 * @returns Raw SMTP response text.
 * @throws When the socket errors or the timeout expires.
 */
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

/**
 * sendCommand - Write an SMTP command to the socket.
 * @param socket - Active socket.
 * @param cmd - Command string to send.
 */
function sendCommand(socket: any, cmd: string) {
  socket.write(cmd + '\r\n');
}

/**
 * getCode - Extract the three-digit status code from an SMTP response.
 * @param response - Raw SMTP response text.
 * @returns Numeric status code, or 0 if none is found.
 */
function getCode(response: string): number {
  const match = response.match(/^(\d{3}) /);
  return match ? parseInt(match[1]) : 0;
}

/**
 * supportsStartTls - Check whether the EHLO response advertises STARTTLS.
 * @param response - Raw EHLO response text.
 * @returns True if STARTTLS is available.
 */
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
    // Generate a unique MIME boundary for multipart messages.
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
    // SMTP DATA termination marker; a lone period on its own line ends the message.
    message += '.';

    let socket: any;
    const host = cfg.host;
    const port = cfg.port;

    /**
     * handleSmtp - Execute the SMTP transaction over the connected socket.
     * @param socket - TLS or plain TCP socket ready for SMTP.
     */
    function handleSmtp(socket: any) {
      (async () => {
        try {
          let res = await readResponse(socket);
          if (getCode(res) !== 220) throw new Error(`SMTP greeting error: ${res}`);

          sendCommand(socket, `EHLO panel-ia`);
          res = await readResponse(socket);
          if (getCode(res) !== 250) throw new Error(`EHLO error: ${res}`);

          // Upgrade a plain connection to TLS when STARTTLS is advertised and not overridden by port 465.
          if (!cfg.secure && supportsStartTls(res) && port !== 465) {
            sendCommand(socket, 'STARTTLS');
            res = await readResponse(socket);
            if (getCode(res) !== 220) throw new Error(`STARTTLS error: ${res}`);

            const tlsSocket = tls.connect({ socket, host, servername: host, rejectUnauthorized: false });
            await new Promise<void>((r, j) => {
              tlsSocket.once('secureConnect', () => r());
              tlsSocket.once('error', j);
            });
            socket = tlsSocket;
            sendCommand(socket, `EHLO panel-ia`);
            res = await readResponse(socket);
            if (getCode(res) !== 250) throw new Error(`EHLO after TLS error: ${res}`);
          }

          sendCommand(socket, `AUTH LOGIN`);
          res = await readResponse(socket);
          if (getCode(res) !== 334) throw new Error(`AUTH error: ${res}`);

          sendCommand(socket, encodeBase64(cfg.user));
          res = await readResponse(socket);
          if (getCode(res) !== 334) throw new Error(`AUTH username error: ${res}`);

          sendCommand(socket, encodeBase64(cfg.pass));
          res = await readResponse(socket);
          if (getCode(res) !== 235) throw new Error(`AUTH password error: ${res}`);

          sendCommand(socket, `MAIL FROM:<${cfg.fromAddress}>`);
          res = await readResponse(socket);
          if (getCode(res) !== 250) throw new Error(`MAIL FROM error: ${res}`);

          sendCommand(socket, `RCPT TO:<${to}>`);
          res = await readResponse(socket);
          // 251 indicates the server will forward the message to a non-local recipient.
          if (getCode(res) !== 250 && getCode(res) !== 251) throw new Error(`RCPT TO error: ${res}`);

          sendCommand(socket, `DATA`);
          res = await readResponse(socket);
          if (getCode(res) !== 354) throw new Error(`DATA error: ${res}`);

          sendCommand(socket, message);
          res = await readResponse(socket);
          if (getCode(res) !== 250) throw new Error(`Send error: ${res}`);

          sendCommand(socket, `QUIT`);
          socket.end();
          resolve();
        } catch (err: any) {
          try { socket.end(); } catch {}
          reject(err);
        }
      })();
    }

    // Use implicit TLS for secure configs or the legacy SMTPS port 465.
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
