Team Task Manager

Full-stack web application for creating projects, managing project teams, assigning tasks, tracking task status, and viewing dashboard progress with role-based access control.

Live URL
Replace this after Railway deployment:
https://your-railway-app.up.railway.app

GitHub Repository
Replace this after pushing to GitHub:
https://github.com/your-username/team-task-manager

Features
- Signup and login with hashed passwords and signed bearer tokens.
- First registered user becomes Admin automatically.
- Admins can create projects, add members to projects, create tasks, assign work, and delete tasks.
- Members can view projects they belong to and update the status of assigned tasks.
- Dashboard shows project count, task totals, To do, In progress, Done, overdue work, and recent activity.
- REST API endpoints for authentication, users, projects, memberships, tasks, and dashboard data.
- File-backed NoSQL JSON database stored in data/db.json.
- Responsive frontend built with plain HTML, CSS, and JavaScript.

Tech Stack
- Backend: Node.js built-in HTTP server
- Frontend: HTML, CSS, JavaScript
- Database: JSON document database
- Auth: scrypt password hashing and signed bearer tokens
- Deployment target: Railway

Local Setup
1. Install Node.js 18 or newer.
2. Open a terminal in the project folder.
3. Run:
   npm start
4. Open:
   http://localhost:3000

Demo Login Flow
1. Signup with any name, email, and a password of at least 6 characters.
2. The first account is created as Admin.
3. Create a project.
4. Signup or create another user from a different browser/session.
5. As Admin, add that user to the project.
6. Create a task, assign it to the project member, and set a due date.
7. Login as the Member and update the task status.

REST API Summary
- POST /api/auth/signup
- POST /api/auth/login
- GET /api/me
- GET /api/users
- GET /api/projects
- POST /api/projects
- PUT /api/projects/:id
- POST /api/projects/:id/members
- DELETE /api/projects/:id/members/:userId
- GET /api/tasks
- POST /api/tasks
- PUT /api/tasks/:id
- DELETE /api/tasks/:id
- GET /api/dashboard

Railway Deployment
1. Push this project to GitHub.
2. Create a new Railway project.
3. Choose "Deploy from GitHub repo".
4. Select the repository.
5. Add environment variable:
   APP_SECRET=replace-with-a-long-random-secret
6. Railway will run:
   npm start
7. After deployment, copy the generated Railway URL into the Live URL field above.

Important Notes
- data/db.json is created automatically the first time the app runs.
- On many hosted platforms, file-backed data can reset when a container is redeployed. For a production app, move the data layer to PostgreSQL or MongoDB. For this assignment, the implementation satisfies the required REST API, database, validations, relationships, and RBAC behavior in a simple deployable form.
