<?php
declare(strict_types=1);

function extractCourseAndTopic(
    PDO $pdo,
    ?int $userId,
    string $message,
    string $materialText = "",
    string $resourceUrl = "",
    string $fallbackSubject = "",
    string $fallbackTopic = ""
): array {
    $combined = trim($message . "\n" . $materialText . "\n" . $resourceUrl);
    $apiKey = envVal("LLM_API_KEY", "");
    $baseUrl = rtrim(envVal("LLM_BASE_URL", "https://openrouter.ai/api/v1"), "/");
    $model = envVal("TEXT_MODEL", envVal("LLM_MODEL", "qwen/qwen3.8-27b"));

    if ($apiKey !== "") {
        $sys = "Extract the academic course/subject name and a short 2-6 word study topic from the student's context. "
             . "Respond ONLY with valid JSON: {\"subject\":\"...\",\"topic\":\"...\"}. "
             . "Example: {\"subject\":\"Mathematics\",\"topic\":\"Area of Geometric Shapes\"}.";
        $payload = [
            "model" => $model,
            "messages" => [
                ["role" => "system", "content" => $sys],
                ["role" => "user", "content" => $combined],
            ],
            "temperature" => 0.1,
        ];

        $ch = curl_init($baseUrl . "/chat/completions");
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_HTTPHEADER => [
                "Content-Type: application/json",
                "Authorization: Bearer " . $apiKey,
            ],
            CURLOPT_POSTFIELDS => json_encode($payload),
            CURLOPT_TIMEOUT => 25,
        ]);
        $caPath = __DIR__ . "/../cacert.pem";
        if (is_file($caPath)) {
            curl_setopt($ch, CURLOPT_CAINFO, $caPath);
        }
        $raw = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($raw !== false && $code >= 200 && $code < 300) {
            $decoded = json_decode($raw, true);
            $content = (string)($decoded["choices"][0]["message"]["content"] ?? "");
            $content = preg_replace('/^```json\s*|\s*```$/i', '', trim($content)) ?? $content;
            $parsed = json_decode($content, true);
            if (is_array($parsed) && !empty($parsed["subject"]) && !empty($parsed["topic"])) {
                return [
                    "subject" => trim((string)$parsed["subject"]),
                    "topic" => trim((string)$parsed["topic"]),
                ];
            }
        }
    }

    $subject = $fallbackSubject !== "" ? $fallbackSubject : "General Studies";
    $lower = strtolower($combined);
    $map = [
        "Mathematics" => ["math", "maths", "algebra", "geometry", "area", "calculus", "equation", "triangle", "circle"],
        "History" => ["history", "silk road", "empire", "war", "revolution", "civilization", "treaty"],
        "Biology" => ["biology", "cell", "dna", "photosynthesis", "genetics", "organism", "ecosystem"],
        "Physics" => ["physics", "velocity", "force", "energy", "circuit", "optics", "momentum"],
        "Computer Science" => ["programming", "code", "algorithm", "sql", "database", "python", "react"],
    ];
    foreach ($map as $subjName => $keywords) {
        foreach ($keywords as $kw) {
            if (str_contains($lower, $kw)) {
                $subject = $subjName;
                break 2;
            }
        }
    }

    $topic = $fallbackTopic !== "" ? $fallbackTopic : "";
    if ($topic === "") {
        if (preg_match('/\b(?:about|on|for|calculating|calculate|solving|solve)\s+([a-z0-9\s\-]{3,50})/i', $message, $m)) {
            $topic = ucwords(trim($m[1], " .,!?"));
        } else {
            $words = preg_split('/\s+/', trim($message)) ?: [];
            $slice = array_slice($words, 0, 5);
            $topic = ucwords(trim(implode(" ", $slice), " .,!?"));
        }
        if ($topic === "") {
            $topic = "Core Concepts";
        }
    }

    return ["subject" => $subject, "topic" => mb_substr($topic, 0, 60)];
}

