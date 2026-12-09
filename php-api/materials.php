<?php
declare(strict_types=1);

require_once __DIR__ . "/config.php";
require_once __DIR__ . "/lib/ai_engine.php";

function packTutorAttribution(?string $explanation, ?string $tutorName, ?string $tutorEmail): ?string {
    $cleanName = trim((string)$tutorName);
    $cleanEmail = trim((string)$tutorEmail);
    $baseExp = trim((string)$explanation);
    if ($cleanName === "") {
        return $baseExp !== "" ? $baseExp : null;
    }
    $prefix = "[SourceTutor: {$cleanName}|{$cleanEmail}]";
    return $baseExp !== "" ? "{$prefix}\n{$baseExp}" : $prefix;
}

function applyTutorAttribution(array &$item): void {
    if ((int)$item["include_solution"] === 0) {
        $item["solution_text"] = null;
    }
    $exp = (string)($item["explanation_text"] ?? "");
    if (preg_match('/^\[SourceTutor:\s*([^|\r\n]*)\|([^\r\n]*)\]\s*(?:\r?\n)?(.*)$/s', $exp, $m)) {
        $tutName = trim($m[1]);
        $tutEmail = trim($m[2]);
        $restExp = trim($m[3]);
        if ($tutName !== "") {
            $item["author_name"] = $tutName;
        }
        if ($tutEmail !== "") {
            $item["author_email"] = $tutEmail;
        }
        $item["explanation_text"] = $restExp !== "" ? $restExp : null;
    }
}

$pdo = getDb();
$method = $_SERVER["REQUEST_METHOD"] ?? "GET";

if ($method === "GET") {
    $subjects = $pdo->query("SELECT id, name, description FROM subjects ORDER BY name ASC")->fetchAll();
    $topics = $pdo->query(
        "SELECT t.id, t.subject_id, s.name AS subject_name, t.title, t.created_by_user_id
         FROM topics t
         JOIN subjects s ON s.id = t.subject_id
         ORDER BY s.name ASC, t.title ASC"
    )->fetchAll();

    $viewerId = isset($_GET["viewer_id"]) ? (int)$_GET["viewer_id"] : 0;
    $viewerRole = strtolower(trim((string)($_GET["viewer_role"] ?? "")));
    $topicId = isset($_GET["topic_id"]) ? (int)$_GET["topic_id"] : 0;

    $baseSelect = "SELECT m.id, m.topic_id, t.title AS topic_title, t.subject_id, s.name AS subject_name,
                          m.author_user_id, u.display_name AS author_name, u.role AS author_role,
                          u.tutor_email AS author_email, m.source_origin, m.material_type, m.title,
                          m.content_text, m.solution_text, m.explanation_text, m.include_solution,
                          m.resource_url, m.file_path, m.file_size_bytes, m.created_at
                   FROM study_materials m
                   JOIN topics t ON t.id = m.topic_id
                   JOIN subjects s ON s.id = t.subject_id
                   JOIN users u ON u.id = m.author_user_id
                   WHERE 1=1";

    $sql = $baseSelect;
    $params = [];

    if ($topicId > 0) {
        $sql .= " AND m.topic_id = :tid";
        $params[":tid"] = $topicId;
    }

    if ($viewerRole === "student" && $viewerId > 0) {
        $sql .= " AND m.author_user_id = :vid";
        $params[":vid"] = $viewerId;
    } elseif ($viewerRole === "tutor" && $viewerId > 0) {
        $sql .= " AND m.author_user_id = :tid_author";
        $params[":tid_author"] = $viewerId;
    }

    $sql .= " ORDER BY m.created_at DESC";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $materials = $stmt->fetchAll();

    foreach ($materials as &$item) {
        applyTutorAttribution($item);
    }
    unset($item);

    $subscribedMaterials = [];
    if ($viewerRole === "student" && $viewerId > 0) {
        $subSql = $baseSelect . " AND u.role = 'tutor'
                   AND EXISTS (
                       SELECT 1 FROM tutor_subscriptions ts
                       WHERE ts.student_id = :sub_vid
                         AND ts.tutor_id = m.author_user_id
                         AND ts.status = 'accepted'
                   )
                   AND NOT EXISTS (
                       SELECT 1 FROM study_materials own
                       WHERE own.author_user_id = :own_vid
                         AND own.topic_id = m.topic_id
                         AND own.material_type = m.material_type
                         AND own.title = m.title
                   )";
        $subParams = [":sub_vid" => $viewerId, ":own_vid" => $viewerId];
        if ($topicId > 0) {
            $subSql .= " AND m.topic_id = :sub_tid";
            $subParams[":sub_tid"] = $topicId;
        }
        $subSql .= " ORDER BY m.created_at DESC";
        $subStmt = $pdo->prepare($subSql);
        $subStmt->execute($subParams);
        $subscribedMaterials = $subStmt->fetchAll();

        foreach ($subscribedMaterials as &$subItem) {
            applyTutorAttribution($subItem);
        }
        unset($subItem);
    }

    jsonResponse(200, [
        "subjects" => $subjects,
        "topics" => $topics,
        "materials" => $materials,
        "subscribed_materials" => $subscribedMaterials,
    ]);
}

