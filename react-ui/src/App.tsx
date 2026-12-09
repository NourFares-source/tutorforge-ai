import React, { useEffect, useState } from "react";
import {
  BookmarkPlus,
  BookOpen,
  BrainCircuit,
  CheckCircle2,
  FileText,
  GraduationCap,
  Link2,
  LogOut,
  Mail,
  Send,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import {
  ChatSessionItem,
  DEMO_TUTORS,
  StudyMaterialItem,
  SubjectItem,
  SubscriptionItem,
  TopicItem,
  UserProfile,
  UserRole,
  deleteMaterial,
  fetchMaterials,
  fetchSubscriptions,
  listTutors,
  loginUser,
  registerUser,
  requestTutorSubscription,
  respondToSubscription,
  saveMaterialToVault,
  sendStudyChat,
  unsubscribeTutor,
  uploadMaterial,
} from "./api";

const USER_STORAGE_KEY = "tutorforge_user";

function readStoredUser(): UserProfile | null {
  try {
    const raw = window.sessionStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

function writeStoredUser(currentUser: UserProfile | null): void {
  try {
    if (currentUser) {
      window.sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(currentUser));
    } else {
      window.sessionStorage.removeItem(USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted or private contexts
  }
}

function buildWelcomeMessage(currentUser: UserProfile | null): ChatSessionItem {
  return {
    mode: "study_summary",
    user_message: "hello , can you help me with studying a course",
    ai_response: currentUser
      ? `Welcome, ${currentUser.display_name}! Tell me what course and topic you want to study—or share text, an image/diagram, or a link. I can extract the course and topic from your context, summarize materials, help with homework, or generate exam MCQs with trick questions.`
      : "Of course! Tell me what course and topic you want to study—or just describe what you are studying and share any essay, clear image/diagram, or YouTube/web link. I can extract the course and topic from your context, summarize your material, or research the topic and explain it clearly.",
  };
}

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(() => readStoredUser());
  const [authMode, setAuthMode] = useState<"login" | "register">("register");
  const [roleInput, setRoleInput] = useState<UserRole>("student");
  const [usernameInput, setUsernameInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [tutorEmailInput, setTutorEmailInput] = useState("");
  const [bioInput, setBioInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);

  const [activeTab, setActiveTab] = useState<"chat" | "vault" | "tutors" | "upload">(() =>
    readStoredUser()?.role === "tutor" ? "upload" : "chat"
  );

  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [materials, setMaterials] = useState<StudyMaterialItem[]>([]);
  const [subscribedMaterials, setSubscribedMaterials] = useState<StudyMaterialItem[]>([]);
  const [dismissedSubscribedIds, setDismissedSubscribedIds] = useState<number[]>([]);
  const [tutors, setTutors] = useState<UserProfile[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [selectedTopicFilter, setSelectedTopicFilter] = useState<number | "">("");

  // Student AI chat state (0 = auto-extract course & topic from context)
  const [chatMode, setChatMode] = useState<"study_summary" | "homework_help" | "exam_mcq">("study_summary");
  const [chatSubjectId, setChatSubjectId] = useState<number>(0);
  const [chatTopicTitle, setChatTopicTitle] = useState("");
  const [chatMessage, setChatMessage] = useState("");
  const [chatMaterialText, setChatMaterialText] = useState("");
  const [chatResourceUrl, setChatResourceUrl] = useState("");
  const [chatImageFile, setChatImageFile] = useState<File | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [messages, setMessages] = useState<ChatSessionItem[]>(() => [
    buildWelcomeMessage(readStoredUser()),
  ]);

  // Tutor upload state
  const [upSubjectId, setUpSubjectId] = useState<number>(0);
  const [upSubjectName, setUpSubjectName] = useState("");
  const [upTopicTitle, setUpTopicTitle] = useState("");
  const [upType, setUpType] = useState<StudyMaterialItem["material_type"]>("summary");
  const [upTitle, setUpTitle] = useState("");
  const [upContent, setUpContent] = useState("");
  const [upSolution, setUpSolution] = useState("");
  const [upExplanation, setUpExplanation] = useState("");
  const [upIncludeSolution, setUpIncludeSolution] = useState(true);
  const [upUrl, setUpUrl] = useState("");
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upStatus, setUpStatus] = useState<string | null>(null);

  useEffect(() => {
    writeStoredUser(user);
  }, [user]);

  async function refreshWorkspace(currentUser: UserProfile | null, topicFilter?: number | "") {
    const [matRes, tutorRes] = await Promise.all([
      fetchMaterials(
        currentUser?.id,
        currentUser?.role,
        typeof topicFilter === "number" ? topicFilter : undefined
      ),
      listTutors(),
    ]);
    setSubjects(matRes.subjects);
    setTopics(matRes.topics);
    setMaterials(matRes.materials);
    setSubscribedMaterials(matRes.subscribedMaterials);
    setTutors(tutorRes.tutors);
    setDemoMode(matRes.demoMode || tutorRes.demoMode);

    if (currentUser?.role === "student") {
      const subs = await fetchSubscriptions({ student_id: currentUser.id });
      setSubscriptions(subs);
    } else if (currentUser?.role === "tutor") {
      const subs = await fetchSubscriptions({ tutor_id: currentUser.id });
      setSubscriptions(subs);
    } else {
      setSubscriptions([]);
    }
  }

  useEffect(() => {
    setMessages([buildWelcomeMessage(user)]);
    refreshWorkspace(user, selectedTopicFilter);
  }, [user?.id, user?.role, selectedTopicFilter]);

  function applyAuthenticatedUser(nextUser: UserProfile) {
    writeStoredUser(nextUser);
    setDismissedSubscribedIds([]);
    setMessages([buildWelcomeMessage(nextUser)]);
    setUser(nextUser);
    setActiveTab(nextUser.role === "tutor" ? "upload" : "chat");
  }

  function handleSignOut() {
    writeStoredUser(null);
    setDismissedSubscribedIds([]);
    setUser(null);
    setMessages([buildWelcomeMessage(null)]);
    setActiveTab("chat");
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);

    if (authMode === "register") {
      const res = await registerUser({
        username: usernameInput.trim(),
        password: passwordInput,
        display_name: displayNameInput.trim(),
        role: roleInput,
        tutor_email: roleInput === "tutor" ? tutorEmailInput.trim() : undefined,
        bio: roleInput === "tutor" ? bioInput.trim() : undefined,
      });
      if (res.error) {
        setAuthError(res.error);
        return;
      }
      if (res.user) {
        applyAuthenticatedUser(res.user);
      }
    } else {
      const res = await loginUser(usernameInput.trim(), passwordInput);
      if (res.error) {
        setAuthError(res.error);
        return;
      }
      if (res.user) {
        applyAuthenticatedUser(res.user);
      }
    }
  }

  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !chatMessage.trim()) return;
    setChatLoading(true);
    const chosenSubj = chatSubjectId > 0 ? subjects.find((s) => s.id === chatSubjectId) : undefined;
    const matchedTopic = chatTopicTitle.trim()
      ? topics.find((t) => t.title.toLowerCase() === chatTopicTitle.trim().toLowerCase())
      : undefined;

    const res = await sendStudyChat({
      student_id: user.id,
      subject_id: chatSubjectId > 0 ? chatSubjectId : undefined,
      subject_name: chosenSubj?.name,
      topic_id: matchedTopic?.id ?? null,
      topic_title: chatTopicTitle.trim() || undefined,
      mode: chatMode,
      message: chatMessage.trim(),
      material_text: chatMaterialText.trim() || undefined,
      resource_url: chatResourceUrl.trim() || undefined,
      imageFile: chatImageFile,
    });

    setMessages((prev) => [
      ...prev,
      {
        mode: chatMode,
        user_message: chatMessage.trim(),
        ai_response: res.reply,
        subject_name: res.subject_name || chosenSubj?.name || "Extracted Course",
        topic_title: res.topic_title || chatTopicTitle.trim() || "Extracted Topic",
      },
    ]);
    setChatMessage("");
    setChatMaterialText("");
    setChatResourceUrl("");
    setChatImageFile(null);
    setChatLoading(false);
    await refreshWorkspace(user, selectedTopicFilter);
  }

  async function handleDeleteMaterial(materialId: number) {
    const res = await deleteMaterial(materialId, user?.id);
    if (res.ok) {
      setMaterials((prev) => prev.filter((m) => m.id !== materialId));
      await refreshWorkspace(user, selectedTopicFilter);
    }
  }

  async function handleSaveToVault(item: StudyMaterialItem) {
    if (!user) return;
    const res = await saveMaterialToVault(item.id, user.id);
    if (res.ok) {
      setSubscribedMaterials((prev) => prev.filter((m) => m.id !== item.id));
      await refreshWorkspace(user, selectedTopicFilter);
    }
  }

  function handleDismissSubscribedMaterial(materialId: number) {
    setDismissedSubscribedIds((prev) => (prev.includes(materialId) ? prev : [...prev, materialId]));
    setSubscribedMaterials((prev) => prev.filter((m) => m.id !== materialId));
  }

  async function handleMaterialUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setUpStatus(null);
    const chosenSubj = upSubjectId > 0 ? subjects.find((s) => s.id === upSubjectId) : undefined;
    const finalSubjectName = upSubjectName.trim() || chosenSubj?.name || "";

    const res = await uploadMaterial({
      author_user_id: user.id,
      subject_id: finalSubjectName ? undefined : upSubjectId > 0 ? upSubjectId : undefined,
      subject_name: finalSubjectName || undefined,
      topic_title: upTopicTitle.trim(),
      material_type: upType,
      title: upTitle.trim(),
      content_text: upContent.trim() || undefined,
      solution_text: upSolution.trim() || undefined,
      explanation_text: upExplanation.trim() || undefined,
      include_solution: upIncludeSolution,
      resource_url: upUrl.trim() || undefined,
      file: upFile,
    });

    if (!res.ok) {
      setUpStatus(res.error || "Upload failed.");
      return;
    }

    if (res.created) {
      setMaterials((prev) => [res.created!, ...prev]);
    }
    setUpTitle("");
    setUpSubjectName("");
    setUpTopicTitle("");
    setUpContent("");
    setUpSolution("");
    setUpExplanation("");
    setUpUrl("");
    setUpFile(null);
    setUpStatus("Material saved to database.");
    await refreshWorkspace(user, selectedTopicFilter);
  }

  async function handleSubscribe(tutorId: number) {
    if (!user) return;
    await requestTutorSubscription(user.id, tutorId);
    await refreshWorkspace(user, selectedTopicFilter);
  }

  async function handleUnsubscribe(sub: SubscriptionItem) {
    if (!user) return;
    await unsubscribeTutor({
      subscription_id: sub.id,
      student_id: user.id,
      tutor_id: sub.tutor_id,
    });
    await refreshWorkspace(user, selectedTopicFilter);
  }

  async function handleSubDecision(subId: number, status: "accepted" | "rejected") {
    if (!user) return;
    await respondToSubscription(subId, user.id, status);
    await refreshWorkspace(user, selectedTopicFilter);
  }

  const visibleSubscribedMaterials = subscribedMaterials.filter(
    (item) => !dismissedSubscribedIds.includes(item.id)
  );

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-xl">
          <div className="flex items-center gap-3 mb-2">
            <GraduationCap className="w-7 h-7 text-sky-400" />
            <h1 className="text-2xl font-bold text-white">TutorForge AI</h1>
          </div>
          <p className="text-sm text-slate-400 mb-5">
            AI study summaries, homework solutions, exam MCQs with trick questions, topic vaults &amp; tutor subscriptions.
          </p>

          <div className="grid grid-cols-2 gap-2 bg-slate-950 p-1 rounded-xl mb-5 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setAuthMode("register");
                setAuthError(null);
              }}
              className={`py-2 rounded-lg text-sm font-semibold transition ${
                authMode === "register" ? "bg-sky-500 text-slate-950" : "text-slate-300 hover:text-white"
              }`}
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode("login");
                setAuthError(null);
              }}
              className={`py-2 rounded-lg text-sm font-semibold transition ${
                authMode === "login" ? "bg-sky-500 text-slate-950" : "text-slate-300 hover:text-white"
              }`}
            >
              Log In
            </button>
          </div>

          {authError && (
            <div className="mb-4 rounded-xl bg-rose-950/60 border border-rose-700 px-3 py-2 text-sm text-rose-200">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {authMode === "register" && (
              <>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    Select Your Role
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRoleInput("student")}
                      className={`py-2 px-3 rounded-xl border text-sm font-semibold ${
                        roleInput === "student"
                          ? "bg-sky-500/20 border-sky-400 text-sky-300"
                          : "bg-slate-950 border-slate-800 text-slate-400"
                      }`}
                    >
                      Student
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoleInput("tutor")}
                      className={`py-2 px-3 rounded-xl border text-sm font-semibold ${
                        roleInput === "tutor"
                          ? "bg-amber-500/20 border-amber-400 text-amber-300"
                          : "bg-slate-950 border-slate-800 text-slate-400"
                      }`}
                    >
                      Tutor
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    placeholder="e.g., Nadia Haddad"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>

                {roleInput === "tutor" && (
                  <>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        Tutor Contact Email <span className="text-amber-400">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        value={tutorEmailInput}
                        onChange={(e) => setTutorEmailInput(e.target.value)}
                        placeholder="tutor@university.edu"
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Short Bio / Subjects</label>
                      <input
                        type="text"
                        value={bioInput}
                        onChange={(e) => setBioInput(e.target.value)}
                        placeholder="e.g., History & Calculus tutor"
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </>
                )}
              </>
            )}

            <div>
              <label className="block text-xs text-slate-400 mb-1">Username</label>
              <input
                type="text"
                required
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Choose or enter username"
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition"
            >
              {authMode === "register" ? "Create Account" : "Sign In"}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-400">
            <button
              type="button"
              onClick={() =>
                applyAuthenticatedUser({
                  id: 2,
                  username: "nadia_s",
                  display_name: "Nadia Haddad",
                  role: "student",
                })
              }
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              Quick Student Demo
            </button>
            <button
              type="button"
              onClick={() => applyAuthenticatedUser(DEMO_TUTORS[0])}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300"
            >
              Quick Tutor Demo
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/90 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <GraduationCap className="w-6 h-6 text-sky-400" />
            <span className="font-bold text-lg">TutorForge AI</span>
            <span
              className={`text-xs uppercase font-bold px-2.5 py-0.5 rounded-full ${
                user.role === "tutor"
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  : "bg-sky-500/20 text-sky-300 border border-sky-500/40"
              }`}
            >
              {user.role}
            </span>
            {demoMode && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
                Demo Mode
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-sm text-slate-300">{user.display_name}</span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>

        <nav className="max-w-6xl mx-auto px-4 pb-3 flex flex-wrap gap-2">
          {user.role === "student" && (
            <button
              type="button"
              onClick={() => setActiveTab("chat")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold ${
                activeTab === "chat" ? "bg-sky-500 text-slate-950" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              <BrainCircuit className="w-4 h-4" /> AI Tutor Chat
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab("vault")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold ${
              activeTab === "vault" ? "bg-sky-500 text-slate-950" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            <BookOpen className="w-4 h-4" /> Topic Study Vault
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("tutors")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold ${
              activeTab === "tutors" ? "bg-sky-500 text-slate-950" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            <Users className="w-4 h-4" /> {user.role === "student" ? "Tutors & Subscriptions" : "Student Subscriptions"}
          </button>
          {user.role === "tutor" && (
            <button
              type="button"
              onClick={() => setActiveTab("upload")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold ${
                activeTab === "upload" ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              <Upload className="w-4 h-4" /> Upload Topic Materials
            </button>
          )}
        </nav>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6">
        {activeTab === "chat" && user.role === "student" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-2xl bg-slate-900 border border-slate-800 p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {messages.map((m, idx) => (
                  <div key={idx} className="space-y-2">
                    <div className="rounded-xl bg-sky-500/15 border border-sky-500/30 p-3 text-sm text-sky-100">
                      <span className="text-[11px] uppercase font-bold text-sky-400 block mb-1">
                        You • {m.mode.replace("_", " ")}
                        {m.subject_name ? ` • ${m.subject_name}` : ""}
                        {m.topic_title ? ` • ${m.topic_title}` : ""}
                      </span>
                      {m.user_message}
                    </div>
                    <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 text-sm text-slate-200 whitespace-pre-line">
                      <span className="text-[11px] uppercase font-bold text-emerald-400 block mb-1">
                        AI Tutor
                      </span>
                      {m.ai_response}
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendChat} className="space-y-3 pt-3 border-t border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={chatMode}
                    onChange={(e) => setChatMode(e.target.value as any)}
                    className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                  >
                    <option value="study_summary">1.1 Study &amp; Summary</option>
                    <option value="homework_help">1.2 Homework Help</option>
                    <option value="exam_mcq">1.3 Exam MCQ Prep (w/ Trick Qs)</option>
                  </select>

                  <select
                    value={chatSubjectId}
                    onChange={(e) => setChatSubjectId(Number(e.target.value))}
                    className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                  >
                    <option value={0}>Auto (AI Extract Course)</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={chatTopicTitle}
                    onChange={(e) => setChatTopicTitle(e.target.value)}
                    placeholder="Auto topic (or type topic)"
                    className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                  />
                </div>

                <textarea
                  rows={2}
                  required
                  value={chatMessage}
                  onChange={(e) => setChatMessage(e.target.value)}
                  placeholder="Ask to study a course/topic, get homework help, or generate an exam MCQ..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <textarea
                    rows={2}
                    value={chatMaterialText}
                    onChange={(e) => setChatMaterialText(e.target.value)}
                    placeholder="Optional essay text / book passage / homework details..."
                    className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                  />
                  <div className="space-y-2">
                    <input
                      type="url"
                      value={chatResourceUrl}
                      onChange={(e) => setChatResourceUrl(e.target.value)}
                      placeholder="Optional YouTube or web article URL"
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => setChatImageFile(e.target.files?.[0] || null)}
                      className="w-full text-xs text-slate-400"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={chatLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm disabled:opacity-50"
                >
                  <Send className="w-4 h-4" /> {chatLoading ? "Thinking..." : "Send to AI Tutor"}
                </button>
              </form>
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3 h-fit">
              <h2 className="font-bold text-base text-sky-300">How Student AI Study Works</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                • <strong>Auto Course &amp; Topic:</strong> AI extracts the course and topic from your message or study text automatically.
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                • <strong>Study &amp; Summary:</strong> Extracts key points from your text, clear image/diagram, or link—or researches and summarizes the topic when no material is attached.
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                • <strong>Homework Help:</strong> Gives clear step-by-step solutions and explanations.
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                • <strong>Exam MCQ Prep:</strong> Synthesizes past summaries, homeworks, saved materials, and web resources into MCQs including <strong>trick questions</strong>.
              </p>
            </div>
          </div>
        )}

        {activeTab === "vault" && (
          <div className="space-y-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold">
                  {user.role === "student" ? "My Topic Study Vault" : "Topic Study Vault"}
                </h2>
                <select
                  value={selectedTopicFilter}
                  onChange={(e) => setSelectedTopicFilter(e.target.value === "" ? "" : Number(e.target.value))}
                  className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm text-white"
                >
                  <option value="">All Topics</option>
                  {topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.subject_name ? `${t.subject_name} — ` : ""}
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>

              {materials.length === 0 ? (
                <p className="text-xs text-slate-400">No saved vault items yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {materials.map((item) => (
                    <div key={item.id} className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="uppercase font-bold px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300">
                          {item.material_type}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400">
                            {item.subject_name ? `${item.subject_name} • ` : ""}
                            {item.topic_title}
                          </span>
                          {(user.role === "tutor" || item.author_user_id === user.id) && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMaterial(item.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-950/70 hover:bg-rose-900 border border-rose-700/60 text-rose-200 font-semibold"
                              title="Delete item"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </button>
                          )}
                        </div>
                      </div>
                      <h3 className="font-bold text-white">{item.title}</h3>
                      {item.content_text && (
                        <div className="rounded-xl bg-slate-950/80 border border-slate-800/80 p-3 text-xs text-slate-200 whitespace-pre-line">
                          {item.content_text}
                        </div>
                      )}
                      {item.solution_text && (
                        <div className="rounded-xl bg-emerald-950/40 border border-emerald-800/50 p-2.5 text-xs text-emerald-200 whitespace-pre-line">
                          <strong>Solution:</strong> {item.solution_text}
                        </div>
                      )}
                      {item.explanation_text && (
                        <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 text-xs text-slate-300 whitespace-pre-line">
                          <strong>Explanation:</strong> {item.explanation_text}
                        </div>
                      )}
                      {item.resource_url && (
                        <a
                          href={item.resource_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-sky-400 hover:underline"
                        >
                          <Link2 className="w-3.5 h-3.5" /> {item.resource_url}
                        </a>
                      )}
                      {item.file_path && (
                        <div className="text-xs text-slate-400 flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-amber-400" />
                          <span>{item.file_path}</span>
                          {item.file_size_bytes ? (
                            <span>({(item.file_size_bytes / (1024 * 1024)).toFixed(2)} MB)</span>
                          ) : null}
                        </div>
                      )}
                      <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                        <span>By {item.author_name || "Member"}</span>
                        {item.author_email && (
                          <a href={`mailto:${item.author_email}`} className="inline-flex items-center gap-1 text-amber-300">
                            <Mail className="w-3 h-3" /> {item.author_email}
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {user.role === "student" && (
              <div className="space-y-3 pt-4 border-t border-slate-800">
                <h3 className="text-lg font-bold text-sky-300">From Subscribed Tutors</h3>
                {visibleSubscribedMaterials.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No unsaved materials from accepted tutor subscriptions right now.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {visibleSubscribedMaterials.map((item) => (
                      <div
                        key={`sub-${item.id}`}
                        className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="uppercase font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300">
                            {item.material_type}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-slate-400">
                              {item.subject_name ? `${item.subject_name} • ` : ""}
                              {item.topic_title}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleSaveToVault(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
                            >
                              <BookmarkPlus className="w-3 h-3" />
                              Save to My Vault
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDismissSubscribedMaterial(item.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-950/70 hover:bg-rose-900 border border-rose-700/60 text-rose-200 font-semibold"
                              title="Remove from subscribed feed"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </button>
                          </div>
                        </div>
                        <h4 className="font-bold text-white">{item.title}</h4>
                        {item.content_text && (
                          <div className="rounded-xl bg-slate-950/80 border border-slate-800/80 p-3 text-xs text-slate-200 whitespace-pre-line">
                            {item.content_text}
                          </div>
                        )}
                        {item.solution_text && (
                          <div className="rounded-xl bg-emerald-950/40 border border-emerald-800/50 p-2.5 text-xs text-emerald-200 whitespace-pre-line">
                            <strong>Solution:</strong> {item.solution_text}
                          </div>
                        )}
                        {item.explanation_text && (
                          <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 text-xs text-slate-300 whitespace-pre-line">
                            <strong>Explanation:</strong> {item.explanation_text}
                          </div>
                        )}
                        {item.resource_url && (
                          <a
                            href={item.resource_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-sky-400 hover:underline"
                          >
                            <Link2 className="w-3.5 h-3.5" /> {item.resource_url}
                          </a>
                        )}
                        {item.file_path && (
                          <div className="text-xs text-slate-400 flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-amber-400" />
                            <span>{item.file_path}</span>
                          </div>
                        )}
                        <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                          <span>By {item.author_name || "Tutor"}</span>
                          {item.author_email && (
                            <a
                              href={`mailto:${item.author_email}`}
                              className="inline-flex items-center gap-1 text-amber-300"
                            >
                              <Mail className="w-3 h-3" /> {item.author_email}
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "tutors" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {user.role === "student" ? (
              <>
                <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
                  <h2 className="font-bold text-lg flex items-center gap-2">
                    <UserPlus className="w-5 h-5 text-sky-400" /> Available Tutors
                  </h2>
                  {tutors.map((t) => {
                    const existing = subscriptions.find((s) => s.tutor_id === t.id);
                    return (
                      <div key={t.id} className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold text-white">{t.display_name}</div>
                          <div className="text-xs text-amber-300">{t.tutor_email}</div>
                          {t.bio && <div className="text-xs text-slate-400 mt-1">{t.bio}</div>}
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(existing)}
                          onClick={() => handleSubscribe(t.id)}
                          className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-400 text-slate-950 text-xs font-bold"
                        >
                          {existing ? existing.status.toUpperCase() : "Subscribe"}
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
                  <h2 className="font-bold text-lg">My Subscribed Tutors</h2>
                  {subscriptions.length === 0 ? (
                    <p className="text-xs text-slate-400">No tutor subscriptions yet.</p>
                  ) : (
                    subscriptions.map((s) => (
                      <div key={s.id} className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold text-white">{s.tutor_name}</div>
                          {s.tutor_email && (
                            <a href={`mailto:${s.tutor_email}`} className="text-xs text-sky-400 hover:underline">
                              {s.tutor_email}
                            </a>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs uppercase font-bold px-2.5 py-1 rounded-full bg-slate-800 text-emerald-300">
                            {s.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUnsubscribe(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900 border border-rose-700/60 text-rose-200 text-xs font-semibold"
                          >
                            <UserMinus className="w-3.5 h-3.5" /> Unsubscribe
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <div className="lg:col-span-2 rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
                <h2 className="font-bold text-lg">Subscription Requests &amp; Subscribed Students</h2>
                {subscriptions.length === 0 ? (
                  <p className="text-xs text-slate-400">No subscription requests yet.</p>
                ) : (
                  subscriptions.map((sub) => (
                    <div key={sub.id} className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-white">
                          {sub.student_name || `Student #${sub.student_id}`}{" "}
                          <span className="text-xs text-slate-400">(@{sub.student_username || "student"})</span>
                        </div>
                        <div className="text-xs uppercase font-bold text-amber-300 mt-0.5">
                          Status: {sub.status}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSubDecision(sub.id, "accepted")}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSubDecision(sub.id, "rejected")}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Decline
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "upload" && user.role === "tutor" && (
          <form onSubmit={handleMaterialUpload} className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4 max-w-3xl">
            <h2 className="text-xl font-bold text-amber-300">Upload Topic Study Material</h2>
            {upStatus && (
              <div className="rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-xs text-sky-200">
                {upStatus}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Course / Subject</label>
                <input
                  type="text"
                  list="subject-options"
                  value={upSubjectName}
                  onChange={(e) => setUpSubjectName(e.target.value)}
                  placeholder="Type or choose course"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
                />
                <datalist id="subject-options">
                  {subjects.map((s) => (
                    <option key={s.id} value={s.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Topic</label>
                <input
                  type="text"
                  required
                  value={upTopicTitle}
                  onChange={(e) => setUpTopicTitle(e.target.value)}
                  placeholder="e.g., Derivatives & Tangents"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Material Type</label>
                <select
                  value={upType}
                  onChange={(e) => setUpType(e.target.value as any)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
                >
                  <option value="essay">Essay (Text or Clear Image)</option>
                  <option value="summary">Summary</option>
                  <option value="quiz">Quiz</option>
                  <option value="homework">Homework</option>
                  <option value="diagram">Clear Diagram Image</option>
                  <option value="link">Web / Video Link</option>
                  <option value="pdf">PDF (Max 10 MB)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Title</label>
              <input
                type="text"
                required
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                placeholder="e.g., Chapter 4 Practice Quiz"
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Content / Questions / Summary Notes</label>
              <textarea
                rows={3}
                value={upContent}
                onChange={(e) => setUpContent(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                id="incSol"
                type="checkbox"
                checked={upIncludeSolution}
                onChange={(e) => setUpIncludeSolution(e.target.checked)}
              />
              <label htmlFor="incSol" className="text-xs text-slate-300">
                Include solution with this quiz / homework
              </label>
            </div>

            {upIncludeSolution && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Solution</label>
                  <textarea
                    rows={2}
                    value={upSolution}
                    onChange={(e) => setUpSolution(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Explanation</label>
                  <textarea
                    rows={2}
                    value={upExplanation}
                    onChange={(e) => setUpExplanation(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Web or Video Link (Optional)</label>
                <input
                  type="url"
                  value={upUrl}
                  onChange={(e) => setUpUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Upload File (PDF up to 10 MB or Image)</label>
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={(e) => setUpFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-400"
                />
              </div>
            </div>

            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm"
            >
              Publish to Topic Vault
            </button>
          </form>
        )}
      </main>
    </div>
  );
}