export type UserRole = "student" | "tutor";

export interface UserProfile {
  id: number;
  username: string;
  display_name: string;
  role: UserRole;
  tutor_email?: string | null;
  bio?: string | null;
}

export interface SubjectItem {
  id: number;
  name: string;
  description?: string | null;
}

export interface TopicItem {
  id: number;
  subject_id: number;
  subject_name?: string;
  title: string;
}

export interface StudyMaterialItem {
  id: number;
  topic_id: number;
  topic_title?: string;
  subject_id?: number;
  subject_name?: string;
  author_user_id: number;
  author_name?: string;
  author_role?: UserRole;
  author_email?: string | null;
  source_origin: "tutor_upload" | "ai_chat" | "ai_research";
  material_type: "essay" | "summary" | "quiz" | "homework" | "diagram" | "link" | "pdf";
  title: string;
  content_text?: string | null;
  solution_text?: string | null;
  explanation_text?: string | null;
  include_solution: number | boolean;
  resource_url?: string | null;
  file_path?: string | null;
  file_size_bytes?: number | null;
  created_at?: string;
}

export interface SubscriptionItem {
  id: number;
  student_id: number;
  tutor_id: number;
  status: "pending" | "accepted" | "rejected";
  tutor_name?: string;
  tutor_email?: string | null;
  bio?: string | null;
  student_name?: string;
  student_username?: string;
}

export interface ChatSessionItem {
  id?: number;
  mode: "study_summary" | "homework_help" | "exam_mcq";
  user_message: string;
  ai_response: string;
  subject_name?: string;
  topic_title?: string | null;
  attachment_url?: string | null;
}

const API_BASE =
  (import.meta as any).env?.VITE_API_BASE_URL || "http://127.0.0.1:8080";

export const DEMO_TUTORS: UserProfile[] = [
  {
    id: 1,
    username: "dr_tariq",
    display_name: "Dr. Tariq Mansour",
    role: "tutor",
    tutor_email: "tariq.mansour@tutorforge.edu",
    bio: "History & humanities tutor focusing on primary sources and exam reasoning.",
  },
  {
    id: 3,
    username: "prof_layla",
    display_name: "Prof. Layla Khoury",
    role: "tutor",
    tutor_email: "layla.khoury@tutorforge.edu",
    bio: "Mathematics & quantitative problem-solving mentor.",
  },
];

const DEMO_SUBJECTS: SubjectItem[] = [
  { id: 1, name: "History", description: "World civilizations and source analysis" },
  { id: 2, name: "Mathematics", description: "Algebra, functions, and proofs" },
  { id: 3, name: "Biology", description: "Cells, genetics, and ecosystems" },
];

const DEMO_TOPICS: TopicItem[] = [
  { id: 1, subject_id: 1, subject_name: "History", title: "The Silk Road & Trade Routes" },
  { id: 2, subject_id: 2, subject_name: "Mathematics", title: "Linear Equations & Graphs" },
  { id: 3, subject_id: 3, subject_name: "Biology", title: "Cellular Respiration" },
];

const DEMO_MATERIALS: StudyMaterialItem[] = [
  {
    id: 101,
    topic_id: 1,
    topic_title: "The Silk Road & Trade Routes",
    subject_id: 1,
    subject_name: "History",
    author_user_id: 1,
    author_name: "Dr. Tariq Mansour",
    author_role: "tutor",
    author_email: "tariq.mansour@tutorforge.edu",
    source_origin: "tutor_upload",
    material_type: "summary",
    title: "Silk Road Cultural & Economic Exchange Summary",
    content_text:
      "Connected East Asia with the Mediterranean; spread silk, paper, spices, ideas, and religions while caravanserais protected merchants.",
    explanation_text: "Focus on two-way exchange rather than a single continuous road.",
    include_solution: 1,
  },
  {
    id: 102,
    topic_id: 1,
    topic_title: "The Silk Road & Trade Routes",
    subject_id: 1,
    subject_name: "History",
    author_user_id: 1,
    author_name: "Dr. Tariq Mansour",
    author_role: "tutor",
    author_email: "tariq.mansour@tutorforge.edu",
    source_origin: "tutor_upload",
    material_type: "link",
    title: "CrashCourse / Historical Overview — Silk Road",
    content_text: "Helpful video & reference link on trade networks and oasis hubs.",
    resource_url: "https://www.youtube.com/watch?v=vfe-eR-Q6oE",
    include_solution: 1,
  },
];

