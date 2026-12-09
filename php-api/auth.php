<?php
declare(strict_types=1);

require_once __DIR__ . "/config.php";

$pdo = getDb();
$method = $_SERVER["REQUEST_METHOD"];
$action = $_GET["action"] ?? "";

if ($method === "GET" && $action === "tutors") {
    $stmt = $pdo->query(
        "SELECT id, username, display_name, role, tutor_email, bio, created_at
         FROM users
         WHERE role = 'tutor'
         ORDER BY display_name ASC"
    );
    jsonResponse(200, ["tutors" => $stmt->fetchAll()]);
}

if ($method !== "POST") {
    jsonResponse(405, ["error" => "Method not allowed"]);
}

$body = readJsonBody();

if ($action === "register") {
    $username = trim((string)($body["username"] ?? ""));
    $password = (string)($body["password"] ?? "");
    $displayName = trim((string)($body["display_name"] ?? ""));
    $role = strtolower(trim((string)($body["role"] ?? "")));
    $tutorEmail = trim((string)($body["tutor_email"] ?? ""));
    $bio = trim((string)($body["bio"] ?? ""));

    if ($username === "" || strlen($password) < 6 || $displayName === "") {
        jsonResponse(400, ["error" => "Username, display_name, and password (min 6 chars) are required."]);
    }
    if (!in_array($role, ["student", "tutor"], true)) {
        jsonResponse(400, ["error" => "Role must be either 'student' or 'tutor'."]);
    }
    if ($role === "tutor") {
        if ($tutorEmail === "" || !filter_var($tutorEmail, FILTER_VALIDATE_EMAIL)) {
            jsonResponse(400, ["error" => "Tutors must provide a valid contact email (tutor_email)."]);
        }
    } else {
        $tutorEmail = null;
    }

    $check = $pdo->prepare("SELECT id FROM users WHERE username = ? LIMIT 1");
    $check->execute([$username]);
    if ($check->fetch()) {
        jsonResponse(409, ["error" => "Username already exists."]);
    }

    $hash = password_hash($password, PASSWORD_DEFAULT);
    $stmt = $pdo->prepare(
        "INSERT INTO users (username, password_hash, display_name, role, tutor_email, bio)
         VALUES (:u, :p, :n, :r, :e, :b)"
    );
    $stmt->execute([
        ":u" => $username,
        ":p" => $hash,
        ":n" => $displayName,
        ":r" => $role,
        ":e" => $tutorEmail,
        ":b" => $bio !== "" ? $bio : null,
    ]);

    $id = (int)$pdo->lastInsertId();
    jsonResponse(201, [
        "user" => [
            "id" => $id,
            "username" => $username,
            "display_name" => $displayName,
            "role" => $role,
            "tutor_email" => $tutorEmail,
            "bio" => $bio !== "" ? $bio : null,
        ],
    ]);
}

if ($action === "login") {
    $username = trim((string)($body["username"] ?? ""));
    $password = (string)($body["password"] ?? "");

    if ($username === "" || $password === "") {
        jsonResponse(400, ["error" => "Username and password are required."]);
    }

    $stmt = $pdo->prepare(
        "SELECT id, username, password_hash, display_name, role, tutor_email, bio
         FROM users WHERE username = ? LIMIT 1"
    );
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    if (!$user || !password_verify($password, (string)$user["password_hash"])) {
        jsonResponse(401, ["error" => "Invalid username or password."]);
    }

    unset($user["password_hash"]);
    $user["id"] = (int)$user["id"];
    jsonResponse(200, ["user" => $user]);
}

jsonResponse(400, ["error" => "Unsupported auth action."]);