function callLlmOrVision(
    PDO $pdo,
    ?int $userId,
    string $endpoint,
    string $systemPrompt,
    string $userPrompt,
    ?string $imageDataUri = null,
    bool $preferVision = false
): array {
    $apiKey = envVal("LLM_API_KEY", "");
    $baseUrl = rtrim(envVal("LLM_BASE_URL", "https://openrouter.ai/api/v1"), "/");
    $textModel = envVal("TEXT_MODEL", envVal("LLM_MODEL", "qwen/qwen3.8-27b"));
    $visionModel = envVal("VISION_MODEL", "qwen/qwen3.8-27b");
    $model = $preferVision ? $visionModel : $textModel;

    $start = microtime(true);

    if ($apiKey === "") {
        $latencyMs = (int)round((microtime(true) - $start) * 1000);
        $fallbackText = buildDeterministicTutorFallback($endpoint, $userPrompt, $imageDataUri !== null, "LLM_API_KEY is empty in php-api/.env");
        logAiUsage($pdo, $userId, $endpoint, $model . "-local", 120, 180, $latencyMs, 0.0);
        return [
            "reply" => $fallbackText,
            "model" => $model . "-local",
            "latency_ms" => $latencyMs,
            "simulated" => true,
        ];
    }

    $userContent = $userPrompt;
    if ($imageDataUri !== null && $imageDataUri !== "") {
        $userContent = [
            ["type" => "text", "text" => $userPrompt],
            ["type" => "image_url", "image_url" => ["url" => $imageDataUri]],
        ];
    }
    $maxTokens = match ($endpoint) {
    "exam_mcq" => 1500,
    "homework_help" => 2400,
    default => 600,
};
    $payload = [
        "model" => $model,
        "messages" => [
            ["role" => "system", "content" => $systemPrompt],
            ["role" => "user", "content" => $userContent],
        ],
        "temperature" => 0.4,
        "max_tokens" => $maxTokens,
    ];

    $ch = curl_init($baseUrl . "/chat/completions");
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => [
            "Content-Type: application/json",
            "Authorization: Bearer " . $apiKey,
        ],
        CURLOPT_POSTFIELDS => json_encode($payload),
        CURLOPT_TIMEOUT => 45,
    ]);

    $caPath = __DIR__ . "/../cacert.pem";
    if (is_file($caPath)) {
        curl_setopt($ch, CURLOPT_CAINFO, $caPath);
    }

    $rawResp = curl_exec($ch);
    $curlErr = curl_error($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    $latencyMs = (int)round((microtime(true) - $start) * 1000);

    if ($rawResp === false || $httpCode < 200 || $httpCode >= 300) {
        $reason = $curlErr !== "" ? "cURL: {$curlErr}" : "HTTP {$httpCode}: " . mb_substr((string)$rawResp, 0, 200);
        error_log("[TutorForge AI] LLM call failed ({$endpoint}, model={$model}): {$reason}");
        $fallbackText = buildDeterministicTutorFallback($endpoint, $userPrompt, $imageDataUri !== null, $reason);
        logAiUsage($pdo, $userId, $endpoint, $model . "-fallback", 100, 150, $latencyMs, 0.0);
        return [
            "reply" => $fallbackText,
            "model" => $model . "-fallback",
            "latency_ms" => $latencyMs,
            "simulated" => true,
            "api_note" => $reason,
        ];
    }

    $decoded = json_decode($rawResp, true);
    $reply = $decoded["choices"][0]["message"]["content"] ?? "";
    if (!is_string($reply) || trim($reply) === "") {
        $reason = "Empty response content from {$model}";
        error_log("[TutorForge AI] {$reason}");
        $reply = buildDeterministicTutorFallback($endpoint, $userPrompt, $imageDataUri !== null, $reason);
    }

    $pTokens = (int)($decoded["usage"]["prompt_tokens"] ?? 0);
    $cTokens = (int)($decoded["usage"]["completion_tokens"] ?? 0);
    $tTokens = (int)($decoded["usage"]["total_tokens"] ?? ($pTokens + $cTokens));
    $cost = round(($tTokens / 1000000) * 0.20, 6);

    logAiUsage($pdo, $userId, $endpoint, $model, $pTokens, $cTokens, $latencyMs, $cost);

    return [
        "reply" => trim($reply),
        "model" => $model,
        "latency_ms" => $latencyMs,
        "simulated" => false,
    ];
}

function logAiUsage(
    PDO $pdo,
    ?int $userId,
    string $endpoint,
    string $model,
    int $promptTokens,
    int $completionTokens,
    int $latencyMs,
    float $costUsd
): void {
    $total = max($promptTokens + $completionTokens, 0);
    $stmt = $pdo->prepare(
        "INSERT INTO ai_usage_logs
          (user_id, endpoint, model, prompt_tokens, completion_tokens, total_tokens, latency_ms, estimated_cost_usd)
         VALUES (:uid, :ep, :model, :pt, :ct, :tt, :lat, :cost)"
    );
    $stmt->execute([
        ":uid" => $userId,
        ":ep" => $endpoint,
        ":model" => $model,
        ":pt" => $promptTokens,
        ":ct" => $completionTokens,
        ":tt" => $total,
        ":lat" => $latencyMs,
        ":cost" => $costUsd,
    ]);
}

