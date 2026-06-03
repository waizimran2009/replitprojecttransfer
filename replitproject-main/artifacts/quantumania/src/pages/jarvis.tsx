import { useState, useRef, useEffect, useCallback, type ReactNode } from "react"
import { useLocation } from "wouter"
import {
  Mic, MicOff, ArrowLeft, Zap, Plus, Check, Trash2,
  Cloud, BookOpen, ListTodo, ChevronRight, AlertCircle,
  Wind, Droplets, RefreshCw,
} from "lucide-react"

// ─── Types ───────────────────────────────────────────────────────────────────

type JarvisAction = {
  action:
    | "speak" | "open_url" | "create_file" | "search"
    | "create_task" | "complete_task" | "delete_task"
    | "create_note" | "get_weather" | "set_reminder"
  url?: string
  filename?: string
  content?: string
  query?: string
  task_title?: string
  task_description?: string
  task_priority?: "low" | "medium" | "high"
  task_id?: number
  task_title_match?: string
  note_title?: string
  city?: string
  reminder_label?: string
  reminder_seconds?: number
  message: string
}

type LogEntry = {
  id: number
  type: "user" | "jarvis" | "action" | "system"
  text: string
  ts: string
}

type Task = {
  id: number
  title: string
  description?: string
  completed: boolean
  priority: "low" | "medium" | "high"
  createdAt: string
}

type Note = {
  id: number
  title: string
  content: string
  createdAt: string
}

type WeatherData = {
  city: string
  temperature: number
  condition: string
  windspeed: number
  humidity: number | null
}

// ─── Storage helpers ──────────────────────────────────────────────────────────

const TASKS_KEY = "jarvis_tasks_v1"
const NOTES_KEY = "jarvis_notes_v1"

function loadTasks(): Task[] {
  try { return JSON.parse(localStorage.getItem(TASKS_KEY) ?? "[]") } catch { return [] }
}
function saveTasks(t: Task[]) { localStorage.setItem(TASKS_KEY, JSON.stringify(t)) }
function loadNotes(): Note[] {
  try { return JSON.parse(localStorage.getItem(NOTES_KEY) ?? "[]") } catch { return [] }
}
function saveNotes(n: Note[]) { localStorage.setItem(NOTES_KEY, JSON.stringify(n)) }
function nextId(items: { id: number }[]): number {
  return items.length === 0 ? 1 : Math.max(...items.map(i => i.id)) + 1
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function downloadFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click()
  document.body.removeChild(a); URL.revokeObjectURL(url)
}

function priorityColor(p: string): string {
  if (p === "high") return "#ef4444"
  if (p === "low") return "#22c55e"
  return "#f59e0b"
}

