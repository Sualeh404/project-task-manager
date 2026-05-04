const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const PUBLIC_DIR = path.join(__dirname, "public");
const SECRET = process.env.APP_SECRET || "change-me-before-production";

const TASK_STATUS = ["todo", "in-progress", "done"];
const ROLES = ["Admin", "Member"];

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    writeDb({
      users: [],
      projects: [],
      memberships: [],
      tasks: [],
      activity: []
    });
  }
}

function readDb() {
  ensureDb();
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

function now() {
  return new Date().toISOString();
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt
  };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const check = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), check);
}

function base64Url(input) {
  return Buffer.from(input).toString("base64url");
}

function sign(payload) {
  const body = base64Url(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  if (payload.exp < Date.now()) return null;
  return payload;
}

function send(res, status, data, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    ...headers
  });
  res.end(JSON.stringify(data));
}

function fail(res, status, message, details) {
  send(res, status, { error: message, details });
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
  });
}

function getAuth(req, db) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const payload = verifyToken(token);
  if (!payload) return null;
  const user = db.users.find((item) => item.id === payload.sub);
  return user || null;
}

function requireAuth(req, res, db) {
  const user = getAuth(req, db);
  if (!user) fail(res, 401, "Authentication required");
  return user;
}

function requireAdmin(user, res) {
  if (user.role !== "Admin") {
    fail(res, 403, "Admin access required");
    return false;
  }
  return true;
}

function readJson(req, res) {
  return parseBody(req).catch((error) => {
    fail(res, 400, error.message);
    return null;
  });
}

function validateRequired(body, fields) {
  return fields.filter((field) => !String(body[field] || "").trim());
}

function addActivity(db, actorId, text) {
  db.activity.unshift({
    id: id("act"),
    actorId,
    text,
    createdAt: now()
  });
  db.activity = db.activity.slice(0, 80);
}

function projectFor(db, projectId) {
  return db.projects.find((project) => project.id === projectId);
}

function userCanSeeProject(db, user, projectId) {
  if (user.role === "Admin") return true;
  return db.memberships.some((item) => item.projectId === projectId && item.userId === user.id);
}

function enrichProject(db, project) {
  const members = db.memberships
    .filter((item) => item.projectId === project.id)
    .map((item) => sanitizeUser(db.users.find((user) => user.id === item.userId)))
    .filter(Boolean);
  const tasks = db.tasks.filter((task) => task.projectId === project.id);
  return {
    ...project,
    members,
    taskCount: tasks.length,
    doneCount: tasks.filter((task) => task.status === "done").length
  };
}

function enrichTask(db, task) {
  return {
    ...task,
    assignee: sanitizeUser(db.users.find((user) => user.id === task.assigneeId)),
    project: db.projects.find((project) => project.id === task.projectId) || null
  };
}

function routeMatch(method, pathname, pattern) {
  if (method !== pattern.method) return null;
  const route = pattern.path.split("/").filter(Boolean);
  const actual = pathname.split("/").filter(Boolean);
  if (route.length !== actual.length) return null;
  const params = {};
  for (let i = 0; i < route.length; i += 1) {
    if (route[i].startsWith(":")) {
      params[route[i].slice(1)] = actual[i];
    } else if (route[i] !== actual[i]) {
      return null;
    }
  }
  return params;
}

async function handleApi(req, res, pathname) {
  const routes = [
    { method: "POST", path: "/api/auth/signup", handler: signup },
    { method: "POST", path: "/api/auth/login", handler: login },
    { method: "GET", path: "/api/me", handler: me },
    { method: "GET", path: "/api/users", handler: users },
    { method: "GET", path: "/api/projects", handler: projectsList },
    { method: "POST", path: "/api/projects", handler: projectsCreate },
    { method: "PUT", path: "/api/projects/:id", handler: projectsUpdate },
    { method: "POST", path: "/api/projects/:id/members", handler: projectsAddMember },
    { method: "DELETE", path: "/api/projects/:id/members/:userId", handler: projectsRemoveMember },
    { method: "GET", path: "/api/tasks", handler: tasksList },
    { method: "POST", path: "/api/tasks", handler: tasksCreate },
    { method: "PUT", path: "/api/tasks/:id", handler: tasksUpdate },
    { method: "DELETE", path: "/api/tasks/:id", handler: tasksDelete },
    { method: "GET", path: "/api/dashboard", handler: dashboard }
  ];

  for (const route of routes) {
    const params = routeMatch(req.method, pathname, route);
    if (params) return route.handler(req, res, params);
  }
  return fail(res, 404, "API endpoint not found");
}

