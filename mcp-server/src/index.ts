import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { pool } from "./db.js";

const server = new McpServer({
  name: "tutorforge-ai-mcp",
  version: "1.0.0",
});

server.tool(
  "list_subjects_and_topics",
  "List all subjects and their topics in TutorForge AI",
  async () => {
    const [rows] = await pool.query(
      `SELECT s.id AS subject_id, s.name AS subject_name, s.description,
              t.id AS topic_id, t.title AS topic_title
       FROM subjects s
       LEFT JOIN topics t ON t.subject_id = s.id
       ORDER BY s.name ASC, t.title ASC`
    );
    return {
      content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
    };
  }
);

server.tool(
  "save_study_material",
  "Save a summary, essay, quiz, homework, diagram image, web/YouTube link, or PDF under a subject topic",
  {
    subject_name: z.string().min(1),
    topic_title: z.string().min(1),
    author_user_id: z.number().int().positive(),
    source_origin: z.enum(["tutor_upload", "ai_chat", "ai_research"]).default("ai_chat"),
    material_type: z.enum(["essay", "summary", "quiz", "homework", "diagram", "link", "pdf"]),
    title: z.string().min(1),
    content_text: z.string().optional(),
    solution_text: z.string().optional(),
    explanation_text: z.string().optional(),
    include_solution: z.boolean().default(true),
    resource_url: z.string().optional(),
    file_path: z.string().optional(),
    file_size_bytes: z.number().int().nonnegative().optional(),
  },
  async (args) => {
    await pool.query(
      `INSERT INTO subjects (name) VALUES (?)
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      [args.subject_name.trim()]
    );
    const [subjRows]: any = await pool.query(
      "SELECT id FROM subjects WHERE name = ? LIMIT 1",
      [args.subject_name.trim()]
    );
    const subjectId = subjRows[0].id;

    await pool.query(
      `INSERT IGNORE INTO topics (subject_id, title, created_by_user_id)
       VALUES (?, ?, ?)`,
      [subjectId, args.topic_title.trim(), args.author_user_id]
    );
    const [topicRows]: any = await pool.query(
      "SELECT id FROM topics WHERE subject_id = ? AND title = ? LIMIT 1",
      [subjectId, args.topic_title.trim()]
    );
    const topicId = topicRows[0].id;

    const [insertRes]: any = await pool.query(
      `INSERT INTO study_materials
        (topic_id, author_user_id, source_origin, material_type, title, content_text,
         solution_text, explanation_text, include_solution, resource_url, file_path, file_size_bytes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        topicId,
        args.author_user_id,
        args.source_origin,
        args.material_type,
        args.title.trim(),
        args.content_text ?? null,
        args.include_solution ? (args.solution_text ?? null) : null,
        args.explanation_text ?? null,
        args.include_solution ? 1 : 0,
        args.resource_url ?? null,
        args.file_path ?? null,
        args.file_size_bytes ?? null,
      ]
    );

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            material_id: insertRes.insertId,
            subject_id: subjectId,
            topic_id: topicId,
            material_type: args.material_type,
          }),
        },
      ],
    };
  }
);

server.tool(
  "get_topic_study_context",
  "Gather saved materials and prior study sessions for a topic to build summaries, homework help, or exam MCQs",
  {
    topic_id: z.number().int().positive(),
    student_id: z.number().int().positive().optional(),
  },
  async ({ topic_id, student_id }) => {
    const [materials] = await pool.query(
      `SELECT id, material_type, source_origin, title, content_text, solution_text,
              explanation_text, include_solution, resource_url, file_path, created_at
       FROM study_materials
       WHERE topic_id = ?
       ORDER BY created_at DESC`,
      [topic_id]
    );

    let sessions: any[] = [];
    if (student_id) {
      const [sessRows] = await pool.query(
        `SELECT mode, user_message, ai_response, attachment_url, created_at
         FROM ai_study_sessions
         WHERE topic_id = ? AND student_id = ?
         ORDER BY created_at ASC`,
        [topic_id, student_id]
      );
      sessions = sessRows as any[];
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ topic_id, materials, sessions }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "get_tutor_subscriptions",
  "Inspect subscription status for a student or list pending/accepted subscribers for a tutor",
  {
    user_id: z.number().int().positive(),
    role: z.enum(["student", "tutor"]),
  },
  async ({ user_id, role }) => {
    if (role === "student") {
      const [rows] = await pool.query(
        `SELECT ts.id, ts.status, ts.requested_at, ts.responded_at,
                u.id AS tutor_id, u.display_name AS tutor_name, u.tutor_email, u.bio
         FROM tutor_subscriptions ts
         JOIN users u ON u.id = ts.tutor_id
         WHERE ts.student_id = ?
         ORDER BY ts.requested_at DESC`,
        [user_id]
      );
      return { content: [{ type: "text", text: JSON.stringify(rows, null, 2) }] };
    }

    const [rows] = await pool.query(
      `SELECT ts.id, ts.status, ts.requested_at, ts.responded_at,
              u.id AS student_id, u.display_name AS student_name, u.username
       FROM tutor_subscriptions ts
       JOIN users u ON u.id = ts.student_id
       WHERE ts.tutor_id = ?
       ORDER BY FIELD(ts.status, 'pending', 'accepted', 'rejected'), ts.requested_at DESC`,
      [user_id]
    );
    return { content: [{ type: "text", text: JSON.stringify(rows, null, 2) }] };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("MCP server failed:", err);
  process.exit(1);
});