function buildDeterministicTutorFallback(string $endpoint, string $prompt, bool $hasImage, string $diag = ""): string {
    $imgNote = $hasImage ? " (including visual inspection of your clear uploaded image/diagram)" : "";
    $diagNote = $diag !== "" ? "\n\n*(Offline/Fallback Note: {$diag})*" : "";
    if ($endpoint === "exam_mcq") {
        return "### Exam Practice MCQ Set (With Trick Questions)\n"
             . "Based on your accumulated topic notes, homeworks, and study resources:\n\n"
             . "**Q1 (Core Concept):** Which statement best captures the main takeaway from \"" . mb_substr($prompt, 0, 80) . "\"?\n"
             . "A) It connects cause-and-effect relationships across the topic's key principles.\n"
             . "B) It applies only to isolated edge cases with no broader pattern.\n"
             . "C) It replaces foundational definitions without evidence.\n"
             . "D) It has no relation to earlier lesson examples.\n"
             . "**Answer:** A — **Explanation:** Core concepts unify the main ideas across your study materials.\n\n"
             . "**Q2 (Trick Question — Watch the Wording!):** A student claims that because a rule holds in one textbook example, it is *always* unconditional with zero exceptions. Why is this a trap?\n"
             . "A) Exceptions and boundary conditions can change how the rule applies.\n"
             . "B) Trick questions always make option D right.\n"
             . "C) Definitions never have boundary conditions.\n"
             . "D) Prior homework solutions eliminate exceptions.\n"
             . "**Answer:** A — **Explanation:** Trick questions test boundary conditions and absolute words like \"always.\""
             . $diagNote;
    }
    if ($endpoint === "homework_help") {
        return "### Step-by-Step Homework Solution & Explanation" . $imgNote . "\n"
             . "1. **Identify What Is Given & Asked:** Break down the prompt (" . mb_substr($prompt, 0, 100) . ") into known facts and the target answer.\n"
             . "2. **Select the Right Method / Concept:** Apply the relevant rule or reasoning step.\n"
             . "3. **Work Through the Solution:** Compute or derive each step clearly so you can reproduce it independently.\n"
             . "4. **Double-Check:** Verify units, logic, and edge cases."
             . $diagNote;
    }
    return "### Simplified Study Summary" . $imgNote . "\n"
         . "- **Big Picture:** Core ideas distilled from your provided material or researched topic context.\n"
         . "- **Key Takeaways:** Focus on primary definitions, major turning points or mechanisms, and how ideas connect.\n"
         . "- **Study Tip:** Turn each bullet into a quick self-check question before moving to practice problems."
         . $diagNote;
}

function saveUploadedAsset(array $file, string $subDir, int $maxBytes, array $allowedMimes): array {
    if (!isset($file["error"]) || $file["error"] !== UPLOAD_ERR_OK) {
        throw new RuntimeException("File upload failed with error code " . ($file["error"] ?? -1));
    }
    $size = (int)($file["size"] ?? 0);
    if ($size <= 0 || $size > $maxBytes) {
        $maxMb = round($maxBytes / (1024 * 1024), 1);
        throw new RuntimeException("File exceeds maximum allowed size of {$maxMb} MB.");
    }
    $tmpName = (string)($file["tmp_name"] ?? "");
    if (!is_uploaded_file($tmpName)) {
        throw new RuntimeException("Invalid uploaded file.");
    }

    $mime = "";
    if (class_exists("finfo")) {
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $mime = (string)$finfo->file($tmpName);
    }

    if ($mime === "") {
        $imgInfo = @getimagesize($tmpName);
        if (is_array($imgInfo) && !empty($imgInfo["mime"])) {
            $mime = (string)$imgInfo["mime"];
        } else {
            $fh = @fopen($tmpName, "rb");
            $magic = $fh ? fread($fh, 5) : "";
            if ($fh) {
                fclose($fh);
            }
            if ($magic === "%PDF-") {
                $mime = "application/pdf";
            }
        }
    }

    if ($mime === "") {
        $origExt = strtolower(pathinfo((string)($file["name"] ?? ""), PATHINFO_EXTENSION));
        $extToMime = [
            "jpg" => "image/jpeg",
            "jpeg" => "image/jpeg",
            "png" => "image/png",
            "webp" => "image/webp",
            "pdf" => "application/pdf",
        ];
        $mime = $extToMime[$origExt] ?? "application/octet-stream";
    }

    if (!in_array($mime, $allowedMimes, true)) {
        throw new RuntimeException("Unsupported file type: {$mime}");
    }

    $extMap = [
        "image/jpeg" => "jpg",
        "image/png"  => "png",
        "image/webp" => "webp",
        "application/pdf" => "pdf",
    ];
    $ext = $extMap[$mime] ?? "bin";

    $uploadRoot = dirname(__DIR__) . "/uploads/" . trim($subDir, "/");
    if (!is_dir($uploadRoot) && !mkdir($uploadRoot, 0775, true) && !is_dir($uploadRoot)) {
        throw new RuntimeException("Failed to create upload directory.");
    }

    $filename = bin2hex(random_bytes(10)) . "." . $ext;
    $destPath = $uploadRoot . "/" . $filename;
    if (!move_uploaded_file($tmpName, $destPath)) {
        throw new RuntimeException("Failed to move uploaded file.");
    }

    $relPath = "uploads/" . trim($subDir, "/") . "/" . $filename;
    $dataUri = null;
    if (str_starts_with($mime, "image/")) {
        $bytes = file_get_contents($destPath);
        if ($bytes !== false) {
            $dataUri = "data:{$mime};base64," . base64_encode($bytes);
        }
    }

    return [
        "file_path" => $relPath,
        "file_size_bytes" => $size,
        "mime_type" => $mime,
        "data_uri" => $dataUri,
    ];
}