async function signup(req, res) {
  const body = await readJson(req, res);
  if (!body) return;
  const missing = validateRequired(body, ["name", "email", "password"]);
  if (missing.length) return fail(res, 422, "Missing required fields", missing);
  if (String(body.password).length < 6) return fail(res, 422, "Password must be at least 6 characters");

  const db = readDb();
  const email = String(body.email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 422, "Enter a valid email address");
  if (db.users.some((user) => user.email === email)) return fail(res, 409, "Email already registered");

  const role = db.users.length === 0 ? "Admin" : ROLES.includes(body.role) ? body.role : "Member";
  const user = {
    id: id("usr"),
    name: String(body.name).trim(),
    email,
    role,
    passwordHash: hashPassword(String(body.password)),
    createdAt: now()
  };
  db.users.push(user);
  addActivity(db, user.id, `${user.name} joined as ${role}`);
  writeDb(db);
  const token = sign({ sub: user.id, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 });
  send(res, 201, { token, user: sanitizeUser(user) });
}

async function login(req, res) {
  const body = await readJson(req, res);
  if (!body) return;
  const db = readDb();
  const email = String(body.email || "").trim().toLowerCase();
  const user = db.users.find((item) => item.email === email);
  if (!user || !verifyPassword(String(body.password || ""), user.passwordHash)) {
    return fail(res, 401, "Invalid email or password");
  }
  const token = sign({ sub: user.id, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 });
  send(res, 200, { token, user: sanitizeUser(user) });
}

async function me(req, res) {
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user) return;
  send(res, 200, { user: sanitizeUser(user) });
}

async function users(req, res) {
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user) return;
  send(res, 200, { users: db.users.map(sanitizeUser) });
}

async function projectsList(req, res) {
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user) return;
  const projects = db.projects
    .filter((project) => userCanSeeProject(db, user, project.id))
    .map((project) => enrichProject(db, project));
  send(res, 200, { projects });
}

async function projectsCreate(req, res) {
  const body = await readJson(req, res);
  if (!body) return;
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user || !requireAdmin(user, res)) return;
  const missing = validateRequired(body, ["name"]);
  if (missing.length) return fail(res, 422, "Missing required fields", missing);

  const project = {
    id: id("prj"),
    name: String(body.name).trim(),
    description: String(body.description || "").trim(),
    createdBy: user.id,
    createdAt: now()
  };
  db.projects.push(project);
  db.memberships.push({ id: id("mem"), projectId: project.id, userId: user.id, createdAt: now() });
  addActivity(db, user.id, `${user.name} created project ${project.name}`);
  writeDb(db);
  send(res, 201, { project: enrichProject(db, project) });
}

async function projectsUpdate(req, res, params) {
  const body = await readJson(req, res);
  if (!body) return;
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user || !requireAdmin(user, res)) return;
  const project = projectFor(db, params.id);
  if (!project) return fail(res, 404, "Project not found");
  if (body.name !== undefined && !String(body.name).trim()) return fail(res, 422, "Project name is required");
  project.name = body.name !== undefined ? String(body.name).trim() : project.name;
  project.description = body.description !== undefined ? String(body.description).trim() : project.description;
  project.updatedAt = now();
  addActivity(db, user.id, `${user.name} updated project ${project.name}`);
  writeDb(db);
  send(res, 200, { project: enrichProject(db, project) });
}

async function projectsAddMember(req, res, params) {
  const body = await readJson(req, res);
  if (!body) return;
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user || !requireAdmin(user, res)) return;
  const project = projectFor(db, params.id);
  const member = db.users.find((item) => item.id === body.userId);
  if (!project) return fail(res, 404, "Project not found");
  if (!member) return fail(res, 404, "User not found");
  if (!db.memberships.some((item) => item.projectId === project.id && item.userId === member.id)) {
    db.memberships.push({ id: id("mem"), projectId: project.id, userId: member.id, createdAt: now() });
    addActivity(db, user.id, `${user.name} added ${member.name} to ${project.name}`);
  }
  writeDb(db);
  send(res, 200, { project: enrichProject(db, project) });
}

async function projectsRemoveMember(req, res, params) {
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user || !requireAdmin(user, res)) return;
  const project = projectFor(db, params.id);
  if (!project) return fail(res, 404, "Project not found");
  db.memberships = db.memberships.filter((item) => !(item.projectId === params.id && item.userId === params.userId));
  addActivity(db, user.id, `${user.name} removed a member from ${project.name}`);
  writeDb(db);
  send(res, 200, { project: enrichProject(db, project) });
}

async function tasksList(req, res) {
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user) return;
  const tasks = db.tasks
    .filter((task) => userCanSeeProject(db, user, task.projectId))
    .filter((task) => user.role === "Admin" || task.assigneeId === user.id || db.memberships.some((item) => item.projectId === task.projectId && item.userId === user.id))
    .map((task) => enrichTask(db, task));
  send(res, 200, { tasks });
}