function formatTime(d: Date): string {
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}
function formatDate(d: Date): string {
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" })
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function JarvisPage() {
  const [, navigate] = useLocation()

  // Core
  const [listening, setListening] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [status, setStatus] = useState("Online and ready")
  const [log, setLog] = useState<LogEntry[]>([])
  const [inputText, setInputText] = useState("")

  // Data (localStorage-backed)
  const [tasks, setTasksState] = useState<Task[]>(() => loadTasks())
  const [notes, setNotesState] = useState<Note[]>(() => loadNotes())

  // Weather
  const [weather, setWeather] = useState<WeatherData | null>(null)
  const [weatherLoading, setWeatherLoading] = useState(false)

  // Clock
  const [now, setNow] = useState(new Date())

  // UI panels
  const [activePanel, setActivePanel] = useState<"tasks" | "notes" | null>(null)
  const [isAddingTask, setIsAddingTask] = useState(false)
  const [newTaskTitle, setNewTaskTitle] = useState("")
  const [isAddingNote, setIsAddingNote] = useState(false)
  const [newNoteTitle, setNewNoteTitle] = useState("")
  const [newNoteContent, setNewNoteContent] = useState("")

  // Animation
  const [pulse, setPulse] = useState(0)
  const [ring1Deg, setRing1Deg] = useState(0)
  const [ring2Deg, setRing2Deg] = useState(0)

  // Refs
  const recRef = useRef<any>(null)
  const logEndRef = useRef<HTMLDivElement>(null)
  const logIdRef = useRef(0)

  // ── Effects ───────────────────────────────────────────────────────────────

  useEffect(() => {
    const a = setInterval(() => setRing1Deg(d => (d + 0.7) % 360), 30)
    const b = setInterval(() => setRing2Deg(d => (d - 0.45 + 360) % 360), 30)
    return () => { clearInterval(a); clearInterval(b) }
  }, [])

  useEffect(() => {
    if (listening) {
      const id = setInterval(() => setPulse(p => (p + 1) % 100), 40)
      return () => clearInterval(id)
    }
    setPulse(0)
  }, [listening])

  useEffect(() => { logEndRef.current?.scrollIntoView({ behavior: "smooth" }) }, [log])

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  // ── Log helper ────────────────────────────────────────────────────────────

  function addLog(type: LogEntry["type"], text: string) {
    const id = ++logIdRef.current
    const ts = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    setLog(prev => [...prev, { id, type, text, ts }])
  }

  // ── Speech synthesis ──────────────────────────────────────────────────────

  const speak = useCallback((text: string) => {
    if (!("speechSynthesis" in window)) return
    window.speechSynthesis.cancel()
    const utt = new SpeechSynthesisUtterance(text)
    utt.rate = 0.92; utt.pitch = 0.80; utt.volume = 1
    const voices = window.speechSynthesis.getVoices()
    const deepVoice = voices.find(v =>
      /david|daniel|alex|male|google uk/i.test(v.name)
    )
    if (deepVoice) utt.voice = deepVoice
    window.speechSynthesis.speak(utt)
  }, [])

  // ── Task helpers ──────────────────────────────────────────────────────────

  function setTasks(fn: (prev: Task[]) => Task[]) {
    setTasksState(prev => { const next = fn(prev); saveTasks(next); return next })
  }

  function addTask(title: string, description?: string, priority: "low" | "medium" | "high" = "medium"): Task {
    const t: Task = { id: nextId(tasks), title: title.trim(), description, completed: false, priority, createdAt: new Date().toISOString() }
    setTasks(prev => [...prev, t])
    return t
  }

  function toggleTask(id: number) {
    setTasks(prev => prev.map(t => t.id === id ? { ...t, completed: !t.completed } : t))
  }

  function removeTask(id: number) {
    setTasks(prev => prev.filter(t => t.id !== id))
  }

  // ── Note helpers ──────────────────────────────────────────────────────────

  function setNotes(fn: (prev: Note[]) => Note[]) {
    setNotesState(prev => { const next = fn(prev); saveNotes(next); return next })
  }

  function addNote(title: string, content: string): Note {
    const n: Note = { id: nextId(notes), title: title.trim(), content: content.trim(), createdAt: new Date().toISOString() }
    setNotes(prev => [...prev, n])
    return n
  }

  function removeNote(id: number) {
    setNotes(prev => prev.filter(n => n.id !== id))
  }

  // ── Weather ───────────────────────────────────────────────────────────────

  async function fetchWeather(city: string) {
    setWeatherLoading(true)
    try {
      const res = await fetch(`/api/jarvis/weather?city=${encodeURIComponent(city)}`)
      if (!res.ok) throw new Error("fetch failed")
      const data: WeatherData = await res.json()
      setWeather(data)
    } catch {
      // Weather is optional — fail silently
    } finally {
      setWeatherLoading(false)
    }
  }

  // ── Action executor ───────────────────────────────────────────────────────

  const executeAction = useCallback((action: JarvisAction) => {
    switch (action.action) {
      case "open_url":
        if (action.url) window.open(action.url, "_blank", "noopener")
        addLog("action", `Opening: ${(action.url ?? "").replace(/^https?:\/\//, "").split("/")[0]}`)
        break

      case "search":
        if (action.query) window.open(`https://google.com/search?q=${encodeURIComponent(action.query)}`, "_blank", "noopener")
        addLog("action", `Searching: "${action.query}"`)
        break

      case "create_file":
        if (action.filename && action.content !== undefined) downloadFile(action.filename, action.content)
        addLog("action", `File created: ${action.filename}`)
        break

      case "create_task": {
        const t = addTask(action.task_title ?? "New Task", action.task_description, action.task_priority ?? "medium")
        addLog("action", `Task added: "${t.title}" [${t.priority}]`)
        break
      }

      case "complete_task": {
        const match = action.task_id
          ? tasks.find(t => t.id === action.task_id)
          : tasks.find(t => !t.completed && t.title.toLowerCase().includes((action.task_title_match ?? "").toLowerCase()))
        if (match) { toggleTask(match.id); addLog("action", `Completed: "${match.title}"`) }
        break
      }

      case "delete_task": {
        const match = action.task_id
          ? tasks.find(t => t.id === action.task_id)
          : tasks.find(t => t.title.toLowerCase().includes((action.task_title_match ?? "").toLowerCase()))
        if (match) { removeTask(match.id); addLog("action", `Deleted task: "${match.title}"`) }
        break
      }

      case "create_note": {
        const n = addNote(action.note_title ?? "Note", action.content ?? "")
        addLog("action", `Note saved: "${n.title}"`)
        break
      }

      case "get_weather": {
        const city = action.city ?? "London"
        addLog("action", `Fetching weather for ${city}...`)
        fetchWeather(city)
        break
      }

      case "set_reminder": {
        const secs = action.reminder_seconds ?? 60
        const label = action.reminder_label ?? "Reminder"
        addLog("action", `Reminder set: "${label}" in ${secs}s`)
        setTimeout(() => {
          addLog("system", `REMINDER: ${label}`)
          speak(`Reminder: ${label}`)
        }, secs * 1000)
        break
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, speak])

  // ── Command handler ───────────────────────────────────────────────────────

  const handleCommand = useCallback(async (command: string) => {
    if (!command.trim()) return
    addLog("user", command)
    setProcessing(true)
    setStatus("Processing...")

    try {
      const res = await fetch("/api/gemini/jarvis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command,
          context: {
            tasks: tasks.map(t => ({ id: t.id, title: t.title, completed: t.completed, priority: t.priority })),
            notesCount: notes.length,
          },
        }),
      })
      const data: JarvisAction = await res.json()
      setStatus("Online and ready")
      addLog("jarvis", data.message)
      speak(data.message)
      executeAction(data)
    } catch {
      setStatus("Online and ready")
      addLog("jarvis", "System error encountered. Please try again, sir.")
    } finally {
      setProcessing(false)
    }
  }, [tasks, notes, speak, executeAction])

  // ── Voice ─────────────────────────────────────────────────────────────────

  function startListening() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) { setStatus("Voice recognition not supported in this browser"); return }
    if (processing) return
    try {
      const rec = new SR()
      recRef.current = rec
      rec.lang = "en-US"; rec.interimResults = false; rec.maxAlternatives = 1
      rec.onstart = () => { setListening(true); setStatus("Listening...") }
      rec.onresult = (e: any) => { setListening(false); handleCommand(e.results[0][0].transcript) }
      rec.onerror = () => { setListening(false); setStatus("Online and ready") }
      rec.onend = () => setListening(false)
      rec.start()
    } catch { setListening(false) }
  }

  function stopListening() {
    try { recRef.current?.stop() } catch {}
    recRef.current = null
    setListening(false)
    setStatus("Online and ready")
  }

  function toggleMic() { if (listening) stopListening(); else startListening() }

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && inputText.trim()) {
      const cmd = inputText.trim(); setInputText(""); handleCommand(cmd)
    }
  }

  // ── Inline task/note form submitters ──────────────────────────────────────

  function submitTask() {
    if (!newTaskTitle.trim()) return
    const t = addTask(newTaskTitle.trim())
    addLog("system", `Task added: "${t.title}"`)
    setNewTaskTitle(""); setIsAddingTask(false)
  }

  function submitNote() {
    if (!newNoteTitle.trim()) return
    addNote(newNoteTitle.trim(), newNoteContent)
    addLog("system", `Note saved: "${newNoteTitle}"`)
    setNewNoteTitle(""); setNewNoteContent(""); setIsAddingNote(false)
  }

  // ── Derived ───────────────────────────────────────────────────────────────

  const pendingCount = tasks.filter(t => !t.completed).length
  const doneCount = tasks.filter(t => t.completed).length

  const orbGlow = listening
    ? "0 0 50px #06b6d4, 0 0 100px #06b6d455, 0 0 180px #06b6d418"
    : processing
    ? "0 0 40px #a855f7, 0 0 80px #a855f740"
    : "0 0 25px #1e40af66, 0 0 55px #1e40af33"

  const QUICK_CMDS = ["Open YouTube", "Search for latest news", "Add a task", "Take a note", "Weather in London", "Set a 5 minute timer"]

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div
      className="relative flex flex-col min-h-screen overflow-hidden select-none"
      style={{ background: "radial-gradient(ellipse at 50% 0%, #060d1f 0%, #020408 65%)" }}
    >
      {/* Grid */}
      <div className="absolute inset-0 pointer-events-none" style={{
        backgroundImage: "linear-gradient(rgba(6,182,212,0.025) 1px,transparent 1px),linear-gradient(90deg,rgba(6,182,212,0.025) 1px,transparent 1px)",
        backgroundSize: "48px 48px",
      }} />
      {/* Scanlines */}
      <div className="absolute inset-0 pointer-events-none opacity-20" style={{
        backgroundImage: "repeating-linear-gradient(0deg,transparent,transparent 2px,rgba(0,0,0,0.3) 2px,rgba(0,0,0,0.3) 4px)",
      }} />

      {/* ── Header ── */}
      <header
        className="relative z-10 flex items-center justify-between px-4 py-2.5 shrink-0"
        style={{ borderBottom: "1px solid rgba(6,182,212,0.12)", background: "rgba(2,4,8,0.85)", backdropFilter: "blur(8px)" }}
      >
        <button
          onClick={() => { window.speechSynthesis?.cancel(); navigate("/") }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all"
          style={{ color: "#64748b", border: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.03)" }}
        >
          <ArrowLeft size={12} /> Back
        </button>

        <div className="text-center">
          <div className="text-sm font-black tracking-[0.45em]" style={{ color: "#06b6d4", textShadow: "0 0 20px #06b6d4aa" }}>
            J.A.R.V.I.S
          </div>
          <div className="text-[9px] tracking-[0.22em]" style={{ color: "#1e3a5f" }}>
            COMMAND INTERFACE v2.0
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <div className="text-xs font-mono tabular-nums" style={{ color: "#22d3ee" }}>{formatTime(now)}</div>
            <div className="text-[9px]" style={{ color: "#334155" }}>{formatDate(now)}</div>
          </div>
          <div className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold" style={{ background: "linear-gradient(135deg,#d97706,#92400e)", color: "#fef3c7" }}>
            <Zap size={9} /> PREMIUM
          </div>
        </div>
      </header>

      {/* ── Body (three-column on lg) ── */}
      <div className="relative z-10 flex flex-1 min-h-0 overflow-hidden">

        {/* ── LEFT: Tasks ── */}
        <aside
          className="hidden lg:flex flex-col w-64 xl:w-72 shrink-0 overflow-y-auto"
          style={{ borderRight: "1px solid rgba(6,182,212,0.1)", background: "rgba(2,4,8,0.55)" }}
        >
          {/* Tasks header */}
          <div className="flex items-center justify-between px-4 py-3 shrink-0" style={{ borderBottom: "1px solid rgba(6,182,212,0.08)" }}>
            <div className="flex items-center gap-2">
              <ListTodo size={12} style={{ color: "#06b6d4" }} />
              <span className="text-[10px] font-bold tracking-[0.25em]" style={{ color: "#64748b" }}>TASKS</span>
              {pendingCount > 0 && (
                <span className="text-[9px] px-1.5 py-0.5 rounded-full font-bold" style={{ background: "rgba(6,182,212,0.18)", color: "#22d3ee" }}>{pendingCount}</span>
              )}
            </div>
            <button onClick={() => setIsAddingTask(v => !v)} className="p-1 rounded transition-all hover:bg-white/5" style={{ color: "#22d3ee" }}>
              <Plus size={13} />
            </button>
          </div>

          {/* Add task form */}
          {isAddingTask && (
            <div className="px-3 py-2 shrink-0" style={{ borderBottom: "1px solid rgba(6,182,212,0.06)" }}>
              <input
                autoFocus
                type="text"
                value={newTaskTitle}
                onChange={e => setNewTaskTitle(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") submitTask(); if (e.key === "Escape") setIsAddingTask(false) }}
                placeholder="Task title..."
                className="w-full bg-transparent text-xs outline-none px-2 py-1.5 rounded"
                style={{ color: "#e2e8f0", border: "1px solid rgba(6,182,212,0.28)" }}
              />
              <div className="flex gap-1 mt-1.5">
                <button onClick={submitTask} className="flex-1 text-[10px] py-1 rounded font-medium" style={{ background: "rgba(6,182,212,0.18)", color: "#22d3ee" }}>Add</button>
                <button onClick={() => setIsAddingTask(false)} className="px-2 text-[10px] py-1 rounded" style={{ background: "rgba(255,255,255,0.04)", color: "#475569" }}>Cancel</button>
              </div>
            </div>
          )}

          {/* Task list */}
          <div className="flex-1 px-2 py-2 overflow-y-auto space-y-1.5">
            {tasks.length === 0 ? (
              <div className="text-center pt-8">
                <div className="text-[10px]" style={{ color: "#1e3a5f" }}>No tasks yet</div>
                <div className="text-[9px] mt-1" style={{ color: "#0f2744" }}>Say "Add a task to..." or click +</div>
              </div>
            ) : tasks.map(task => (
              <div
                key={task.id}
                className="flex items-start gap-2 px-2.5 py-2 rounded-lg group transition-all"
                style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.035)" }}
              >
                <button
                  onClick={() => toggleTask(task.id)}
                  className="shrink-0 mt-0.5 w-3.5 h-3.5 rounded-sm border flex items-center justify-center transition-all"
                  style={{
                    borderColor: task.completed ? "#22c55e" : priorityColor(task.priority),
                    background: task.completed ? "rgba(34,197,94,0.18)" : "transparent",
                  }}
                >
                  {task.completed && <Check size={9} color="#22c55e" />}
                </button>
                <div className="flex-1 min-w-0">
                  <p
                    className="text-xs leading-snug break-words"
                    style={{ color: task.completed ? "#334155" : "#cbd5e1", textDecoration: task.completed ? "line-through" : "none" }}
                  >
                    {task.title}
                  </p>
                  <span
                    className="text-[9px] px-1 mt-0.5 inline-block rounded"
                    style={{ color: priorityColor(task.priority), background: `${priorityColor(task.priority)}1a` }}
                  >
                    {task.priority}
                  </span>
                </div>
                <button
                  onClick={() => removeTask(task.id)}
                  className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity mt-0.5"
                  style={{ color: "#374151" }}
                >
                  <Trash2 size={10} />
                </button>
              </div>
            ))}
          </div>

          {tasks.length > 0 && (
            <div className="px-4 py-2.5 shrink-0 text-[9px]" style={{ borderTop: "1px solid rgba(6,182,212,0.06)", color: "#334155" }}>
              {doneCount}/{tasks.length} completed &nbsp;·&nbsp; {pendingCount} pending
            </div>
          )}
        </aside>

        {/* ── CENTER: Main JARVIS interface ── */}
        <div className="flex-1 flex flex-col items-center overflow-y-auto min-w-0">

          {/* Central Orb */}
          <div className="relative flex items-center justify-center mt-6 mb-3 shrink-0" style={{ width: 230, height: 230 }}>
            {/* Outer rotating ring */}
            <svg className="absolute inset-0" width={230} height={230} style={{ transform: `rotate(${ring1Deg}deg)`, transformOrigin: "115px 115px" }}>
              <circle cx={115} cy={115} r={108} fill="none" stroke="#06b6d4" strokeWidth="0.7" strokeDasharray="7 15" opacity={0.38} />
              <circle cx={115} cy={115} r={101} fill="none" stroke="#0284c7" strokeWidth="0.4" strokeDasharray="2 22" opacity={0.22} />
            </svg>
            {/* Inner counter-rotating ring */}
            <svg className="absolute inset-0" width={230} height={230} style={{ transform: `rotate(${ring2Deg}deg)`, transformOrigin: "115px 115px" }}>
              <circle cx={115} cy={115} r={92} fill="none" stroke="#7c3aed" strokeWidth="0.7" strokeDasharray="5 22" opacity={0.3} />
              <circle cx={115} cy={115} r={84} fill="none" stroke="#6d28d9" strokeWidth="0.4" strokeDasharray="2 18" opacity={0.18} />
            </svg>

            {/* Static rings */}
            <div className="absolute rounded-full" style={{ width: 168, height: 168, border: "1px solid rgba(6,182,212,0.1)", boxShadow: "inset 0 0 28px rgba(6,182,212,0.04)" }} />
            <div className="absolute rounded-full" style={{ width: 150, height: 150, border: "1px solid rgba(124,58,237,0.07)" }} />

            {/* Core button */}
            <button
              onClick={toggleMic}
              disabled={processing}
              className="relative z-10 flex items-center justify-center rounded-full transition-all duration-300"
              style={{
                width: 124,
                height: 124,
                background: listening
                  ? "radial-gradient(circle at 38% 38%, #0891b2 0%, #0c4a6e 55%, #020d1a 100%)"
                  : processing
                  ? "radial-gradient(circle at 38% 38%, #6d28d9 0%, #3b0764 55%, #0a0014 100%)"
                  : "radial-gradient(circle at 38% 38%, #1e4080 0%, #0f2040 55%, #050c18 100%)",
                boxShadow: orbGlow,
                border: "1px solid rgba(6,182,212,0.22)",
                transform: listening ? `scale(${1 + Math.sin(pulse * 0.125) * 0.055})` : "scale(1)",
              }}
            >
              {/* Inner glow ring */}
              <div className="absolute inset-4 rounded-full" style={{ border: "1px solid rgba(6,182,212,0.18)", background: "radial-gradient(circle,rgba(6,182,212,0.06) 0%,transparent 70%)" }} />

              {listening ? (
                <MicOff size={32} color="#e0f2fe" />
              ) : processing ? (
                <div style={{ width: 32, height: 32, border: "2.5px solid #a855f7", borderTopColor: "transparent", borderRadius: "50%", animation: "jSpin 0.75s linear infinite" }} />
              ) : (
                <Mic size={32} color="#7dd3fc" />
              )}
            </button>

            {/* Pulse rings while listening */}
            {listening && [0, 1, 2].map(i => (
              <div
                key={i}
                className="absolute rounded-full pointer-events-none"
                style={{
                  width: 132, height: 132,
                  border: "1px solid #06b6d4",
                  opacity: Math.max(0, 0.55 - ((pulse + i * 33) % 100) / 100),
                  transform: `scale(${1 + ((pulse + i * 33) % 100) / 55})`,
                  transition: "all 0.04s linear",
                }}
              />
            ))}
          </div>

          {/* Status line */}
          <div className="flex items-center gap-2 mb-4 shrink-0">
            <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{
              background: listening ? "#06b6d4" : processing ? "#a855f7" : "#22c55e",
              boxShadow: `0 0 7px ${listening ? "#06b6d4" : processing ? "#a855f7" : "#22c55e"}`,
              animation: (listening || processing) ? "jPulse 1.1s ease-in-out infinite" : "none",
            }} />
            <span className="text-xs tracking-wider" style={{ color: listening ? "#22d3ee" : processing ? "#c084fc" : "#475569" }}>
              {status}
            </span>
          </div>

          {/* Quick commands (shown when log is empty) */}
          {log.length === 0 && (
            <div className="w-full max-w-md px-4 mb-4 shrink-0">
              <div className="text-[9px] text-center mb-2 tracking-[0.18em]" style={{ color: "#1e3a5f" }}>QUICK COMMANDS</div>
              <div className="flex flex-wrap gap-1.5 justify-center">
                {QUICK_CMDS.map(cmd => (
                  <button
                    key={cmd}
                    onClick={() => handleCommand(cmd)}
                    className="text-[10px] px-2.5 py-1 rounded-full transition-all"
                    style={{ background: "rgba(6,182,212,0.06)", color: "#3f5a75", border: "1px solid rgba(6,182,212,0.1)" }}
                  >
                    {cmd}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Command log */}
          <div className="flex-1 w-full max-w-lg px-4 overflow-y-auto">
            {log.map(entry => (
              <div key={entry.id} className="mb-3 flex items-start gap-2">
                {entry.type === "user" && (
                  <>
                    <span className="text-[9px] mt-0.5 font-bold shrink-0 tracking-[0.2em] pt-0.5" style={{ color: "#3f5a75" }}>YOU</span>
                    <p className="text-sm flex-1 leading-relaxed" style={{ color: "#e2e8f0" }}>{entry.text}</p>
                    <span className="text-[9px] shrink-0 mt-0.5 tabular-nums" style={{ color: "#1e3a5f" }}>{entry.ts}</span>
                  </>
                )}
                {entry.type === "jarvis" && (
                  <>
                    <span className="text-[9px] mt-0.5 font-bold shrink-0 tracking-[0.2em] pt-0.5" style={{ color: "#06b6d4", textShadow: "0 0 8px #06b6d466" }}>J.A.R.V.I.S</span>
                    <p className="text-sm flex-1 leading-relaxed" style={{ color: "#bae6fd" }}>{entry.text}</p>
                    <span className="text-[9px] shrink-0 mt-0.5 tabular-nums" style={{ color: "#1e3a5f" }}>{entry.ts}</span>
                  </>
                )}
                {entry.type === "action" && (
                  <>
                    <ChevronRight size={11} className="mt-0.5 shrink-0" style={{ color: "#22c55e" }} />
                    <p className="text-[11px] flex-1" style={{ color: "#4ade80" }}>{entry.text}</p>
                  </>
                )}
                {entry.type === "system" && (
                  <>
                    <AlertCircle size={11} className="mt-0.5 shrink-0" style={{ color: "#f59e0b" }} />
                    <p className="text-[11px] flex-1 font-medium" style={{ color: "#fbbf24" }}>{entry.text}</p>
                  </>
                )}
              </div>
            ))}
            <div ref={logEndRef} />
          </div>

          {/* Input bar */}
          <div className="w-full max-w-lg px-4 py-4 shrink-0">
            <div
              className="flex items-center gap-2 rounded-xl px-3 py-2.5 transition-all"
              style={{
                background: "rgba(255,255,255,0.025)",
                border: `1px solid ${listening ? "rgba(6,182,212,0.38)" : "rgba(6,182,212,0.1)"}`,
                boxShadow: listening ? "0 0 22px rgba(6,182,212,0.08)" : "none",
              }}
            >
              <ChevronRight size={12} style={{ color: "#1e4060", flexShrink: 0 }} />
              <input
                type="text"
                value={inputText}
                onChange={e => setInputText(e.target.value)}
                onKeyDown={handleKey}
                placeholder="Enter command..."
                className="flex-1 bg-transparent text-sm outline-none"
                style={{ color: "#e2e8f0", fontFamily: "inherit" }}
              />
              {inputText.trim() && (
                <button
                  onClick={() => { const c = inputText.trim(); setInputText(""); handleCommand(c) }}
                  className="text-[11px] px-2.5 py-1 rounded-lg font-medium transition-all"
                  style={{ background: "rgba(6,182,212,0.14)", color: "#22d3ee", border: "1px solid rgba(6,182,212,0.18)" }}
                >
                  Send
                </button>
              )}
              <button
                onClick={toggleMic}
                disabled={processing}
                className="p-1.5 rounded-lg transition-all"
                style={{
                  background: listening ? "rgba(6,182,212,0.18)" : "rgba(255,255,255,0.03)",
                  color: listening ? "#22d3ee" : "#3f5a75",
                  border: `1px solid ${listening ? "rgba(6,182,212,0.28)" : "rgba(255,255,255,0.05)"}`,
                }}
              >
                {listening ? <MicOff size={13} /> : <Mic size={13} />}
              </button>
            </div>
          </div>

          {/* Mobile panel toggles */}
          <div className="lg:hidden flex gap-2 px-4 pb-4 w-full max-w-lg shrink-0">
            <button
              onClick={() => setActivePanel(p => p === "tasks" ? null : "tasks")}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs transition-all"
              style={{
                background: activePanel === "tasks" ? "rgba(6,182,212,0.12)" : "rgba(255,255,255,0.03)",
                color: activePanel === "tasks" ? "#22d3ee" : "#475569",
                border: `1px solid ${activePanel === "tasks" ? "rgba(6,182,212,0.25)" : "rgba(255,255,255,0.05)"}`,
              }}
            >
              <ListTodo size={11} /> Tasks {pendingCount > 0 && `(${pendingCount})`}
            </button>
            <button
              onClick={() => setActivePanel(p => p === "notes" ? null : "notes")}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs transition-all"
              style={{
                background: activePanel === "notes" ? "rgba(124,58,237,0.12)" : "rgba(255,255,255,0.03)",
                color: activePanel === "notes" ? "#a78bfa" : "#475569",
                border: `1px solid ${activePanel === "notes" ? "rgba(124,58,237,0.25)" : "rgba(255,255,255,0.05)"}`,
              }}
            >
              <BookOpen size={11} /> Notes {notes.length > 0 && `(${notes.length})`}
            </button>
          </div>

          {/* Mobile expanded panels */}
          {activePanel === "tasks" && (
            <div className="lg:hidden w-full max-w-lg px-4 pb-4 shrink-0">
              <MobilePanel title="TASKS" accentColor="#06b6d4" onAdd={() => setIsAddingTask(v => !v)}>
                {isAddingTask && (
                  <div className="mb-2">
                    <input
                      autoFocus type="text" value={newTaskTitle}
                      onChange={e => setNewTaskTitle(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") submitTask(); if (e.key === "Escape") setIsAddingTask(false) }}
                      placeholder="Task title..."
                      className="w-full bg-transparent text-xs outline-none px-2 py-1.5 rounded"
                      style={{ color: "#e2e8f0", border: "1px solid rgba(6,182,212,0.28)" }}
                    />
                    <div className="flex gap-1 mt-1.5">
                      <button onClick={submitTask} className="flex-1 text-[10px] py-1 rounded" style={{ background: "rgba(6,182,212,0.18)", color: "#22d3ee" }}>Add</button>
                      <button onClick={() => setIsAddingTask(false)} className="px-2 text-[10px] py-1 rounded" style={{ background: "rgba(255,255,255,0.04)", color: "#475569" }}>Cancel</button>
                    </div>
                  </div>
                )}
                {tasks.length === 0 ? (
                  <div className="text-[10px] text-center py-3" style={{ color: "#1e3a5f" }}>No tasks yet</div>
                ) : tasks.map(task => (
                  <div key={task.id} className="flex items-center gap-2 py-1.5">
                    <button onClick={() => toggleTask(task.id)} className="w-3.5 h-3.5 shrink-0 rounded-sm border flex items-center justify-center" style={{ borderColor: task.completed ? "#22c55e" : priorityColor(task.priority), background: task.completed ? "rgba(34,197,94,0.18)" : "transparent" }}>
                      {task.completed && <Check size={9} color="#22c55e" />}
                    </button>
                    <span className="flex-1 text-xs" style={{ color: task.completed ? "#334155" : "#cbd5e1", textDecoration: task.completed ? "line-through" : "none" }}>{task.title}</span>
                    <button onClick={() => removeTask(task.id)} style={{ color: "#374151" }}><Trash2 size={10} /></button>
                  </div>
                ))}
              </MobilePanel>
            </div>
          )}

          {activePanel === "notes" && (
            <div className="lg:hidden w-full max-w-lg px-4 pb-4 shrink-0">
              <MobilePanel title="NOTES" accentColor="#a78bfa" onAdd={() => setIsAddingNote(v => !v)}>
                {isAddingNote && (
                  <div className="mb-2 space-y-1.5">
                    <input autoFocus type="text" value={newNoteTitle} onChange={e => setNewNoteTitle(e.target.value)} placeholder="Title..." className="w-full bg-transparent text-xs outline-none px-2 py-1.5 rounded" style={{ color: "#e2e8f0", border: "1px solid rgba(124,58,237,0.28)" }} />
                    <textarea value={newNoteContent} onChange={e => setNewNoteContent(e.target.value)} placeholder="Content..." rows={3} className="w-full bg-transparent text-xs outline-none px-2 py-1.5 rounded resize-none" style={{ color: "#e2e8f0", border: "1px solid rgba(124,58,237,0.18)" }} />
                    <div className="flex gap-1">
                      <button onClick={submitNote} className="flex-1 text-[10px] py-1 rounded" style={{ background: "rgba(124,58,237,0.18)", color: "#a78bfa" }}>Save</button>
                      <button onClick={() => setIsAddingNote(false)} className="px-2 text-[10px] py-1 rounded" style={{ background: "rgba(255,255,255,0.04)", color: "#475569" }}>Cancel</button>
                    </div>
                  </div>
                )}
                {notes.length === 0 ? (
                  <div className="text-[10px] text-center py-3" style={{ color: "#1e3a5f" }}>No notes yet</div>
                ) : notes.map(note => (
                  <div key={note.id} className="flex items-start justify-between gap-2 py-1.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium truncate" style={{ color: "#c4b5fd" }}>{note.title}</p>
                      {note.content && <p className="text-[10px] truncate" style={{ color: "#475569" }}>{note.content}</p>}
                    </div>
                    <button onClick={() => removeNote(note.id)} className="shrink-0" style={{ color: "#374151" }}><Trash2 size={10} /></button>
                  </div>
                ))}
              </MobilePanel>
            </div>
          )}
        </div>

        {/* ── RIGHT: Notes + Weather ── */}
        <aside
          className="hidden lg:flex flex-col w-64 xl:w-72 shrink-0 overflow-y-auto"
          style={{ borderLeft: "1px solid rgba(6,182,212,0.1)", background: "rgba(2,4,8,0.55)" }}
        >
          {/* Weather widget */}
          <div className="px-4 py-3 shrink-0" style={{ borderBottom: "1px solid rgba(6,182,212,0.08)" }}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Cloud size={12} style={{ color: "#06b6d4" }} />
                <span className="text-[10px] font-bold tracking-[0.25em]" style={{ color: "#64748b" }}>WEATHER</span>
              </div>
              {weather && (
                <button onClick={() => fetchWeather(weather.city.split(",")[0])} className="p-1 rounded" style={{ color: "#334155" }}>
                  <RefreshCw size={10} style={{ animation: weatherLoading ? "jSpin 1s linear infinite" : "none" }} />
                </button>
              )}
            </div>

            {weather ? (
              <div>
                <div className="flex items-end gap-1.5 mb-0.5">
                  <span className="text-3xl font-bold tabular-nums" style={{ color: "#22d3ee" }}>{weather.temperature}°</span>
                  <span className="text-sm mb-0.5" style={{ color: "#475569" }}>C</span>
                </div>
                <div className="text-xs font-medium" style={{ color: "#94a3b8" }}>{weather.condition}</div>
                <div className="text-[9px] mt-1" style={{ color: "#334155" }}>{weather.city}</div>
                <div className="flex items-center gap-3 mt-2">
                  <div className="flex items-center gap-1 text-[9px]" style={{ color: "#334155" }}>
                    <Wind size={9} /> {weather.windspeed} km/h
                  </div>
                  {weather.humidity !== null && (
                    <div className="flex items-center gap-1 text-[9px]" style={{ color: "#334155" }}>
                      <Droplets size={9} /> {weather.humidity}%
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <div className="text-[10px] mb-2" style={{ color: weatherLoading ? "#22d3ee" : "#334155" }}>
                  {weatherLoading ? "Fetching weather data..." : 'Say "Weather in [city]" or pick:'}
                </div>
                <div className="flex flex-wrap gap-1">
                  {["London", "New York", "Tokyo", "Dubai"].map(c => (
                    <button
                      key={c}
                      onClick={() => fetchWeather(c)}
                      className="text-[9px] px-2 py-1 rounded transition-all"
                      style={{ background: "rgba(6,182,212,0.07)", color: "#3f5a75", border: "1px solid rgba(6,182,212,0.1)" }}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Notes header */}
          <div className="flex items-center justify-between px-4 py-3 shrink-0" style={{ borderBottom: "1px solid rgba(6,182,212,0.08)" }}>
            <div className="flex items-center gap-2">
              <BookOpen size={12} style={{ color: "#a78bfa" }} />
              <span className="text-[10px] font-bold tracking-[0.25em]" style={{ color: "#64748b" }}>NOTES</span>
              {notes.length > 0 && (
                <span className="text-[9px] px-1.5 py-0.5 rounded-full font-bold" style={{ background: "rgba(124,58,237,0.18)", color: "#a78bfa" }}>{notes.length}</span>
              )}
            </div>
            <button onClick={() => setIsAddingNote(v => !v)} className="p-1 rounded transition-all hover:bg-white/5" style={{ color: "#a78bfa" }}>
              <Plus size={13} />
            </button>
          </div>

          {/* Add note form */}
          {isAddingNote && (
            <div className="px-3 py-2 shrink-0 space-y-1.5" style={{ borderBottom: "1px solid rgba(6,182,212,0.06)" }}>
              <input
                autoFocus type="text" value={newNoteTitle}
                onChange={e => setNewNoteTitle(e.target.value)}
                placeholder="Title..."
                className="w-full bg-transparent text-xs outline-none px-2 py-1.5 rounded"
                style={{ color: "#e2e8f0", border: "1px solid rgba(124,58,237,0.28)" }}
              />
              <textarea
                value={newNoteContent}
                onChange={e => setNewNoteContent(e.target.value)}
                placeholder="Note content..."
                rows={3}
                className="w-full bg-transparent text-xs outline-none px-2 py-1.5 rounded resize-none"
                style={{ color: "#e2e8f0", border: "1px solid rgba(124,58,237,0.18)" }}
              />
              <div className="flex gap-1">
                <button onClick={submitNote} className="flex-1 text-[10px] py-1 rounded font-medium" style={{ background: "rgba(124,58,237,0.18)", color: "#a78bfa" }}>Save</button>
                <button onClick={() => setIsAddingNote(false)} className="px-2 text-[10px] py-1 rounded" style={{ background: "rgba(255,255,255,0.04)", color: "#475569" }}>Cancel</button>
              </div>
            </div>
          )}

          {/* Notes list */}
          <div className="flex-1 px-2 py-2 overflow-y-auto space-y-2">
            {notes.length === 0 ? (
              <div className="text-center pt-6">
                <div className="text-[10px]" style={{ color: "#1e3a5f" }}>No notes yet</div>
                <div className="text-[9px] mt-1" style={{ color: "#0f2744" }}>Say "Take a note" or click +</div>
              </div>
            ) : notes.map(note => (
              <div
                key={note.id}
                className="px-2.5 py-2 rounded-lg group transition-all"
                style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(124,58,237,0.09)" }}
              >
                <div className="flex items-start justify-between gap-1">
                  <p className="text-xs font-medium truncate flex-1" style={{ color: "#c4b5fd" }}>{note.title}</p>
                  <button onClick={() => removeNote(note.id)} className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: "#374151" }}>
                    <Trash2 size={10} />
                  </button>
                </div>
                {note.content && (
                  <p className="text-[10px] mt-0.5 line-clamp-2 break-words" style={{ color: "#3f5a75" }}>{note.content}</p>
                )}
                <p className="text-[9px] mt-1.5" style={{ color: "#1e3a5f" }}>
                  {new Date(note.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}
                </p>
              </div>
            ))}
          </div>

          {/* System info footer */}
          <div className="px-4 py-3 shrink-0" style={{ borderTop: "1px solid rgba(6,182,212,0.06)" }}>
            <div className="text-[9px] tracking-[0.15em] mb-1.5" style={{ color: "#1e3a5f" }}>SYSTEM STATUS</div>
            <div className="space-y-1">
              {[
                { label: "AI ENGINE", value: "Gemini 2.5 Flash", color: "#22c55e" },
                { label: "VOICE", value: "Web Speech API", color: "SpeechRecognition" in window || "webkitSpeechRecognition" in window ? "#22c55e" : "#ef4444" },
                { label: "STORAGE", value: "Local / Browser", color: "#f59e0b" },
              ].map(({ label, value, color }) => (
                <div key={label} className="flex items-center justify-between">
                  <span className="text-[9px]" style={{ color: "#1e3a5f" }}>{label}</span>
                  <span className="text-[9px]" style={{ color }}>{value}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      <style>{`
        @keyframes jSpin { to { transform: rotate(360deg); } }
        @keyframes jPulse { 0%,100% { opacity:1; } 50% { opacity:0.25; } }
      `}</style>
    </div>
  )
}

// ─── Shared mobile panel wrapper ──────────────────────────────────────────────

function MobilePanel({ title, accentColor, onAdd, children }: {
  title: string
  accentColor: string
  onAdd: () => void
  children: ReactNode
}) {
  return (
    <div className="rounded-xl p-3" style={{ background: "rgba(2,4,8,0.85)", border: `1px solid ${accentColor}22` }}>
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[10px] font-bold tracking-[0.22em]" style={{ color: "#64748b" }}>{title}</span>
        <button onClick={onAdd} style={{ color: accentColor }}><Plus size={13} /></button>
      </div>
      {children}
    </div>
  )
}
