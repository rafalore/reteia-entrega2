<?php
// Autoloader manual para PHPMailer, phpdotenv, phpoption y result-type

// === PHPMailer ===
require_once __DIR__ . '/PHPMailer/src/Exception.php';
require_once __DIR__ . '/PHPMailer/src/PHPMailer.php';
require_once __DIR__ . '/PHPMailer/src/SMTP.php';

// === phpoption ===
spl_autoload_register(function ($class) {
    $prefix = 'PhpOption\\';
    $base_dir = __DIR__ . '/phpoption/src/PhpOption/';
    $len = strlen($prefix);
    if (strncmp($prefix, $class, $len) !== 0) return;
    $relative_class = substr($class, $len);
    $file = $base_dir . str_replace('\\', '/', $relative_class) . '.php';
    if (file_exists($file)) require $file;
});

// === phpdotenv ===
spl_autoload_register(function ($class) {
    $prefix = 'Dotenv\\';
    $base_dir = __DIR__ . '/phpdotenv/src/';
    $len = strlen($prefix);
    if (strncmp($prefix, $class, $len) !== 0) return;
    $relative_class = substr($class, $len);
    $file = $base_dir . str_replace('\\', '/', $relative_class) . '.php';
    if (file_exists($file)) require $file;
});

// === Graham Campbell ResultType ===
spl_autoload_register(function ($class) {
    $prefix = 'GrahamCampbell\\ResultType\\';
    $base_dir = __DIR__ . '/graham-campbell/result-type/src/';
    $len = strlen($prefix);
    if (strncmp($prefix, $class, $len) !== 0) return;
    $relative_class = substr($class, $len);
    $file = $base_dir . str_replace('\\', '/', $relative_class) . '.php';
    if (file_exists($file)) require $file;
});
