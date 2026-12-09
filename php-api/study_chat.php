<?php
declare(strict_types=1);

require_once __DIR__ . "/config.php";
require_once __DIR__ . "/lib/ai_engine.php";

$pdo = getDb();
$method = $_SERVER["REQUEST_METHOD"];

if ($method === "GET") {
    $studentId = isset($_GET["student_id"]) ? (int)$_GET["student_id"] : 0;
    $topicId = isset($_GET["topic_id"]) ? (int)$_GET["topic_id"] : 0;

    $sql = "SELECT s.id, s.student_id, s.subject_id, subj.name AS subject_name,
                   s.topic_id, t.title AS topic_title, s.mode, s.user_message,
                   s.ai_response, s.attachment_url, s.created_at
            FROM ai_study_sessions s
            JOIN subjects subj ON subj.id = s.subject_id
            LEFT JOIN topics t ON t.id = s.topic_id
            WHERE 1=1";
    $params = [];
    if ($studentId > 0) {
        $sql .= " AND s.student_id = :sid";
        $params[":sid"] = $studentId;
    }
    if ($topicId > 0) {
        $sql .= " AND s.topic_id = :tid";
        $params[":tid"] = $topicId;
    }
    $sql .= " ORDER BY s.created_at DESC LIMIT 50";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    jsonResponse(200, ["sessions" => $stmt->fetchAll()]);
}

if ($method !== "POST") {
    jsonResponse(405, ["error" => "Method not allowed"]);
}

$jsonBody = readJsonBody();
$body = array_merge($_POST, $jsonBody);
if (empty($body["student_id"]) && isset($_REQUEST["student_id"])) {
    $body["student_id"] = $_REQUEST["student_id"];
}
if (empty($body["message"]) && isset($_REQUEST["message"])) {
    $body["message"] = $_REQUEST["message"];
}
$isMultipart = !empty($_FILES) || str_contains(strtolower($_SERVER["CONTENT_TYPE"] ?? ""), "multipart/form-data");

$studentId = (int)($body["student_id"] ?? 0);
$subjectId = (int)($body["subject_id"] ?? 0);
$subjectNameInput = trim((string)($body["subject_name"] ?? ""));
$topicId = isset($body["topic_id"]) && $body["topic_id"] !== "" && (int)$body["topic_id"] > 0
    ? (int)$body["topic_id"]
    : null;
$topicTitleInput = trim((string)($body["topic_title"] ?? ""));
if (strtolower($topicTitleInput) === "auto") {
    $topicTitleInput = "";
}
$mode = (string)($body["mode"] ?? "study_summary"); // study_summary | homework_help | exam_mcq
$message = trim((string)($body["message"] ?? ""));
$materialText = trim((string)($body["material_text"] ?? ""));
$resourceUrl = trim((string)($body["resource_url"] ?? ""));
$saveToDb = filter_var($body["save_to_db"] ?? true, FILTER_VALIDATE_BOOLEAN);

if ($studentId <= 0 || $message === "") {
    jsonResponse(400, ["error" => "student_id and message are required."]);
}
if (!in_array($mode, ["study_summary", "homework_help", "exam_mcq"], true)) {
    jsonResponse(400, ["error" => "Invalid study mode."]);
}

$fallbackSubject = "";
if ($subjectId > 0) {
    $selSubj = $pdo->prepare("SELECT id, name FROM subjects WHERE id = :id LIMIT 1");
    $selSubj->execute([":id" => $subjectId]);
    $sRow = $selSubj->fetch();
    if ($sRow) {
        $fallbackSubject = (string)$sRow["name"];
    }
} elseif ($subjectNameInput !== "" && strtolower($subjectNameInput) !== "auto") {
    $fallbackSubject = $subjectNameInput;
}

$fallbackTopic = "";
if ($topicId !== null) {
    $selTop = $pdo->prepare("SELECT title FROM topics WHERE id = :id LIMIT 1");
    $selTop->execute([":id" => $topicId]);
    $tRow = $selTop->fetch();
    if ($tRow && $topicTitleInput === "") {
        $fallbackTopic = (string)$tRow["title"];
    }
}
if ($topicTitleInput !== "") {
    $fallbackTopic = $topicTitleInput;
}