if ($method === "DELETE") {
    $body = readJsonBody();
    $materialId = isset($_GET["id"]) ? (int)$_GET["id"] : (int)($body["id"] ?? 0);
    $actorId = isset($_GET["actor_user_id"]) ? (int)$_GET["actor_user_id"] : (int)($body["actor_user_id"] ?? 0);

    if ($materialId <= 0) {
        jsonResponse(400, ["error" => "Material id is required."]);
    }

    $sel = $pdo->prepare("SELECT id, author_user_id, file_path FROM study_materials WHERE id = :id LIMIT 1");
    $sel->execute([":id" => $materialId]);
    $row = $sel->fetch();
    if (!$row) {
        jsonResponse(404, ["error" => "Material not found."]);
    }

    if ($actorId > 0 && (int)$row["author_user_id"] !== $actorId) {
        $roleStmt = $pdo->prepare("SELECT role FROM users WHERE id = :uid LIMIT 1");
        $roleStmt->execute([":uid" => $actorId]);
        $actorRole = (string)$roleStmt->fetchColumn();
        if ($actorRole !== "tutor") {
            jsonResponse(403, ["error" => "You can only delete your own study materials."]);
        }
    }

    $del = $pdo->prepare("DELETE FROM study_materials WHERE id = :id");
    $del->execute([":id" => $materialId]);

    $relPath = (string)($row["file_path"] ?? "");
    if ($relPath !== "" && str_starts_with($relPath, "uploads/")) {
        $absFile = realpath(__DIR__ . "/" . $relPath);
        $uploadsRoot = realpath(__DIR__ . "/uploads");
        if ($absFile !== false && $uploadsRoot !== false && str_starts_with($absFile, $uploadsRoot) && is_file($absFile)) {
            @unlink($absFile);
        }
    }

    jsonResponse(200, ["deleted" => true, "id" => $materialId]);
}

if ($method !== "POST") {
    jsonResponse(405, ["error" => "Method not allowed"]);
}

$isMultipart = str_contains($_SERVER["CONTENT_TYPE"] ?? "", "multipart/form-data");
$data = $isMultipart ? $_POST : readJsonBody();

if (($data["action"] ?? "") === "save_to_vault") {
    $studentId = (int)($data["student_id"] ?? 0);
    $sourceId = (int)($data["source_material_id"] ?? 0);
    if ($studentId <= 0 || $sourceId <= 0) {
        jsonResponse(400, ["error" => "student_id and source_material_id are required."]);
    }

    $srcStmt = $pdo->prepare(
        "SELECT m.*, t.title AS topic_title, t.subject_id, s.name AS subject_name,
                u.display_name AS tutor_name, u.tutor_email AS tutor_email
         FROM study_materials m
         JOIN topics t ON t.id = m.topic_id
         JOIN subjects s ON s.id = t.subject_id
         JOIN users u ON u.id = m.author_user_id
         WHERE m.id = :mid LIMIT 1"
    );
    $srcStmt->execute([":mid" => $sourceId]);
    $src = $srcStmt->fetch();
    if (!$src) {
        jsonResponse(404, ["error" => "Source material not found."]);
    }

    $subCheck = $pdo->prepare(
        "SELECT 1 FROM tutor_subscriptions
         WHERE student_id = :sid AND tutor_id = :tid AND status = 'accepted' LIMIT 1"
    );
    $subCheck->execute([":sid" => $studentId, ":tid" => (int)$src["author_user_id"]]);
    if (!$subCheck->fetch()) {
        jsonResponse(403, ["error" => "You must have an accepted subscription with this tutor to save their material."]);
    }

    $signedExplanation = packTutorAttribution(
        $src["explanation_text"] ?? null,
        $src["tutor_name"] ?? null,
        $src["tutor_email"] ?? null
    );

    $insCopy = $pdo->prepare(
        "INSERT INTO study_materials
          (topic_id, author_user_id, source_origin, material_type, title, content_text,
           solution_text, explanation_text, include_solution, resource_url, file_path, file_size_bytes)
         VALUES (:tid, :uid, 'ai_chat', :mtype, :title, :ctext, :sol, :exp, :inc_sol, :url, :fpath, :fsize)"
    );
    $insCopy->execute([
        ":tid" => (int)$src["topic_id"],
        ":uid" => $studentId,
        ":mtype" => (string)$src["material_type"],
        ":title" => (string)$src["title"],
        ":ctext" => $src["content_text"],
        ":sol" => $src["solution_text"],
        ":exp" => $signedExplanation,
        ":inc_sol" => (int)$src["include_solution"],
        ":url" => $src["resource_url"],
        ":fpath" => $src["file_path"],
        ":fsize" => $src["file_size_bytes"],
    ]);

    jsonResponse(201, [
        "saved" => true,
        "id" => (int)$pdo->lastInsertId(),
        "topic_id" => (int)$src["topic_id"],
        "title" => (string)$src["title"],
    ]);
}

