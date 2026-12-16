import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Bell,
  ChevronDown,
  CircleHelp,
  Command,
  Inbox,
  LayoutGrid,
  ListTodo,
  MessageSquareText,
  Plus,
  Search,
  Send,
  Sparkles,
  Users,
} from "lucide-react";

const columns = [
  { id: "todo", title: "To do", color: "gray" },
  { id: "in-progress", title: "In progress", color: "blue" },
  { id: "review", title: "In review", color: "orange" },
  { id: "done", title: "Done", color: "green" },
];

const initialTasks = [
  {
    id: "task-1",
    title: "Map out the onboarding flow",
    description: "Outline the first-run experience for new workspaces.",
    status: "todo",
    priority: "High",
    label: "Product",
    assignees: ["MC", "JL"],
  },
  {
    id: "task-2",
    title: "Create a component library",
    description: "Buttons, inputs, and the building blocks we use everywhere.",
    status: "todo",
    priority: "Medium",
    label: "Design",
    assignees: ["AK"],
  },
  {
    id: "task-3",
    title: "Set up project analytics",
    description: "Decide what to track and add the first dashboard events.",
    status: "in-progress",
    priority: "Medium",
    label: "Engineering",
    assignees: ["JL"],
  },
  {
    id: "task-4",
    title: "Review dashboard wireframes",
    description: "Share feedback on the latest workspace overview.",
    status: "review",
    priority: "Low",
    label: "Design",
    assignees: ["MC"],
  },
  {
    id: "task-5",
    title: "Write project kickoff notes",
    description: "Capture goals, milestones, and open questions.",
    status: "done",
    priority: "Low",
    label: "Product",
    assignees: ["AK", "MC"],
  },
];

const avatarColors = ["lavender", "peach", "mint"];

function AvatarStack({ people }) {
  return (
    <div className="avatar-stack" aria-label={`Assigned to ${people.join(", ")}`}>
      {people.map((person, index) => (
        <span className={`avatar ${avatarColors[index % avatarColors.length]}`} key={person}>
          {person}
        </span>
      ))}
    </div>
  );
}

function TaskCard({ task, onMove }) {
  const columnIndex = columns.findIndex((column) => column.id === task.status);
  return (
    <article className="task-card">
      <div className="task-card-top">
        <span className={`task-label ${task.label.toLowerCase()}`}>{task.label}</span>
        <button
          className="icon-button card-menu"
          aria-label={`Move ${task.title} to next column`}
          title="Move to next column"
          onClick={() => onMove(task, columns[(columnIndex + 1) % columns.length].id)}
        >
          <ArrowUpRight size={16} />
        </button>
      </div>
      <h3>{task.title}</h3>
      <p className="task-description">{task.description}</p>
      <div className="task-card-bottom">
        <span className={`priority ${task.priority.toLowerCase()}`}>
          <span className="priority-dot" />
          {task.priority}
        </span>
        <AvatarStack people={task.assignees || []} />
      </div>
    </article>
  );
}

