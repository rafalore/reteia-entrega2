<?php
// /api/geo.php — proxy server-side a ipinfo.io.
// El token NUNCA se expone al cliente. Lee IPINFO_TOKEN desde ~/.env del hosting.
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: public, max-age=3600');

require_once __DIR__ . '/../vendor/autoload.php';

try {
    \Dotenv\Dotenv::createImmutable(dirname(__DIR__, 2))->safeLoad();
} catch (\Throwable $e) {
    // .env opcional; seguimos
}

$token = getenv('IPINFO_TOKEN') ?: ($_ENV['IPINFO_TOKEN'] ?? null);
$ip    = $_SERVER['HTTP_CF_CONNECTING_IP']
       ?? $_SERVER['HTTP_X_FORWARDED_FOR']
       ?? $_SERVER['REMOTE_ADDR']
       ?? '';
$ip    = trim(explode(',', (string)$ip)[0]);

if (!$token) {
    http_response_code(200);
    echo json_encode(['country' => null, 'error' => 'no_token']);
    exit;
}

$url = "https://ipinfo.io/{$ip}?token={$token}";
$ch  = curl_init($url);
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 4,
    CURLOPT_HTTPHEADER     => ['Accept: application/json'],
]);
$resp = curl_exec($ch);
$code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

if ($resp === false || $code >= 400) {
    http_response_code(200);
    echo json_encode(['country' => null, 'error' => 'upstream']);
    exit;
}

$data = json_decode((string)$resp, true) ?: [];
echo json_encode([
    'country' => $data['country'] ?? null,
    'region'  => $data['region']  ?? null,
    'city'    => $data['city']    ?? null,
]);
