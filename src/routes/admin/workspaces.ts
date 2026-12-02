import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { sidebar, adminStyles, themeScript, footer, scripts } from './shared';
import { WorkspaceService } from '../../services/workspace';

const workspacesRouter = new Hono<{ Bindings: Env }>();

function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Create workspace page
workspacesRouter.get('/new', async (c) => {
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  const userRole = currentUser?.role;
  const error = c.req.query('error');
  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Workspaces - W-ID</title>
      ${themeScript}
      <style>
        ${adminStyles}
        .type-cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: 1rem; margin-bottom: 1.5rem; }
        .type-card { 
          background: var(--bg-primary); 
          border: 2px solid var(--border-color); 
          border-radius: 12px; 
          padding: 1.5rem; 
          cursor: pointer; 
          transition: all 0.2s; 
          text-align: center;
        }
        .type-card:hover { border-color: var(--purple-accent); }
        .type-card.selected { border-color: var(--purple-accent); background: rgba(124,58,237,0.13); }
        .type-card input { display: none; }
        .type-icon { font-size: 2.5rem; margin-bottom: 0.5rem; }
        .type-name { font-weight: 600; font-size: 1.1rem; color: var(--text-primary); }
        .type-desc { font-size: 0.85rem; color: var(--text-secondary); margin-top: 0.25rem; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/workspaces/new', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>➕ Create New Workspace</h1>
            <a href="/admin" class="btn btn-secondary">← Back</a>
          </div>

          ${error === 'slug_exists' ? '<div class="alert alert-error">A workspace with this slug already exists. Please choose a different name.</div>' : ''}
          ${error === 'invalid' ? '<div class="alert alert-error">Please fill in all required fields.</div>' : ''}

          <div class="card">
            <form method="POST" action="/admin/workspaces/new">
              <h3 style="margin-bottom:1rem;color:var(--text-primary);">Workspace Type</h3>
              <div class="type-cards">
                <label class="type-card" id="type-personal">
                  <input type="radio" name="type" value="personal" checked>
                  <div class="type-icon">👤</div>
                  <div class="type-name">Personal</div>
                  <div class="type-desc">For individual projects and personal use</div>
                </label>
                <label class="type-card" id="type-team">
                  <input type="radio" name="type" value="team">
                  <div class="type-icon">🏢</div>
                  <div class="type-name">Team</div>
                  <div class="type-desc">Collaborate with your team members</div>
                </label>
              </div>

              <div class="form-group">
                <label>Workspace Name *</label>
                <input type="text" name="name" placeholder="My Workspace" required>
              </div>

              <div class="form-group">
                <label>URL Slug (will be auto-generated if empty)</label>
                <input type="text" name="slug" placeholder="my-workspace" pattern="[a-z0-9-]+">
                <small style="color:var(--text-secondary);">Only lowercase letters, numbers, and hyphens</small>
              </div>

              <button type="submit" class="btn btn-primary" style="width:100%;padding:0.875rem;font-size:1rem;">
                🚀 Create Workspace
              </button>
            </form>
          </div>
          ${footer}
        </main>
      </div>
      ${scripts}
      <script>
        document.querySelectorAll('.type-card').forEach(card => {
          card.addEventListener('click', () => {
            document.querySelectorAll('.type-card').forEach(c => c.classList.remove('selected'));
            card.classList.add('selected');
          });
        });
        document.querySelector('input[name="type"]:checked').closest('.type-card').classList.add('selected');
      </script>
    </body>
    </html>
  `);
});

// Create workspace POST handler
workspacesRouter.post('/new', async (c) => {
  const currentUser = c.get('currentUser' as never) as { id: string };
  const db = createDb(c.env.DB);
  const workspaceService = new WorkspaceService(db);
  const body = await c.req.parseBody();

  const name = (body.name as string || '').trim();
  let slug = normalizeSlug(body.slug as string || '');
  const type = body.type as string || 'personal';

  if (!name) {
    return c.redirect('/admin/workspaces/new?error=invalid');
  }

  // Generate slug if empty
  if (!slug) {
    slug = normalizeSlug(name);
  }

  try {
    if (type === 'team') {
      await workspaceService.createTeamWorkspace(currentUser.id, name, slug);
    } else {
      // For personal, just create a team with personal semantics
      await workspaceService.createTeamWorkspace(currentUser.id, name, slug);
    }
    return c.redirect('/admin?created=1');
  } catch (err) {
    // Likely slug collision
    return c.redirect('/admin/workspaces/new?error=slug_exists');
  }
});

export { workspacesRouter };