export default function App() {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [aiReply, setAiReply] = useState("");
  const [aiLoading, setAiLoading] = useState(false);

  async function request(path, options) {
    const response = await fetch(path, {
      ...options,
      headers: { "Content-Type": "application/json", ...options?.headers },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Something went wrong.");
    return data;
  }

  useEffect(() => {
    let active = true;
    request("/api/tasks")
      .then((data) => {
        if (active) setTasks(data.length ? data : initialTasks);
      })
      .catch(() => {
        if (active) {
          setTasks(initialTasks);
          setError("Could not reach the API. Showing sample tasks.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function addTask(event) {
    event.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;
    setError("");
    try {
      const task = await request("/api/tasks", {
        method: "POST",
        body: JSON.stringify({ title }),
      });
      setTasks((current) => [...current, task]);
      setNewTaskTitle("");
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function moveTask(task, status) {
    setError("");
    try {
      const updatedTask = await request(`/api/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setTasks((current) =>
        current.map((currentTask) =>
          currentTask.id === task.id ? updatedTask : currentTask,
        ),
      );
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function askAssistant(event) {
    event.preventDefault();
    if (!prompt.trim()) return;
    setAiLoading(true);
    setAiReply("");
    try {
      const result = await request("/api/ai/assistant", {
        method: "POST",
        body: JSON.stringify({ prompt }),
      });
      setAiReply(result.reply);
    } catch (requestError) {
      setAiReply(requestError.message);
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Taskboard home">
          <span className="brand-mark"><LayoutGrid size={18} /></span>
          <span>taskboard</span>
          <ChevronDown size={15} className="brand-chevron" />
        </a>

        <button className="workspace-switcher">
          <span className="workspace-avatar">S</span>
          <span className="workspace-name">Studio North<small>Free workspace</small></span>
          <ChevronDown size={15} />
        </button>

        <div className="sidebar-search">
          <Search size={16} />
          <span>Search</span>
          <kbd><Command size={11} /> K</kbd>
        </div>

        <div className="nav-section">
          <p className="section-label">WORKSPACE</p>
          <a className="nav-link" href="#"><Inbox size={17} /> Inbox <span className="nav-count">3</span></a>
          <a className="nav-link active" href="#"><LayoutGrid size={17} /> My board</a>
          <a className="nav-link" href="#"><ListTodo size={17} /> My tasks</a>
          <a className="nav-link" href="#"><Users size={17} /> Members</a>
        </div>

        <div className="sidebar-projects">
          <div className="project-heading"><p className="section-label">YOUR PROJECTS</p><button className="icon-button" aria-label="Add project"><Plus size={16} /></button></div>
          <a className="project-link selected" href="#"><span className="project-dot violet" /> Website refresh</a>
          <a className="project-link" href="#"><span className="project-dot yellow" /> Mobile app</a>
          <a className="project-link" href="#"><span className="project-dot green" /> Brand identity</a>
          <button className="add-project"><Plus size={15} /> Add project</button>
        </div>

        <div className="sidebar-bottom">
          <a className="nav-link" href="#"><CircleHelp size={17} /> Help center</a>
          <button className="profile-button">
            <span className="avatar profile-avatar">MC</span>
            <span className="profile-name">Morgan Chen<small>morgan@studio.co</small></span>
            <ChevronDown size={15} />
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumbs"><span>Projects</span><span className="breadcrumb-divider">/</span><strong>Website refresh</strong></div>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Notifications"><Bell size={18} /><span className="notification-dot" /></button>
            <AvatarStack people={["MC", "JL", "AK"]} />
            <button className="share-button"><Users size={15} /> Share</button>
          </div>
        </header>

        <div className="board-content">
          <div className="project-title-row">
            <div>
              <div className="eyebrow"><span className="project-dot violet" /> PRODUCT & DESIGN</div>
              <h1>Website refresh <button className="title-chevron" aria-label="Project options"><ChevronDown size={18} /></button></h1>
              <p className="project-subtitle">A little structure goes a long way. Let’s make something great.</p>
            </div>
            <button className="view-button"><LayoutGrid size={16} /> Board view <ChevronDown size={14} /></button>
          </div>

          <div className="board-toolbar">
            <div className="board-tabs"><button className="tab active">Board <span>5</span></button><button className="tab">Overview</button><button className="tab">Files</button></div>
            <div className="board-filters"><button className="filter-button"><Search size={15} /> Find task</button><button className="filter-button"><Users size={15} /> Assignee</button><button className="filter-button"><span className="filter-lines">☷</span> Filter</button></div>
          </div>

          {error && <div className="notice" role="status">{error}</div>}
          {loading && <div className="loading-message">Loading your board…</div>}
          <section className="board" aria-label="Task board">
            {columns.map((column) => {
              const columnTasks = tasks.filter((task) => task.status === column.id);
              return (
                <div className="board-column" key={column.id}>
                  <div className="column-heading">
                    <div className="column-title"><span className={`status-dot ${column.color}`} />{column.title}<span className="column-count">{columnTasks.length}</span></div>
                    <button className="icon-button" aria-label={`Add task to ${column.title}`} onClick={() => document.getElementById("new-task-title")?.focus()}><Plus size={17} /></button>
                  </div>
                  <div className="task-list">
                    {columnTasks.map((task) => <TaskCard task={task} key={task.id} onMove={moveTask} />)}
                  </div>
                  <button className="add-task" onClick={() => document.getElementById("new-task-title")?.focus()}><Plus size={16} /> Add task</button>
                </div>
              );
            })}
          </section>

          <form className="quick-add" onSubmit={addTask}>
            <Plus size={17} />
            <input id="new-task-title" value={newTaskTitle} onChange={(event) => setNewTaskTitle(event.target.value)} placeholder="Add a task to get things moving…" aria-label="New task title" />
            <button type="submit" disabled={!newTaskTitle.trim()}>Add task</button>
          </form>

          <section className="assistant-card">
            <div className="assistant-heading"><span className="assistant-icon"><Sparkles size={17} /></span><div><h2>A little help from AI</h2><p>Your local assistant is ready when you are.</p></div><span className="local-badge">LOCAL</span></div>
            <form className="assistant-form" onSubmit={askAssistant}>
              <MessageSquareText size={17} />
              <input value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ask for a hand with your project…" aria-label="Ask the local assistant" />
              <button type="submit" disabled={!prompt.trim() || aiLoading} aria-label="Send prompt"><Send size={16} /></button>
            </form>
            {aiLoading && <p className="assistant-reply">Thinking…</p>}
            {aiReply && <p className="assistant-reply">{aiReply}</p>}
          </section>

          <footer className="board-footer">Made for focused work <span>·</span> Your projects, all in one place</footer>
        </div>
      </main>
    </div>
  );
}
