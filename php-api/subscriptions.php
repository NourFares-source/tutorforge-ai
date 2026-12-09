<?php
declare(strict_types=1);

require_once __DIR__ . "/config.php";

$pdo = getDb();
$method = $_SERVER["REQUEST_METHOD"] ?? "GET";

if ($method === "GET") {
    $studentId = isset($_GET["student_id"]) ? (int)$_GET["student_id"] : 0;
    $tutorId = isset($_GET["tutor_id"]) ? (int)$_GET["tutor_id"] : 0;

    if ($studentId > 0) {
        $stmt = $pdo->prepare(
            "SELECT ts.id, ts.student_id, ts.tutor_id, ts.status, ts.requested_at, ts.responded_at,
                    u.display_name AS tutor_name, u.username AS tutor_username,
                    u.tutor_email, u.bio
             FROM tutor_subscriptions ts
             JOIN users u ON u.id = ts.tutor_id
             WHERE ts.student_id = :sid
             ORDER BY ts.requested_at DESC"
        );
        $stmt->execute([":sid" => $studentId]);
        jsonResponse(200, ["subscriptions" => $stmt->fetchAll()]);
    }

    if ($tutorId > 0) {
        $stmt = $pdo->prepare(
            "SELECT ts.id, ts.student_id, ts.tutor_id, ts.status, ts.requested_at, ts.responded_at,
                    u.display_name AS student_name, u.username AS student_username
             FROM tutor_subscriptions ts
             JOIN users u ON u.id = ts.student_id
             WHERE ts.tutor_id = :tid
             ORDER BY FIELD(ts.status, 'pending', 'accepted', 'rejected'), ts.requested_at DESC"
        );
        $stmt->execute([":tid" => $tutorId]);
        jsonResponse(200, ["subscriptions" => $stmt->fetchAll()]);
    }

    jsonResponse(400, ["error" => "Provide student_id or tutor_id."]);
}

if ($method === "POST") {
    $body = readJsonBody();
    $studentId = (int)($body["student_id"] ?? 0);
    $tutorId = (int)($body["tutor_id"] ?? 0);

    if ($studentId <= 0 || $tutorId <= 0) {
        jsonResponse(400, ["error" => "student_id and tutor_id are required."]);
    }

    $tutorCheck = $pdo->prepare("SELECT id FROM users WHERE id = :tid AND role = 'tutor' LIMIT 1");
    $tutorCheck->execute([":tid" => $tutorId]);
    if (!$tutorCheck->fetch()) {
        jsonResponse(404, ["error" => "Tutor not found."]);
    }

    $stmt = $pdo->prepare(
        "INSERT INTO tutor_subscriptions (student_id, tutor_id, status)
         VALUES (:sid, :tid, 'pending')
         ON DUPLICATE KEY UPDATE status = IF(status = 'rejected', 'pending', status), requested_at = CURRENT_TIMESTAMP"
    );
    $stmt->execute([":sid" => $studentId, ":tid" => $tutorId]);

    jsonResponse(201, [
        "subscription" => [
            "student_id" => $studentId,
            "tutor_id" => $tutorId,
            "status" => "pending",
        ],
    ]);
}

if ($method === "PATCH" || $method === "PUT") {
    $body = readJsonBody();
    $subId = (int)($body["subscription_id"] ?? 0);
    $tutorId = (int)($body["tutor_id"] ?? 0);
    $status = strtolower(trim((string)($body["status"] ?? "")));

    if ($subId <= 0 || $tutorId <= 0 || !in_array($status, ["accepted", "rejected"], true)) {
        jsonResponse(400, ["error" => "subscription_id, tutor_id, and status ('accepted' or 'rejected') are required."]);
    }

    $upd = $pdo->prepare(
        "UPDATE tutor_subscriptions
         SET status = :st, responded_at = CURRENT_TIMESTAMP
         WHERE id = :id AND tutor_id = :tid"
    );
    $upd->execute([":st" => $status, ":id" => $subId, ":tid" => $tutorId]);

    if ($upd->rowCount() === 0) {
        jsonResponse(404, ["error" => "Subscription request not found for this tutor."]);
    }

    jsonResponse(200, ["subscription_id" => $subId, "status" => $status]);
}

if ($method === "DELETE") {
    $body = readJsonBody();
    $subId = isset($_GET["subscription_id"]) ? (int)$_GET["subscription_id"] : (int)($body["subscription_id"] ?? 0);
    $studentId = isset($_GET["student_id"]) ? (int)$_GET["student_id"] : (int)($body["student_id"] ?? 0);
    $tutorId = isset($_GET["tutor_id"]) ? (int)$_GET["tutor_id"] : (int)($body["tutor_id"] ?? 0);

    if ($subId > 0) {
        if ($studentId > 0) {
            $del = $pdo->prepare("DELETE FROM tutor_subscriptions WHERE id = :id AND student_id = :sid");
            $del->execute([":id" => $subId, ":sid" => $studentId]);
        } else {
            $del = $pdo->prepare("DELETE FROM tutor_subscriptions WHERE id = :id");
            $del->execute([":id" => $subId]);
        }
    } elseif ($studentId > 0 && $tutorId > 0) {
        $del = $pdo->prepare("DELETE FROM tutor_subscriptions WHERE student_id = :sid AND tutor_id = :tid");
        $del->execute([":sid" => $studentId, ":tid" => $tutorId]);
    } else {
        jsonResponse(400, ["error" => "Provide subscription_id or student_id + tutor_id."]);
    }

    if ($del->rowCount() === 0) {
        jsonResponse(404, ["error" => "Subscription not found."]);
    }

    jsonResponse(200, ["unsubscribed" => true]);
}

jsonResponse(405, ["error" => "Method not allowed"]);