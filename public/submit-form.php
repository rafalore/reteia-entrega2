<?php
// submit-form.php
// Maneja envío de formularios (ES/EN/ZH) con Turnstile + PHPMailer + Dotenv
// Requiere: ~/.env (un nivel arriba de public_html/) y /public_html/vendor/{PHPMailer,phpdotenv,autoload.php}

declare(strict_types=1);

// Autoloader manual
require __DIR__ . '/vendor/autoload.php';

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;
use Dotenv\Dotenv;

// 1) Cargar .env desde el directorio padre (fuera de web root)
$dotenv = Dotenv::createImmutable(dirname(__DIR__));
$dotenv->load();

// 2) Solo aceptar POST
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    http_response_code(405);
    exit('Método no permitido');
}

// 2.a) Rate-limit por IP (sliding window: 5 envíos cada 10 min).
//      Storage: archivo JSON en sys_get_temp_dir(), con lock exclusivo.
//      Idempotente: en cada request limpia timestamps > 10 min, no crece infinito.
(function (): void {
    $maxHits   = 5;
    $windowSec = 600; // 10 minutos

    // IP confiable: en GoDaddy shared hosting NO usar X-Forwarded-For (no es trusted proxy).
    $ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
    if (!filter_var($ip, FILTER_VALIDATE_IP)) {
        $ip = '0.0.0.0';
    }

    $store = sys_get_temp_dir() . '/comway_ratelimit.json';
    $now   = time();

    // Abrir (crear si no existe) con lock exclusivo
    $fp = @fopen($store, 'c+');
    if ($fp === false) {
        // Si no podemos lockear, no bloqueamos el envío (fail-open)
        return;
    }
    @flock($fp, LOCK_EX);

    $raw  = stream_get_contents($fp);
    $data = is_string($raw) && $raw !== '' ? (json_decode($raw, true) ?: []) : [];
    if (!is_array($data)) {
        $data = [];
    }

    // Limpiar entradas viejas en TODAS las IPs (evita acumulación)
    foreach ($data as $k => $stamps) {
        if (!is_array($stamps)) {
            unset($data[$k]);
            continue;
        }
        $data[$k] = array_values(array_filter($stamps, static fn($t) => is_int($t) && ($now - $t) <= $windowSec));
        if (count($data[$k]) === 0) {
            unset($data[$k]);
        }
    }

    $hits = $data[$ip] ?? [];
    if (count($hits) >= $maxHits) {
        // No agregar este intento al store (no penalizar exceso)
        // Persistir limpieza
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode($data, JSON_UNESCAPED_UNICODE));
        fflush($fp);
        @flock($fp, LOCK_UN);
        fclose($fp);

        http_response_code(429);
        header('Retry-After: ' . $windowSec);
        exit('Demasiados intentos, esperá unos minutos.');
    }

    // Registrar este intento
    $hits[]      = $now;
    $data[$ip]   = $hits;

    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode($data, JSON_UNESCAPED_UNICODE));
    fflush($fp);
    @flock($fp, LOCK_UN);
    fclose($fp);
})();

// 3) Sanitizar/leer campos
$lang     = $_POST['lang']     ?? 'es';
$nombre   = trim($_POST['nombre']   ?? '');
$empresa  = trim($_POST['empresa']  ?? '');
$email    = trim($_POST['email']    ?? '');
$telefono = trim($_POST['telefono'] ?? '');
$pais     = trim($_POST['pais']     ?? '');
$servicio = trim($_POST['servicio'] ?? '');
$mensaje  = trim($_POST['mensaje']  ?? '');
$token    = $_POST['cf-turnstile-response'] ?? '';
$consent  = $_POST['acepta_privacidad'] ?? '';

// 3.a) Validaciones mínimas
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    exit('Email inválido.');
}
if ($nombre === '' || $mensaje === '' || $servicio === '') {
    http_response_code(400);
    exit('Faltan campos obligatorios.');
}
// Consent obligatorio (Ley 25.326 AR / Ley 6534/2020 PY)
if ($consent !== '1') {
    http_response_code(400);
    exit('Debés aceptar la Política de Privacidad para enviar la consulta.');
}

// 4) Validar Turnstile en Cloudflare
$ch = curl_init("https://challenges.cloudflare.com/turnstile/v0/siteverify");
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => http_build_query([
        'secret'   => $_ENV['TURNSTILE_SECRET_KEY'] ?? '',
        'response' => $token,
        'remoteip' => $_SERVER['REMOTE_ADDR'] ?? null,
    ]),
    CURLOPT_TIMEOUT        => 10,
]);
$response = curl_exec($ch);
$curlErr  = curl_error($ch);
curl_close($ch);

if ($response === false) {
    http_response_code(500);
    exit("Error comunicando con Turnstile: $curlErr");
}

$data = json_decode($response, true);
if (empty($data['success'])) {
    http_response_code(403);
    exit("Validación de Turnstile fallida.");
}

// 5) Enviar correo con PHPMailer (GoDaddy SMTP)
try {
    $mail = new PHPMailer(true);
    $mail->isSMTP();
    $mail->Host       = $_ENV['EMAIL_HOST'];     // Servidor SMTP de cPanel
    $mail->SMTPAuth   = true;
    $mail->Username   = $_ENV['EMAIL_USER'];     // Usuario de correo completo
    $mail->Password   = $_ENV['EMAIL_PASS'];     // Contraseña del correo
//$mail->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS; // ⚡ Importante → SSL
//$mail->Port       = (int)($_ENV['EMAIL_PORT'] ?? 465);
    $mail->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
    $mail->Port       = (int)($_ENV['EMAIL_PORT'] ?? 465);


    $mail->setFrom($_ENV['EMAIL_USER'], 'Formulario Web');
    $mail->addAddress($_ENV['EMAIL_TO']); // Destinatario principal
    if ($email) {
        $mail->addReplyTo($email, $nombre ?: $email);
    }

    $mail->isHTML(true);
    $mail->CharSet = 'UTF-8';
    $mail->Encoding = 'base64';
    $mail->Subject = "Nuevo mensaje desde la web (Idioma: $lang)";
    $bodyHtml = sprintf(
        '<h2>Nuevo mensaje desde la web</h2>
         <p><b>Nombre:</b> %s</p>
         <p><b>Empresa:</b> %s</p>
         <p><b>Email:</b> %s</p>
         <p><b>Teléfono:</b> %s</p>
         <p><b>País:</b> %s</p>
         <p><b>Servicio:</b> %s</p>
         <p><b>Mensaje:</b><br>%s</p>',
        htmlspecialchars($nombre),
        htmlspecialchars($empresa),
        htmlspecialchars($email),
        htmlspecialchars($telefono),
        htmlspecialchars($pais),
        htmlspecialchars($servicio),
        nl2br(htmlspecialchars($mensaje))
    );
    $mail->Body    = $bodyHtml;
    $mail->AltBody =
        "Nuevo mensaje desde la web\n" .
        "Nombre: $nombre\nEmpresa: $empresa\nEmail: $email\nTeléfono: $telefono\nPaís: $pais\nServicio: $servicio\n\n$mensaje";

    $mail->send();

    // 6) Redirigir a la página de gracias según idioma
    switch ($lang) {
        case 'en': header("Location: /en/thanks/"); break;
        case 'zh': header("Location: /zh/thanks/"); break;
        default:   header("Location: /gracias/");
    }
    exit;
} catch (Exception $e) {
    http_response_code(500);
    exit("❌ Error al enviar el correo: " . $mail->ErrorInfo);
}