async function safeFetchJson(
  url: string,
  init?: RequestInit
): Promise<{ ok: boolean; data?: any; error?: string; networkDown?: boolean }> {
  try {
    const res = await fetch(url, init);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json.error || `Request failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch {
    return { ok: false, error: "Backend unreachable", networkDown: true };
  }
}

export async function listTutors(): Promise<{ tutors: UserProfile[]; demoMode: boolean }> {
  const res = await safeFetchJson(`${API_BASE}/auth.php?action=tutors`);
  if (res.ok && Array.isArray(res.data?.tutors)) {
    return { tutors: res.data.tutors, demoMode: false };
  }
  return { tutors: DEMO_TUTORS, demoMode: true };
}

export async function registerUser(payload: {
  username: string;
  password: string;
  display_name: string;
  role: UserRole;
  tutor_email?: string;
  bio?: string;
}): Promise<{ user?: UserProfile; error?: string; demoMode?: boolean }> {
  const res = await safeFetchJson(`${API_BASE}/auth.php?action=register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.ok && res.data?.user) {
    return { user: res.data.user, demoMode: false };
  }
  if (res.networkDown) {
    if (payload.role === "tutor" && (!payload.tutor_email || !payload.tutor_email.includes("@"))) {
      return { error: "Tutors must enter a valid contact email." };
    }
    return {
      demoMode: true,
      user: {
        id: Math.floor(Math.random() * 900) + 10,
        username: payload.username,
        display_name: payload.display_name,
        role: payload.role,
        tutor_email: payload.role === "tutor" ? payload.tutor_email || null : null,
        bio: payload.bio || null,
      },
    };
  }
  return { error: res.error || "Could not register account." };
}

export async function loginUser(
  username: string,
  password: string
): Promise<{ user?: UserProfile; error?: string; demoMode?: boolean }> {
  const res = await safeFetchJson(`${API_BASE}/auth.php?action=login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (res.ok && res.data?.user) {
    return { user: res.data.user, demoMode: false };
  }
  if (res.networkDown) {
    const matchedTutor = DEMO_TUTORS.find((t) => t.username === username);
    if (matchedTutor) {
      return { user: matchedTutor, demoMode: true };
    }
    return {
      demoMode: true,
      user: {
        id: 2,
        username: username || "nadia_s",
        display_name: username === "dr_tariq" ? "Dr. Tariq Mansour" : "Nadia Haddad",
        role: username === "dr_tariq" ? "tutor" : "student",
        tutor_email: username === "dr_tariq" ? "tariq.mansour@tutorforge.edu" : null,
      },
    };
  }
  return { error: res.error || "Invalid credentials." };
}

export async function sendStudyChat(params: {
  student_id: number;
  subject_id?: number;
  subject_name?: string;
  topic_id?: number | null;
  topic_title?: string;
  mode: "study_summary" | "homework_help" | "exam_mcq";
  message: string;
  material_text?: string;
  resource_url?: string;
  imageFile?: File | null;
}): Promise<{
  reply: string;
  mode: string;
  subject_name?: string;
  topic_title?: string | null;
  saved_materials?: any[];
  demoMode?: boolean;
}> {
  const form = new FormData();
  form.append("student_id", String(params.student_id));
  if (params.subject_id) form.append("subject_id", String(params.subject_id));
  if (params.subject_name) form.append("subject_name", params.subject_name);
  if (params.topic_id) form.append("topic_id", String(params.topic_id));
  if (params.topic_title) form.append("topic_title", params.topic_title);
  form.append("mode", params.mode);
  form.append("message", params.message);
  if (params.material_text) form.append("material_text", params.material_text);
  if (params.resource_url) form.append("resource_url", params.resource_url);
  if (params.imageFile) form.append("image", params.imageFile);

  const res = await safeFetchJson(`${API_BASE}/study_chat.php`, {
    method: "POST",
    body: form,
  });

  if (res.ok && typeof res.data?.reply === "string") {
    return {
      reply: res.data.reply,
      mode: res.data.mode || params.mode,
      subject_name: res.data.subject_name,
      topic_title: res.data.topic_title,
      saved_materials: res.data.saved_materials || [],
      demoMode: false,
    };
  }

  const subj = params.subject_name || "General Studies";
  const topic = params.topic_title || "Selected Topic";
  return {
    demoMode: true,
    mode: params.mode,
    subject_name: subj,
    topic_title: topic,
    reply: `### Study Response — ${topic} (${subj})\nUnable to reach backend API. Please verify your PHP server and Groq API configuration.`,
  };
}