$extracted = extractCourseAndTopic(
    $pdo,
    $studentId,
    $message,
    $materialText,
    $resourceUrl,
    $fallbackSubject,
    $fallbackTopic
);
$subjectNameInput = $extracted["subject"];
$topicTitleInput = $extracted["topic"];

$insSubj = $pdo->prepare(
    "INSERT INTO subjects (name) VALUES (:n) ON DUPLICATE KEY UPDATE name = VALUES(name)"
);
$insSubj->execute([":n" => $subjectNameInput]);
$selSubj = $pdo->prepare("SELECT id FROM subjects WHERE name = :n LIMIT 1");
$selSubj->execute([":n" => $subjectNameInput]);
$subjectId = (int)$selSubj->fetchColumn();

if ($topicTitleInput !== "") {
    $insTopic = $pdo->prepare(
        "INSERT IGNORE INTO topics (subject_id, title, created_by_user_id)
         VALUES (:sid, :title, :uid)"
    );
    $insTopic->execute([":sid" => $subjectId, ":title" => $topicTitleInput, ":uid" => $studentId]);
    $selTopic = $pdo->prepare(
        "SELECT id FROM topics WHERE subject_id = :sid AND title = :title LIMIT 1"
    );
    $selTopic->execute([":sid" => $subjectId, ":title" => $topicTitleInput]);
    $foundTid = $selTopic->fetchColumn();
    $topicId = $foundTid ? (int)$foundTid : null;
}