$authorId = (int)($data["author_user_id"] ?? 0);
$subjectId = (int)($data["subject_id"] ?? 0);
$subjectName = trim((string)($data["subject_name"] ?? ""));
$topicId = isset($data["topic_id"]) && $data["topic_id"] !== "" ? (int)$data["topic_id"] : 0;
$topicTitle = trim((string)($data["topic_title"] ?? ""));
$materialType = strtolower(trim((string)($data["material_type"] ?? "")));
$title = trim((string)($data["title"] ?? ""));
$contentText = trim((string)($data["content_text"] ?? ""));
$solutionText = trim((string)($data["solution_text"] ?? ""));
$explanationText = trim((string)($data["explanation_text"] ?? ""));
$includeSolution = filter_var($data["include_solution"] ?? true, FILTER_VALIDATE_BOOLEAN);
$resourceUrl = trim((string)($data["resource_url"] ?? ""));

$allowedTypes = ["essay", "summary", "quiz", "homework", "diagram", "link", "pdf"];
if ($authorId <= 0 || !in_array($materialType, $allowedTypes, true) || $title === "") {
    jsonResponse(400, ["error" => "author_user_id, valid material_type, and title are required."]);
}

if ($subjectId <= 0) {
    if ($subjectName === "") {
        jsonResponse(400, ["error" => "subject_id or subject_name is required."]);
    }
    $pdo->prepare("INSERT INTO subjects (name) VALUES (:n) ON DUPLICATE KEY UPDATE name = VALUES(name)")
        ->execute([":n" => $subjectName]);
    $selS = $pdo->prepare("SELECT id FROM subjects WHERE name = :n LIMIT 1");
    $selS->execute([":n" => $subjectName]);
    $subjectId = (int)$selS->fetchColumn();
}

if ($topicId <= 0) {
    if ($topicTitle === "") {
        jsonResponse(400, ["error" => "topic_id or topic_title is required."]);
    }
    $pdo->prepare(
        "INSERT IGNORE INTO topics (subject_id, title, created_by_user_id)
         VALUES (:sid, :tt, :uid)"
    )->execute([":sid" => $subjectId, ":tt" => $topicTitle, ":uid" => $authorId]);
    $selT = $pdo->prepare("SELECT id FROM topics WHERE subject_id = :sid AND title = :tt LIMIT 1");
    $selT->execute([":sid" => $subjectId, ":tt" => $topicTitle]);
    $topicId = (int)$selT->fetchColumn();
}

$filePath = null;
$fileSize = null;
if ($isMultipart && isset($_FILES["file"]) && (int)($_FILES["file"]["error"] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
    try {
        $allowedMimes = $materialType === "pdf"
            ? ["application/pdf"]
            : ["image/jpeg", "image/png", "image/webp", "application/pdf"];
        $saved = saveUploadedAsset($_FILES["file"], "materials", getPdfMaxBytes(), $allowedMimes);
        $filePath = $saved["file_path"];
        $fileSize = $saved["file_size_bytes"];
    } catch (Throwable $e) {
        jsonResponse(400, ["error" => $e->getMessage()]);
    }
}

$ins = $pdo->prepare(
    "INSERT INTO study_materials
      (topic_id, author_user_id, source_origin, material_type, title, content_text,
       solution_text, explanation_text, include_solution, resource_url, file_path, file_size_bytes)
     VALUES (:tid, :uid, 'tutor_upload', :mtype, :title, :ctext, :sol, :exp, :inc_sol, :url, :fpath, :fsize)"
);
$ins->execute([
    ":tid" => $topicId,
    ":uid" => $authorId,
    ":mtype" => $materialType,
    ":title" => $title,
    ":ctext" => $contentText !== "" ? $contentText : null,
    ":sol" => ($includeSolution && $solutionText !== "") ? $solutionText : null,
    ":exp" => $explanationText !== "" ? $explanationText : null,
    ":inc_sol" => $includeSolution ? 1 : 0,
    ":url" => $resourceUrl !== "" ? $resourceUrl : null,
    ":fpath" => $filePath,
    ":fsize" => $fileSize,
]);

jsonResponse(201, [
    "id" => (int)$pdo->lastInsertId(),
    "topic_id" => $topicId,
    "material_type" => $materialType,
    "title" => $title,
    "file_path" => $filePath,
    "file_size_bytes" => $fileSize,
]);