export async function fetchMaterials(
  viewerId?: number,
  viewerRole?: UserRole,
  topicId?: number
): Promise<{
  subjects: SubjectItem[];
  topics: TopicItem[];
  materials: StudyMaterialItem[];
  subscribedMaterials: StudyMaterialItem[];
  demoMode: boolean;
}> {
  const qs = new URLSearchParams();
  if (viewerId) qs.set("viewer_id", String(viewerId));
  if (viewerRole) qs.set("viewer_role", viewerRole);
  if (topicId) qs.set("topic_id", String(topicId));

  const res = await safeFetchJson(`${API_BASE}/materials.php?${qs.toString()}`);
  if (res.ok && Array.isArray(res.data?.materials)) {
    return {
      subjects: res.data.subjects || DEMO_SUBJECTS,
      topics: res.data.topics || DEMO_TOPICS,
      materials: res.data.materials,
      subscribedMaterials: Array.isArray(res.data.subscribed_materials)
        ? res.data.subscribed_materials
        : [],
      demoMode: false,
    };
  }
  const filtered = topicId ? DEMO_MATERIALS.filter((m) => m.topic_id === topicId) : DEMO_MATERIALS;
  return {
    subjects: DEMO_SUBJECTS,
    topics: DEMO_TOPICS,
    materials: filtered,
    subscribedMaterials: [],
    demoMode: true,
  };
}

export async function saveMaterialToVault(
  sourceMaterialId: number,
  studentId: number
): Promise<{ ok: boolean; error?: string }> {
  const res = await safeFetchJson(`${API_BASE}/materials.php`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "save_to_vault",
      source_material_id: sourceMaterialId,
      student_id: studentId,
    }),
  });
  if (res.ok || res.networkDown) {
    return { ok: true };
  }
  return { ok: false, error: res.error || "Could not save material to vault." };
}

export async function deleteMaterial(
  materialId: number,
  actorUserId?: number
): Promise<{ ok: boolean; error?: string }> {
  const qs = new URLSearchParams({ id: String(materialId) });
  if (actorUserId) qs.set("actor_user_id", String(actorUserId));
  const res = await safeFetchJson(`${API_BASE}/materials.php?${qs.toString()}`, {
    method: "DELETE",
  });
  if (res.ok || res.networkDown) {
    return { ok: true };
  }
  return { ok: false, error: res.error || "Failed to delete material." };
}

