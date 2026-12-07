import { httpError } from '../http.js';
import { markdownPage, themeFromCookie } from '../markdown.js';
import { bugReportCard } from '../store/bug-reports.js';
import { implementationList } from '../../src/lib/discussion-list.js';
import { createId } from '../../src/lib/id.js';

// Exécutables des Releases GitHub du dépôt associé, réservés aux comptes qui voient le projet.
export function releaseRoutes({ store, config, guards }) {
  return [
    // README et CHANGELOG.md du dépôt associé, lus par le serveur avec son jeton : l’ergothérapeute
    // ou tout autre compte du projet les consulte sans accès GitHub au dépôt privé.
    {
      path: '/api/v1/projects/:projectId/documents/:document',
      guard: guards.project,
      methods: {
        async GET(ctx) {
          const { projectId, document } = ctx.params;
          if (!['readme', 'changelog'].includes(document))
            throw httpError(404, 'document_not_found', 'Document inconnu : readme ou changelog.');
          const repository = store.workflows.githubProject(projectId);
          if (!repository)
            throw httpError(404, 'repository_missing', 'Associez un dépôt GitHub au projet pour lire ce document.');
          let text = null;
          try {
            text = await config.releaseDownloads?.document(repository, document);
          } catch {}
          if (text === null || text === undefined)
            throw httpError(
              502,
              'document_unavailable',
              'GitHub ne fournit pas ce document pour le moment. Réessayez dans quelques minutes.',
            );
          // Page mise en forme (titres, listes, liens) plutôt que le Markdown brut.
          const body = Buffer.from(
            markdownPage({
              title: document === 'readme' ? 'Mode d’emploi' : 'Changelog',
              subtitle: repository.split('/').pop(),
              markdown: text,
              theme: themeFromCookie(ctx.req.headers.cookie),
            }),
            'utf8',
          );
          ctx.res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Length': body.length,
            'Content-Security-Policy':
              "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation",
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'private, no-store',
          });
          ctx.res.end(body);
        },
      },
    },
    {
      path: '/api/v1/projects/:projectId/releases/:tag/files/:file',
      guard: guards.project,
      methods: {
        async GET(ctx) {
          const { projectId, tag, file } = ctx.params;
          const release = store.releaseFile(projectId, tag, file);
          if (!release) throw httpError(404, 'release_file_not_found', 'Exécutable inexistant dans cette version.');
          let location = null;
          try {
            location = await config.releaseDownloads?.link(release.repository, release.tag, release.name);
          } catch {}
          if (!location)
            throw httpError(
              502,
              'release_unavailable',
              'GitHub ne fournit pas ce fichier pour le moment. Réessayez dans quelques minutes.',
            );
          ctx.res.writeHead(302, { Location: location, 'Cache-Control': 'private, no-store' });
          ctx.res.end();
        },
      },
    },
  ];
}

// Licences du logiciel livré par le projet : gestion par les responsables, activation publique
// par le logiciel (clé + empreinte de la machine) et clé publique de vérification des jetons.
export function licenseRoutes({ store, auth, guards }) {
  const manager = ctx => {
    guards.project(ctx);
    store.requireProject(ctx.user, ctx.params.projectId, 'manager');
  };
  return [
    {
      path: '/api/v1/projects/:projectId/licenses',
      guard: manager,
      methods: {
        GET: ctx => ctx.send(200, { data: store.licenses(ctx.params.projectId) }),
        async POST(ctx) {
          ctx.send(201, { data: store.createLicense(ctx.params.projectId, await ctx.body()) });
        },
      },
    },
    {
      path: '/api/v1/projects/:projectId/licenses/:licenseId',
      guard: manager,
      methods: {
        async PATCH(ctx) {
          const { projectId, licenseId } = ctx.params;
          ctx.send(200, { data: store.updateLicense(projectId, licenseId, await ctx.body()) });
        },
        DELETE(ctx) {
          store.deleteLicense(ctx.params.projectId, ctx.params.licenseId);
          ctx.send(200, { data: { id: ctx.params.licenseId, deleted: true } });
        },
      },
    },
    {
      path: '/api/v1/licenses/activate',
      methods: {
        async POST(ctx) {
          auth.licenseLimit(ctx.req);
          ctx.send(200, { data: store.activateLicense(await ctx.body()) });
        },
      },
    },
    // Bugs signalés par le logiciel (jeton de licence dans le corps) et leur lecture par les
    // responsables du projet.
    {
      path: '/api/v1/bug-reports',
      methods: {
        async POST(ctx) {
          auth.bugReportLimit(ctx.req);
          const received = store.receiveBugReport(await ctx.body());
          ctx.send(received.duplicate ? 200 : 201, { data: received });
        },
      },
    },
    {
      path: '/api/v1/projects/:projectId/bug-reports',
      guard: manager,
      methods: {
        GET: ctx => ctx.send(200, { data: store.bugReports(ctx.params.projectId) }),
      },
    },
    {
      path: '/api/v1/projects/:projectId/bug-reports/:reportId',
      guard: manager,
      methods: {
        async PATCH(ctx) {
          const { projectId, reportId } = ctx.params;
          ctx.send(200, { data: store.updateBugReport(projectId, reportId, await ctx.body()) });
        },
        DELETE(ctx) {
          store.deleteBugReport(ctx.params.projectId, ctx.params.reportId);
          ctx.send(200, { data: { id: ctx.params.reportId, deleted: true } });
        },
      },
    },
    {
      // Carte tirée d’un retour : brouillon dans Améliorations (ou la première liste de travail),
      // reliée au retour, qui passe à « traité » quand la carte est livrée.
      path: '/api/v1/projects/:projectId/bug-reports/:reportId/card',
      guard: manager,
      methods: {
        POST(ctx) {
          const { projectId, reportId } = ctx.params;
          const report = store.bugReportSource(projectId, reportId);
          const [project] = store.readFor(ctx.user, { attachmentData: false, projectIds: [projectId] }).projects;
          const list = project && implementationList(project);
          if (!list) throw httpError(409, 'no_target_list', 'Ce projet n’a aucune liste où créer la carte.');
          const card = bugReportCard(report, { id: createId(), listId: list.id, newId: createId });
          store.change([{ type: 'card.create', projectId, card }], ctx.user, { strict: true, attachmentData: false });
          ctx.send(201, {
            data: {
              report: store.linkBugReportCard(projectId, reportId, card.id),
              card: { id: card.id, title: card.title, listId: list.id, status: card.status },
              list: list.name,
            },
          });
        },
      },
    },
    {
      path: '/api/v1/projects/:projectId/bug-reports/:reportId/screenshot',
      guard: manager,
      methods: {
        GET: ctx =>
          ctx.send(200, { data: { screenshot: store.bugReportScreenshot(ctx.params.projectId, ctx.params.reportId) } }),
      },
    },
    {
      path: '/api/v1/licenses/public-key',
      methods: {
        GET: ctx => ctx.send(200, { data: { algorithm: 'Ed25519', publicKey: store.licensePublicKey() } }),
      },
    },
  ];
}
