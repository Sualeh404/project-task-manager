const app = document.querySelector("#app");
const store = {
  token: localStorage.getItem("ttm_token") || "",
  user: JSON.parse(localStorage.getItem("ttm_user") || "null"),
  view: "dashboard",
  data: {
    dashboard: null,
    projects: [],
    tasks: [],
    users: []
  }
};

const icons = {
  dashboard: "◫",
  projects: "□",
  tasks: "✓",
  team: "◎",
  logout: "↗"
};

function setSession(token, user) {
  store.token = token;
  store.user = user;
  localStorage.setItem("ttm_token", token);
  localStorage.setItem("ttm_user", JSON.stringify(user));
}

function clearSession() {
  store.token = "";
  store.user = null;
  localStorage.removeItem("ttm_token");
  localStorage.removeItem("ttm_user");
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(store.token ? { Authorization: `Bearer ${store.token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function niceStatus(status) {
  return {
    todo: "To do",
    "in-progress": "In progress",
    done: "Done"
  }[status] || status;
}

function formatDate(value) {
  if (!value) return "No due date";
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function isAdmin() {
  return store.user?.role === "Admin";
}

function renderAuth(mode = "login", message = "") {
  app.innerHTML = `
    <section class="auth-shell">
      <div class="auth-visual">
        <div class="brand"><span class="mark">✓</span><span>Team Task Manager</span></div>
        <div class="auth-copy">
          <h1>Run projects with clear ownership.</h1>
          <p>Create project teams, assign work, track overdue tasks, and keep members focused on what belongs to them.</p>
        </div>
      </div>
      <div class="auth-panel">
        <div class="auth-card">
          <h2>${mode === "login" ? "Welcome back" : "Create your account"}</h2>
          <p>The first registered user becomes Admin. Everyone after that can join as a Member.</p>
          <div class="tabs">
            <button class="${mode === "login" ? "active" : ""}" data-auth-tab="login">Login</button>
            <button class="${mode === "signup" ? "active" : ""}" data-auth-tab="signup">Signup</button>
          </div>
          <form class="form" id="authForm">
            <div class="field ${mode === "login" ? "hidden" : ""}">
              <label for="name">Name</label>
              <input id="name" name="name" autocomplete="name" />
            </div>
            <div class="field">
              <label for="email">Email</label>
              <input id="email" name="email" type="email" autocomplete="email" required />
            </div>
            <div class="field">
              <label for="password">Password</label>
              <input id="password" name="password" type="password" autocomplete="${mode === "login" ? "current-password" : "new-password"}" required minlength="6" />
            </div>
            <div class="field ${mode === "login" ? "hidden" : ""}">
              <label for="role">Role</label>
              <select id="role" name="role">
                <option>Member</option>
                <option>Admin</option>
              </select>
            </div>
            <button class="primary" type="submit">${mode === "login" ? "Login" : "Create account"}</button>
            <div class="${message ? "error" : "success"}" id="authMessage">${escapeHtml(message)}</div>
          </form>
        </div>
      </div>
    </section>
  `;

  document.querySelectorAll("[data-auth-tab]").forEach((button) => {
    button.addEventListener("click", () => renderAuth(button.dataset.authTab));
  });

  document.querySelector("#authForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    try {
      const result = await api(`/api/auth/${mode}`, { method: "POST", body: JSON.stringify(body) });
      setSession(result.token, result.user);
      await loadData();
      renderApp();
    } catch (error) {
      renderAuth(mode, error.message);
    }
  });
}

async function loadData() {
  const [dashboard, projects, tasks, users] = await Promise.all([
    api("/api/dashboard"),
    api("/api/projects"),
    api("/api/tasks"),
    api("/api/users")
  ]);
  store.data.dashboard = dashboard;
  store.data.projects = projects.projects;
  store.data.tasks = tasks.tasks;
  store.data.users = users.users;
}

function layout(content) {
  app.innerHTML = `
    <section class="app-shell">
      <aside class="sidebar">
        <div class="brand"><span class="mark">✓</span><span>Team Task Manager</span></div>
        <nav class="nav">
          ${navButton("dashboard", `${icons.dashboard} Dashboard`)}
          ${navButton("projects", `${icons.projects} Projects`)}
          ${navButton("tasks", `${icons.tasks} Tasks`)}
          ${navButton("team", `${icons.team} Team`)}
        </nav>
        <div class="profile">
          <div>
            <strong>${escapeHtml(store.user.name)}</strong>
            <div>${escapeHtml(store.user.email)}</div>
          </div>
          <span class="role-pill">${escapeHtml(store.user.role)}</span>
          <button class="ghost" id="logout">${icons.logout} Logout</button>
        </div>
      </aside>
      <section class="content">${content}</section>
    </section>
  `;
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      store.view = button.dataset.view;
      renderApp();
    });
  });
  document.querySelector("#logout").addEventListener("click", () => {
    clearSession();
    renderAuth();
  });
}

function navButton(view, label) {
  return `<button class="${store.view === view ? "active" : ""}" data-view="${view}">${label}</button>`;
}

function renderApp() {
  const views = {
    dashboard: renderDashboard,
    projects: renderProjects,
    tasks: renderTasks,
    team: renderTeam
  };
  layout(views[store.view]());
  bindViewEvents();
}

function topbar(title, subtitle, action = "") {
  return `
    <div class="topbar">
      <div>
        <h1>${title}</h1>
        <p>${subtitle}</p>
      </div>
      ${action}
    </div>
  `;
}

function renderDashboard() {
  const dash = store.data.dashboard;
  const stats = dash.stats;
  return `
    ${topbar("Dashboard", isAdmin() ? "Portfolio-wide delivery snapshot." : "Your assigned work and deadlines.")}
    <div class="grid stats">
      ${stat("Projects", stats.projects)}
      ${stat("Tasks", stats.tasks)}
      ${stat("To do", stats.todo)}
      ${stat("In progress", stats.inProgress)}
      ${stat("Done", stats.done)}
      ${stat("Overdue", stats.overdue)}
    </div>
    <div class="grid two-col" style="margin-top:16px">
      <section class="panel">
        <div class="panel-head"><h3>Overdue tasks</h3></div>
        <div class="list">
          ${dash.overdue.length ? dash.overdue.map(taskCard).join("") : `<div class="empty">No overdue tasks right now.</div>`}
        </div>
      </section>
      <section class="panel">
        <div class="panel-head"><h3>Recent activity</h3></div>
        <div class="list">
          ${dash.activity.length ? dash.activity.map((item) => `
            <div class="item">
              <p>${escapeHtml(item.text)}</p>
              <div class="meta">${new Date(item.createdAt).toLocaleString()}</div>
            </div>
          `).join("") : `<div class="empty">Activity will appear here as the team works.</div>`}
        </div>
      </section>
    </div>
  `;
}

function stat(label, value) {
  return `<div class="stat"><span>${label}</span><strong>${value}</strong></div>`;
}

function renderProjects() {
  return `
    ${topbar("Projects", "Create project spaces and manage membership.", isAdmin() ? `<button class="primary" data-toggle="projectForm">+ Project</button>` : "")}
    ${isAdmin() ? projectForm() : ""}
    <div class="grid cards">
      ${store.data.projects.length ? store.data.projects.map(projectCard).join("") : `<div class="empty">No projects yet.</div>`}
    </div>
  `;
}

function projectForm() {
  return `
    <section class="panel hidden" id="projectForm" style="margin-bottom:16px">
      <form class="form" data-form="project">
        <div class="field"><label>Project name</label><input name="name" required /></div>
        <div class="field"><label>Description</label><textarea name="description"></textarea></div>
        <button class="primary" type="submit">Create project</button>
      </form>
    </section>
  `;
}

function projectCard(project) {
  const availableUsers = store.data.users.filter((user) => !project.members.some((member) => member.id === user.id));
  return `
    <article class="panel">
      <div class="item-row">
        <div>
          <h3>${escapeHtml(project.name)}</h3>
          <p>${escapeHtml(project.description || "No description")}</p>
        </div>
        <span class="role-pill">${project.doneCount}/${project.taskCount} done</span>
      </div>
      <div class="meta">Members: ${project.members.map((member) => escapeHtml(member.name)).join(", ") || "None"}</div>
      ${isAdmin() ? `
        <form class="inline-form" data-form="member" data-project-id="${project.id}">
          <div class="field">
            <label>Add member</label>
            <select name="userId" ${availableUsers.length ? "" : "disabled"}>
              ${availableUsers.map((user) => `<option value="${user.id}">${escapeHtml(user.name)} (${escapeHtml(user.role)})</option>`).join("")}
            </select>
          </div>
          <button class="secondary" type="submit" ${availableUsers.length ? "" : "disabled"}>Add to project</button>
        </form>
      ` : ""}
    </article>
  `;
}

function renderTasks() {
  return `
    ${topbar("Tasks", isAdmin() ? "Assign, prioritize, and monitor work." : "Update the status of work assigned to you.", isAdmin() ? `<button class="primary" data-toggle="taskForm">+ Task</button>` : "")}
    ${isAdmin() ? taskForm() : ""}
    <div class="grid cards">
      ${store.data.tasks.length ? store.data.tasks.map(taskCard).join("") : `<div class="empty">No tasks yet.</div>`}
    </div>
  `;
}

function taskForm() {
  return `
    <section class="panel hidden" id="taskForm" style="margin-bottom:16px">
      <form class="form" data-form="task">
        <div class="field"><label>Title</label><input name="title" required /></div>
        <div class="field"><label>Description</label><textarea name="description"></textarea></div>
        <div class="field"><label>Project</label><select name="projectId" required>${store.data.projects.map((project) => `<option value="${project.id}">${escapeHtml(project.name)}</option>`).join("")}</select></div>
        <div class="field"><label>Assignee</label><select name="assigneeId" required>${store.data.users.map((user) => `<option value="${user.id}">${escapeHtml(user.name)}</option>`).join("")}</select></div>
        <div class="field"><label>Priority</label><select name="priority"><option>Medium</option><option>High</option><option>Low</option></select></div>
        <div class="field"><label>Due date</label><input type="date" name="dueDate" required /></div>
        <button class="primary" type="submit">Create task</button>
      </form>
    </section>
  `;
}

function taskCard(task) {
  const canUpdate = isAdmin() || task.assigneeId === store.user.id;
  return `
    <article class="item">
      <div class="item-row">
        <div>
          <h4>${escapeHtml(task.title)}</h4>
          <p>${escapeHtml(task.description || "No description")}</p>
        </div>
        <span class="status ${task.status}">${niceStatus(task.status)}</span>
      </div>
      <div class="meta">
        <span>${escapeHtml(task.project?.name || "Project")}</span>
        <span>Assigned to ${escapeHtml(task.assignee?.name || "Unassigned")}</span>
        <span>Due ${formatDate(task.dueDate)}</span>
        <span class="priority ${task.priority}">${escapeHtml(task.priority)}</span>
      </div>
      ${canUpdate ? `
        <div class="task-actions" data-task-id="${task.id}">
          <button class="secondary" data-status="todo">To do</button>
          <button class="secondary" data-status="in-progress">In progress</button>
          <button class="secondary" data-status="done">Done</button>
          ${isAdmin() ? `<button class="danger" data-delete="${task.id}">Delete</button>` : ""}
        </div>
      ` : ""}
    </article>
  `;
}

function renderTeam() {
  return `
    ${topbar("Team", "People who can be assigned to projects and tasks.")}
    <div class="grid cards">
      ${store.data.users.map((user) => `
        <article class="panel">
          <h3>${escapeHtml(user.name)}</h3>
          <p>${escapeHtml(user.email)}</p>
          <div class="meta"><span class="role-pill">${escapeHtml(user.role)}</span><span>Joined ${formatDate(user.createdAt.slice(0, 10))}</span></div>
        </article>
      `).join("")}
    </div>
  `;
}

function bindViewEvents() {
  document.querySelectorAll("[data-toggle]").forEach((button) => {
    button.addEventListener("click", () => document.querySelector(`#${button.dataset.toggle}`)?.classList.toggle("hidden"));
  });

  document.querySelectorAll("[data-form='project']").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      await submitJson("/api/projects", form);
    });
  });

  document.querySelectorAll("[data-form='member']").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      await submitJson(`/api/projects/${form.dataset.projectId}/members`, form);
    });
  });

  document.querySelectorAll("[data-form='task']").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      await submitJson("/api/tasks", form);
    });
  });

  document.querySelectorAll("[data-task-id] [data-status]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.closest("[data-task-id]").dataset.taskId;
      await api(`/api/tasks/${id}`, { method: "PUT", body: JSON.stringify({ status: button.dataset.status }) });
      await refresh();
    });
  });

  document.querySelectorAll("[data-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      await api(`/api/tasks/${button.dataset.delete}`, { method: "DELETE" });
      await refresh();
    });
  });
}

async function submitJson(path, form) {
  const body = Object.fromEntries(new FormData(form).entries());
  try {
    await api(path, { method: "POST", body: JSON.stringify(body) });
    form.reset();
    await refresh();
  } catch (error) {
    alert(error.message);
  }
}

async function refresh() {
  await loadData();
  renderApp();
}

async function boot() {
  if (!store.token) return renderAuth();
  try {
    const result = await api("/api/me");
    store.user = result.user;
    localStorage.setItem("ttm_user", JSON.stringify(result.user));
    await loadData();
    renderApp();
  } catch {
    clearSession();
    renderAuth();
  }
}

boot();