export async function uploadMaterial(params: {
  author_user_id: number;
  subject_id?: number;
  subject_name?: string;
  topic_id?: number;
  topic_title?: string;
  material_type: StudyMaterialItem["material_type"];
  title: string;
  content_text?: string;
  solution_text?: string;
  explanation_text?: string;
  include_solution: boolean;
  resource_url?: string;
  file?: File | null;
}): Promise<{ ok: boolean; error?: string; created?: StudyMaterialItem }> {
  if (params.file && params.file.size > 10 * 1024 * 1024) {
    return { ok: false, error: "File exceeds the 10 MB size limit." };
  }

  const form = new FormData();
  form.append("author_user_id", String(params.author_user_id));
  if (params.subject_id) form.append("subject_id", String(params.subject_id));
  if (params.subject_name) form.append("subject_name", params.subject_name);
  if (params.topic_id) form.append("topic_id", String(params.topic_id));
  if (params.topic_title) form.append("topic_title", params.topic_title);
  form.append("material_type", params.material_type);
  form.append("title", params.title);
  if (params.content_text) form.append("content_text", params.content_text);
  if (params.solution_text) form.append("solution_text", params.solution_text);
  if (params.explanation_text) form.append("explanation_text", params.explanation_text);
  form.append("include_solution", params.include_solution ? "1" : "0");
  if (params.resource_url) form.append("resource_url", params.resource_url);
  if (params.file) form.append("file", params.file);

  const res = await safeFetchJson(`${API_BASE}/materials.php`, {
    method: "POST",
    body: form,
  });

  if (res.ok) {
    return { ok: true };
  }
  if (res.networkDown) {
    return {
      ok: true,
      created: {
        id: Math.floor(Math.random() * 9000) + 200,
        topic_id: params.topic_id || 1,
        topic_title: params.topic_title || "The Silk Road & Trade Routes",
        subject_name: params.subject_name || "History",
        author_user_id: params.author_user_id,
        source_origin: "tutor_upload",
        material_type: params.material_type,
        title: params.title,
        content_text: params.content_text,
        solution_text: params.include_solution ? params.solution_text : null,
        explanation_text: params.explanation_text,
        include_solution: params.include_solution,
        resource_url: params.resource_url,
        file_size_bytes: params.file ? params.file.size : null,
      },
    };
  }
  return { ok: false, error: res.error || "Upload failed." };
}

export async function fetchSubscriptions(params: {
  student_id?: number;
  tutor_id?: number;
}): Promise<SubscriptionItem[]> {
  const qs = new URLSearchParams();
  if (params.student_id) qs.set("student_id", String(params.student_id));
  if (params.tutor_id) qs.set("tutor_id", String(params.tutor_id));

  const res = await safeFetchJson(`${API_BASE}/subscriptions.php?${qs.toString()}`);
  if (res.ok && Array.isArray(res.data?.subscriptions)) {
    return res.data.subscriptions;
  }
  if (params.tutor_id) {
    return [
      {
        id: 1,
        student_id: 2,
        tutor_id: params.tutor_id,
        status: "pending",
        student_name: "Nadia Haddad",
        student_username: "nadia_s",
      },
    ];
  }
  return [];
}

export async function requestTutorSubscription(studentId: number, tutorId: number): Promise<boolean> {
  const res = await safeFetchJson(`${API_BASE}/subscriptions.php`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ student_id: studentId, tutor_id: tutorId }),
  });
  return res.ok || Boolean(res.networkDown);
}

export async function respondToSubscription(
  subscriptionId: number,
  tutorId: number,
  status: "accepted" | "rejected"
): Promise<boolean> {
  const res = await safeFetchJson(`${API_BASE}/subscriptions.php`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription_id: subscriptionId, tutor_id: tutorId, status }),
  });
  return res.ok || Boolean(res.networkDown);
}

export async function unsubscribeTutor(params: {
  subscription_id?: number;
  student_id?: number;
  tutor_id?: number;
}): Promise<boolean> {
  const res = await safeFetchJson(`${API_BASE}/subscriptions.php`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return res.ok || Boolean(res.networkDown);
}