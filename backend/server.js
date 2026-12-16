import { randomUUID } from "node:crypto";
import express from "express";
import cors from "cors";

const app = express();
const port = Number(process.env.PORT || 3001);
const aiServiceUrl = process.env.AI_SERVICE_URL || "http://127.0.0.1:5001";

app.use(cors());
app.use(express.json({ limit: "1mb" }));

let tasks = [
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
const taskStatuses = new Set(["todo", "in-progress", "review", "done"]);
const taskPriorities = new Set(["Low", "Medium", "High"]);

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok", service: "taskboard-api" });
});

app.get("/api/tasks", (_request, response) => {
  response.json(tasks);
});

app.post("/api/tasks", (request, response) => {
  const title = typeof request.body?.title === "string" ? request.body.title.trim() : "";
  if (!title) {
    return response.status(400).json({ error: "Task title is required." });
  }

  const task = {
    id: randomUUID(),
    title,
    description: "",
    status: "todo",
    priority: "Medium",
    label: "Product",
    assignees: [],
  };
  tasks.push(task);
  response.status(201).json(task);
});

app.patch("/api/tasks/:id", (request, response) => {
  const task = tasks.find((item) => item.id === request.params.id);
  if (!task) {
    return response.status(404).json({ error: "Task not found." });
  }

  const { status, title, priority } = request.body || {};
  if (status !== undefined && !taskStatuses.has(status)) {
    return response.status(400).json({ error: "Invalid task status." });
  }
  if (title !== undefined && (typeof title !== "string" || !title.trim())) {
    return response.status(400).json({ error: "Task title must not be empty." });
  }
  if (priority !== undefined && !taskPriorities.has(priority)) {
    return response.status(400).json({ error: "Invalid task priority." });
  }

  if (status !== undefined) task.status = status;
  if (title !== undefined) task.title = title.trim();
  if (priority !== undefined) task.priority = priority;
  response.json(task);
});

app.post("/api/ai/assistant", async (request, response) => {
  const prompt = typeof request.body?.prompt === "string" ? request.body.prompt.trim() : "";
  if (!prompt) {
    return response.status(400).json({ error: "Prompt is required." });
  }

  try {
    const aiResponse = await fetch(`${aiServiceUrl}/api/assistant`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
      signal: AbortSignal.timeout(30000),
    });
    const result = await aiResponse.json();
    if (!aiResponse.ok) {
      return response.status(aiResponse.status).json(result);
    }
    response.json(result);
  } catch (error) {
    console.error("AI service request failed:", error.message);
    response.status(502).json({ error: "Local AI service is unavailable. Check that Flask is running." });
  }
});

app.listen(port, () => {
  console.log(`Taskboard API listening on http://localhost:${port}`);
});