// Optional image attachment (clear essay photo, diagram, or homework photo)
$imageDataUri = null;
$attachmentUrl = null;
if ($isMultipart && isset($_FILES["image"]) && (int)($_FILES["image"]["error"] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
    try {
        $savedImg = saveUploadedAsset(
            $_FILES["image"],
            "chat_images",
            getPdfMaxBytes(),
            ["image/jpeg", "image/png", "image/webp"]
        );
        $imageDataUri = $savedImg["data_uri"];
        $attachmentUrl = $savedImg["file_path"];
    } catch (Throwable $e) {
        jsonResponse(400, ["error" => $e->getMessage()]);
    }
}

$savedMaterialsCreated = [];

if ($mode === "study_summary") {
    $hasProvidedMaterial = ($materialText !== "" || $resourceUrl !== "" || $imageDataUri !== null);
    if (!$hasProvidedMaterial) {
        $systemPrompt = "You are a concise AI Tutor teaching '{$subjectNameInput}' on '{$topicTitleInput}'. "
            . "Give a brief, clear summary of the core concepts and key points using short bullet points (aim for ~120-180 words max). Skip long intros, filler, and practice MCQs.";
        $userPrompt = "Student request: {$message}\nCourse: {$subjectNameInput}\nTopic: {$topicTitleInput}";
    } else {
        $systemPrompt = "You are a concise AI Tutor teaching '{$subjectNameInput}' on '{$topicTitleInput}'. "
            . "Extract the main ideas from the provided material into a short, clear summary with brief explanations (aim for ~120-200 words max). Skip filler and practice MCQs.";
        $userPrompt = "Student message: {$message}\nCourse: {$subjectNameInput}\nTopic: {$topicTitleInput}\n"
            . ($materialText !== "" ? "Provided study text/essay:\n{$materialText}\n" : "")
            . ($resourceUrl !== "" ? "Provided link: {$resourceUrl}\n" : "");
    }

    $ai = callLlmOrVision($pdo, $studentId, "study_summary", $systemPrompt, $userPrompt, $imageDataUri, $imageDataUri !== null);

    if ($saveToDb && $topicId !== null) {
        $origin = $hasProvidedMaterial ? "ai_chat" : "ai_research";
        $ins = $pdo->prepare(
            "INSERT INTO study_materials
              (topic_id, author_user_id, source_origin, material_type, title, content_text, explanation_text, include_solution)
             VALUES (:tid, :uid, :origin, 'summary', :title, :content, :exp, 1)"
        );
        $ins->execute([
            ":tid" => $topicId,
            ":uid" => $studentId,
            ":origin" => $origin,
            ":title" => ($hasProvidedMaterial ? "Extracted Summary" : "Researched Summary") . " — {$topicTitleInput}",
            ":content" => $ai["reply"],
            ":exp" => "Short study summary for {$subjectNameInput} / {$topicTitleInput}.",
        ]);
        $savedMaterialsCreated[] = ["type" => "summary", "id" => (int)$pdo->lastInsertId()];

        if ($attachmentUrl !== null) {
            $insImg = $pdo->prepare(
                "INSERT INTO study_materials
                  (topic_id, author_user_id, source_origin, material_type, title, content_text, explanation_text, file_path)
                 VALUES (:tid, :uid, 'ai_chat', 'diagram', :title, :content, :exp, :fpath)"
            );
            $insImg->execute([
                ":tid" => $topicId,
                ":uid" => $studentId,
                ":title" => "Study Image/Diagram — {$topicTitleInput}",
                ":content" => $message,
                ":exp" => "Uploaded visual reference for {$topicTitleInput}.",
                ":fpath" => $attachmentUrl,
            ]);
            $savedMaterialsCreated[] = ["type" => "diagram", "id" => (int)$pdo->lastInsertId()];
        }
        if ($resourceUrl !== "") {
            $insLink = $pdo->prepare(
                "INSERT INTO study_materials
                  (topic_id, author_user_id, source_origin, material_type, title, content_text, explanation_text, resource_url)
                 VALUES (:tid, :uid, 'ai_chat', 'link', :title, :content, :exp, :url)"
            );
            $insLink->execute([
                ":tid" => $topicId,
                ":uid" => $studentId,
                ":title" => "Study Resource Link — {$topicTitleInput}",
                ":content" => $message,
                ":exp" => "Linked study source for {$topicTitleInput}.",
                ":url" => $resourceUrl,
            ]);
            $savedMaterialsCreated[] = ["type" => "link", "id" => (int)$pdo->lastInsertId()];
        }
    }
} elseif ($mode === "homework_help") {
    $systemPrompt = "You are a concise AI Tutor helping with homework in '{$subjectNameInput}' on '{$topicTitleInput}'. "
        . "Give the direct answer and short step-by-step explanations without long greetings or repetition (aim for ~120-200 words max).";
    $userPrompt = "Course: {$subjectNameInput}\nTopic: {$topicTitleInput}\nHomework question: {$message}\n"
        . ($materialText !== "" ? "Additional context:\n{$materialText}\n" : "");

    $ai = callLlmOrVision($pdo, $studentId, "homework_help", $systemPrompt, $userPrompt, $imageDataUri, $imageDataUri !== null);

    if ($saveToDb && $topicId !== null) {
        $insHw = $pdo->prepare(
            "INSERT INTO study_materials
              (topic_id, author_user_id, source_origin, material_type, title, content_text, solution_text, explanation_text, include_solution, file_path, resource_url)
             VALUES (:tid, :uid, 'ai_chat', 'homework', :title, :q, :sol, :exp, 1, :fpath, :url)"
        );
        $insHw->execute([
            ":tid" => $topicId,
            ":uid" => $studentId,
            ":title" => "Homework Help — " . mb_substr($message, 0, 120),
            ":q" => $message . ($materialText !== "" ? "\n\n" . $materialText : ""),
            ":sol" => $ai["reply"],
            ":exp" => $ai["reply"],
            ":fpath" => $attachmentUrl,
            ":url" => $resourceUrl !== "" ? $resourceUrl : null,
        ]);
        $savedMaterialsCreated[] = ["type" => "homework", "id" => (int)$pdo->lastInsertId()];
    }
} else {
    $contextParts = [];
    if ($topicId !== null) {
        $mStmt = $pdo->prepare(
            "SELECT material_type, title, content_text, solution_text, explanation_text, resource_url
             FROM study_materials WHERE topic_id = :tid ORDER BY created_at DESC LIMIT 20"
        );
        $mStmt->execute([":tid" => $topicId]);
        foreach ($mStmt->fetchAll() as $m) {
            $contextParts[] = "[Material {$m['material_type']}] {$m['title']}: " . mb_substr((string)$m["content_text"], 0, 500)
                . ($m["explanation_text"] ? " | Explanation: " . mb_substr((string)$m["explanation_text"], 0, 300) : "")
                . ($m["resource_url"] ? " (Resource: {$m['resource_url']})" : "");
        }

        $sStmt = $pdo->prepare(
            "SELECT mode, user_message, ai_response
             FROM ai_study_sessions WHERE student_id = :sid AND topic_id = :tid ORDER BY created_at ASC LIMIT 20"
        );
        $sStmt->execute([":sid" => $studentId, ":tid" => $topicId]);
        foreach ($sStmt->fetchAll() as $sess) {
            $contextParts[] = "[Past {$sess['mode']}] Student: " . mb_substr((string)$sess["user_message"], 0, 200)
                . " | Tutor: " . mb_substr((string)$sess["ai_response"], 0, 400);
        }
    }

    $gatheredContext = count($contextParts) > 0
        ? implode("\n", $contextParts)
        : "No prior saved notes found yet; synthesize from core '{$subjectNameInput}' principles and '{$topicTitleInput}'.";

    $systemPrompt = "You are a concise exam prep AI Tutor for '{$subjectNameInput}' on '{$topicTitleInput}'. "
        . "Using the student's notes, homeworks, saved materials, and links, generate 3-4 focused MCQs including at least 1 trick question, with brief answer + explanation lines.";
    $userPrompt = "Course: {$subjectNameInput}\nTopic: {$topicTitleInput}\nRequest: {$message}\n"
        . ($materialText !== "" ? "Extra notes:\n{$materialText}\n" : "")
        . "Acquired Knowledge & Study Materials:\n{$gatheredContext}";

    $ai = callLlmOrVision($pdo, $studentId, "exam_mcq", $systemPrompt, $userPrompt, null, false);

    if ($saveToDb && $topicId !== null) {
        $insQuiz = $pdo->prepare(
            "INSERT INTO study_materials
              (topic_id, author_user_id, source_origin, material_type, title, content_text, explanation_text, include_solution)
             VALUES (:tid, :uid, 'ai_chat', 'quiz', :title, :content, :exp, 1)"
        );
        $insQuiz->execute([
            ":tid" => $topicId,
            ":uid" => $studentId,
            ":title" => "Exam MCQ Quiz — {$topicTitleInput}",
            ":content" => $ai["reply"],
            ":exp" => "Practice MCQs (including trick questions) for {$subjectNameInput} / {$topicTitleInput}.",
        ]);
        $savedMaterialsCreated[] = ["type" => "quiz", "id" => (int)$pdo->lastInsertId()];
    }
}

$insSess = $pdo->prepare(
    "INSERT INTO ai_study_sessions
      (student_id, subject_id, topic_id, mode, user_message, ai_response, attachment_url)
     VALUES (:sid, :subjid, :tid, :mode, :umsg, :aresp, :att)"
);
$insSess->execute([
    ":sid" => $studentId,
    ":subjid" => $subjectId,
    ":tid" => $topicId,
    ":mode" => $mode,
    ":umsg" => $message,
    ":aresp" => $ai["reply"],
    ":att" => $attachmentUrl,
]);

jsonResponse(200, [
    "session_id" => (int)$pdo->lastInsertId(),
    "subject_id" => $subjectId,
    "subject_name" => $subjectNameInput,
    "topic_id" => $topicId,
    "topic_title" => $topicTitleInput,
    "mode" => $mode,
    "reply" => $ai["reply"],
    "model" => $ai["model"],
    "latency_ms" => $ai["latency_ms"],
    "saved_materials" => $savedMaterialsCreated,
]);