async function tasksCreate(req, res) {
  const body = await readJson(req, res);
  if (!body) return;
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user || !requireAdmin(user, res)) return;
  const missing = validateRequired(body, ["title", "projectId", "assigneeId", "dueDate"]);
  if (missing.length) return fail(res, 422, "Missing required fields", missing);
  const project = projectFor(db, body.projectId);
  const assignee = db.users.find((item) => item.id === body.assigneeId);
  if (!project) return fail(res, 404, "Project not found");
  if (!assignee) return fail(res, 404, "Assignee not found");
  if (!db.memberships.some((item) => item.projectId === project.id && item.userId === assignee.id)) {
    return fail(res, 422, "Assignee must be a project member");
  }

  const task = {
    id: id("tsk"),
    title: String(body.title).trim(),
    description: String(body.description || "").trim(),
    projectId: project.id,
    assigneeId: assignee.id,
    status: TASK_STATUS.includes(body.status) ? body.status : "todo",
    priority: ["Low", "Medium", "High"].includes(body.priority) ? body.priority : "Medium",
    dueDate: String(body.dueDate),
    createdBy: user.id,
    createdAt: now()
  };
  db.tasks.push(task);
  addActivity(db, user.id, `${user.name} assigned ${task.title} to ${assignee.name}`);
  writeDb(db);
  send(res, 201, { task: enrichTask(db, task) });
}

async function tasksUpdate(req, res, params) {
  const body = await readJson(req, res);
  if (!body) return;
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user) return;
  const task = db.tasks.find((item) => item.id === params.id);
  if (!task || !userCanSeeProject(db, user, task.projectId)) return fail(res, 404, "Task not found");
  const isAssignee = task.assigneeId === user.id;
  if (user.role !== "Admin" && !isAssignee) return fail(res, 403, "You can only update tasks assigned to you");

  if (body.status !== undefined) {
    if (!TASK_STATUS.includes(body.status)) return fail(res, 422, "Invalid task status");
    task.status = body.status;
  }
  if (user.role === "Admin") {
    if (body.title !== undefined) {
      if (!String(body.title).trim()) return fail(res, 422, "Task title is required");
      task.title = String(body.title).trim();
    }
    if (body.description !== undefined) task.description = String(body.description).trim();
    if (body.priority !== undefined && ["Low", "Medium", "High"].includes(body.priority)) task.priority = body.priority;
    if (body.dueDate !== undefined) task.dueDate = String(body.dueDate);
    if (body.assigneeId !== undefined) {
      const assignee = db.users.find((item) => item.id === body.assigneeId);
      if (!assignee) return fail(res, 404, "Assignee not found");
      if (!db.memberships.some((item) => item.projectId === task.projectId && item.userId === assignee.id)) {
        return fail(res, 422, "Assignee must be a project member");
      }
      task.assigneeId = assignee.id;
    }
  }
  task.updatedAt = now();
  addActivity(db, user.id, `${user.name} updated task ${task.title}`);
  writeDb(db);
  send(res, 200, { task: enrichTask(db, task) });
}

async function tasksDelete(req, res, params) {
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user || !requireAdmin(user, res)) return;
  const task = db.tasks.find((item) => item.id === params.id);
  if (!task) return fail(res, 404, "Task not found");
  db.tasks = db.tasks.filter((item) => item.id !== params.id);
  addActivity(db, user.id, `${user.name} deleted task ${task.title}`);
  writeDb(db);
  send(res, 200, { ok: true });
}

async function dashboard(req, res) {
  const db = readDb();
  const user = requireAuth(req, res, db);
  if (!user) return;
  const visibleTasks = db.tasks.filter((task) => userCanSeeProject(db, user, task.projectId));
  const scopedTasks = user.role === "Admin" ? visibleTasks : visibleTasks.filter((task) => task.assigneeId === user.id);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const overdue = scopedTasks.filter((task) => task.status !== "done" && new Date(task.dueDate) < today);
  send(res, 200, {
    stats: {
      projects: db.projects.filter((project) => userCanSeeProject(db, user, project.id)).length,
      tasks: scopedTasks.length,
      todo: scopedTasks.filter((task) => task.status === "todo").length,
      inProgress: scopedTasks.filter((task) => task.status === "in-progress").length,
      done: scopedTasks.filter((task) => task.status === "done").length,
      overdue: overdue.length
    },
    overdue: overdue.map((task) => enrichTask(db, task)),
    activity: db.activity.slice(0, 10).map((item) => ({
      ...item,
      actor: sanitizeUser(db.users.find((userItem) => userItem.id === item.actorId))
    }))
  });
}

function serveStatic(req, res, pathname) {
  const target = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, target));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      fs.readFile(path.join(PUBLIC_DIR, "index.html"), (fallbackError, fallback) => {
        if (fallbackError) {
          res.writeHead(404);
          return res.end("Not found");
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(fallback);
      });
      return;
    }
    const ext = path.extname(filePath);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".svg": "image/svg+xml"
    };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/")) {
      return handleApi(req, res, url.pathname);
    }
    return serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error(error);
    return fail(res, 500, "Something went wrong");
  }
});

ensureDb();
server.listen(PORT, () => {
  console.log(`Team Task Manager running on http://localhost:${PORT}`);
});
