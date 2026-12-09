<?php
declare(strict_types=1);

header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization");
header("Content-Type: application/json; charset=utf-8");

if ($_SERVER["REQUEST_METHOD"] === "OPTIONS") {
    http_response_code(204);
    exit;
}

function loadEnvFile(string $path): void {
    if (!is_file($path)) {
        return;
    }
    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return;
    }
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === "" || str_starts_with($trimmed, "#")) {
            continue;
        }
        $parts = explode("=", $trimmed, 2);
        if (count($parts) === 2) {
            $key = trim($parts[0]);
            $val = trim($parts[1], " \t\n\r\0\x0B\"'");
            if (getenv($key) === false) {
                putenv("$key=$val");
                $_ENV[$key] = $val;
            }
        }
    }
}

loadEnvFile(__DIR__ . "/.env");
loadEnvFile(dirname(__DIR__) . "/.env");

function envVal(string $key, string $default = ""): string {
    static $fileEnv = null;
    if ($fileEnv === null) {
        $fileEnv = [];
        $envPath = __DIR__ . "/.env";
        if (is_file($envPath)) {
            foreach (file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
                $line = trim($line);
                if ($line === "" || str_starts_with($line, "#") || !str_contains($line, "=")) {
                    continue;
                }
                [$k, $v] = explode("=", $line, 2);
                $fileEnv[trim($k)] = trim(trim($v), "\"'");
            }
        }
    }
    $val = $_ENV[$key] ?? $_SERVER[$key] ?? getenv($key);
    if ($val !== false && $val !== null && trim((string)$val) !== "") {
        return trim(trim((string)$val), "\"'");
    }
    return $fileEnv[$key] ?? $default;
}

function getDb(): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $host = envVal("DB_HOST", "127.0.0.1");
    $port = envVal("DB_PORT", "3306");
    $db   = envVal("DB_NAME", "tutorforge_ai");
    $user = envVal("DB_USER", "root");
    $pass = envVal("DB_PASS", "");

    $dsn = "mysql:host={$host};port={$port};dbname={$db};charset=utf8mb4";
    $pdo = new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    return $pdo;
}

function jsonResponse(int $statusCode, array $payload): never {
    http_response_code($statusCode);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function readJsonBody(): array {
    $raw = file_get_contents("php://input");
    if ($raw === false || trim($raw) === "") {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function getPdfMaxBytes(): int {
    $mb = (float)envVal("PDF_MAX_MB", "10");
    if ($mb <= 0) {
        $mb = 10;
    }
    return (int)round($mb * 1024 * 1024);
}