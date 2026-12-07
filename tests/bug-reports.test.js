import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../server/store.js';
import { createAppServer } from '../server/index.js';
import { MAX_REPORTS } from '../server/store/bug-reports.js';
import { seedAccount, loginRequest } from './helpers/accounts.mjs';

const machine = 'a'.repeat(64),
  product = 'flo91360/defilordi';

async function fixture(t) {
  const store = createStore(':memory:');
  const admin = seedAccount(store);
  const [project, second] = store.read().projects;
  store.workflows.configureGithub(project.id, 'flo91360/DefilOrdi', admin);
  store.workflows.configureGithub(second.id, 'flo91360/funkart', admin);
  const server = createAppServer({ store, config: {} });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    store.close();
  });
  const cookie = (await loginRequest(base)).headers.get('set-cookie').split(';')[0];
  const call = async (method, path, data, session = cookie) => {
    const response = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: { ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    return { status: response.status, body: await response.json() };
  };
  const { key, id } = (await call('POST', `/projects/${project.id}/licenses`, { name: 'Cabinet Dupont' })).body.data;
  const { token } = store.activateLicense({ key, machine, product });
  return { store, admin, project, second, call, token, licenseId: id };
}

const report = (token, extra = {}) => ({
  token,
  id: 'rapport-0001',
  description: 'Le jeu se fige après la troisième phrase.',
  version: '0.8.66',
  screen: 'Dactylo',
  system: 'Windows 10.0.22631',
  journal: 'TypeError: x is undefined',
  reportedAt: '2026-11-27T10:00:00.000Z',
  ...extra,
});

test('the software reports a bug with its licence token and the managers read it in the project', async t => {
  const { project, second, call, token, licenseId } = await fixture(t);
  const sent = await call('POST', '/bug-reports', report(token), '');
  assert.equal(sent.status, 201);
  assert.equal(sent.body.data.duplicate, false);
  // Renvoyé par la file d’attente : gardé une seule fois.
  const again = await call('POST', '/bug-reports', report(token), '');
  assert.equal(again.status, 200);
  assert.equal(again.body.data.id, sent.body.data.id);

  assert.equal((await call('GET', `/projects/${project.id}/bug-reports`, undefined, '')).status, 401);
  const listed = (await call('GET', `/projects/${project.id}/bug-reports`)).body.data;
  assert.equal(listed.length, 1);
  assert.deepEqual(
    {
      licenseId: listed[0].licenseId,
      licenseName: listed[0].licenseName,
      screen: listed[0].screen,
      hasScreenshot: listed[0].hasScreenshot,
      handled: listed[0].handled,
    },
    { licenseId, licenseName: 'Cabinet Dupont', screen: 'Dactylo', hasScreenshot: false, handled: false },
  );
  assert.deepEqual((await call('GET', `/projects/${second.id}/bug-reports`)).body.data, []);

  const id = listed[0].id;
  const handled = await call('PATCH', `/projects/${project.id}/bug-reports/${id}`, { handled: true });
  assert.equal(handled.body.data.handled, true);
  assert.equal((await call('PATCH', `/projects/${second.id}/bug-reports/${id}`, { handled: true })).status, 404);
  assert.equal(
    (await call('GET', `/projects/${project.id}/bug-reports/${id}/screenshot`)).body.error.code,
    'screenshot_missing',
  );
  assert.equal((await call('DELETE', `/projects/${project.id}/bug-reports/${id}`)).status, 200);
  assert.deepEqual((await call('GET', `/projects/${project.id}/bug-reports`)).body.data, []);
});

test('a bug report needs a genuine licence token, a description and a real image', async t => {
  const { project, call, token } = await fixture(t);
  assert.equal((await call('POST', '/bug-reports', report(undefined), '')).status, 401);
  const [body, signature] = token.split('.');
  const forged = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), license: 'autre' })).toString('base64url')}.${signature}`;
  assert.equal((await call('POST', '/bug-reports', report(forged), '')).body.error.code, 'bug_report_unauthorized');
  assert.equal((await call('POST', '/bug-reports', report(token, { description: '  ' }), '')).status, 400);
  assert.equal((await call('POST', '/bug-reports', report(token, { screenshot: 'javascript:1' }), '')).status, 400);
  const image = 'data:image/png;base64,iVBORw0KGgo=';
  const sent = await call('POST', '/bug-reports', report(token, { id: 'rapport-0002', screenshot: image }), '');
  assert.equal(sent.status, 201);
  const shot = await call('GET', `/projects/${project.id}/bug-reports/${sent.body.data.id}/screenshot`);
  assert.equal(shot.body.data.screenshot, image);
});

test('a project keeps its most recent bug reports only', async t => {
  const { store, project, token } = await fixture(t);
  const start = Date.parse('2026-11-01T00:00:00Z');
  for (let index = 0; index <= MAX_REPORTS; index++)
    store.receiveBugReport(report(token, { id: `rapport-${String(index).padStart(4, '0')}` }), start + index * 1000);
  const kept = store.bugReports(project.id);
  assert.equal(kept.length, MAX_REPORTS);
  assert.equal(kept.at(-1).receivedAt, new Date(start + 1000).toISOString());
});

test('an idea or an opinion is kept with its kind and every new report notifies the project managers', async t => {
  const { store, admin, project, call, token } = await fixture(t);
  const sent = await call('POST', '/bug-reports', report(token, { id: 'idee-0001', kind: 'idea' }), '');
  assert.equal(sent.status, 201);
  const crash = await call('POST', '/bug-reports', report(token, { id: 'plantage-01', crash: true }), '');
  assert.equal(crash.status, 201);
  assert.equal((await call('POST', '/bug-reports', report(token, { id: 'autre-0001', kind: 'note' }), '')).status, 400);
  // Renvoi de la file d’attente : pas de seconde notification.
  await call('POST', '/bug-reports', report(token, { id: 'idee-0001', kind: 'idea' }), '');

  const listed = store.bugReports(project.id);
  assert.deepEqual(listed.map(item => `${item.kind}:${item.crash}`).sort(), ['bug:true', 'idea:false']);
  const notified = store.notifications(admin).items.filter(item => item.action === 'bug_report.received');
  assert.equal(notified.length, 2);
  const idea = notified.find(item => item.details.title === 'Nouvelle idée');
  assert.ok(notified.some(item => item.details.title === 'Plantage signalé'));
  assert.match(idea.details.text, /^Cabinet Dupont : Le jeu se fige/);
  // La notification mène au détail du retour, dans la page des retours du projet.
  assert.equal(idea.details.reportId, sent.body.data.id);
  assert.equal(idea.projectId, project.id);
});

test('a filled-in survey keeps its answers and the managers read the average of the scores', async t => {
  const { store, project, call, token } = await fixture(t);
  const answers = [
    { question: 'Satisfaction générale', answer: '4 / 5', score: 4 },
    { question: 'Ce qui vous a plu', answer: 'Les jeux de souris.' },
  ];
  const sent = await call(
    'POST',
    '/bug-reports',
    report(token, { id: 'questionnaire', kind: 'survey', description: 'Questionnaire de fin d’essai', answers }),
    '',
  );
  assert.equal(sent.status, 201);
  assert.deepEqual(store.bugReports(project.id)[0].answers, answers);
  const bad = report(token, {
    id: 'questionnaire-2',
    kind: 'survey',
    answers: [{ question: 'Note', answer: '9', score: 11 }],
  });
  assert.equal((await call('POST', '/bug-reports', bad, '')).status, 400);
});

test('a manager turns a report into a draft card that marks the report handled once delivered', async t => {
  const { store, admin, project, second, call, token } = await fixture(t);
  const image = 'data:image/png;base64,iVBORw0KGgo=';
  const sent = await call(
    'POST',
    '/bug-reports',
    report(token, { crash: true, screenshot: image, description: 'Le jeu se fige.\nAprès la phrase 3.' }),
    '',
  );
  const id = sent.body.data.id;
  const path = `/projects/${project.id}/bug-reports/${id}/card`;
  assert.equal((await call('POST', path, undefined, '')).status, 401);
  assert.equal((await call('POST', `/projects/${second.id}/bug-reports/${id}/card`)).status, 404);

  const created = await call('POST', path);
  assert.equal(created.status, 201);
  const { card, report: linked } = created.body.data;
  assert.equal(card.status, 'draft');
  assert.equal(card.title, 'Plantage : Le jeu se fige.');
  assert.deepEqual(linked.card, { id: card.id, title: card.title, status: 'draft' });
  assert.equal(linked.handled, false);

  const saved = store
    .read()
    .projects.find(item => item.id === project.id)
    .cards.find(item => item.id === card.id);
  assert.equal(saved.priority, 'high');
  assert.deepEqual(saved.tags, ['Retour du logiciel']);
  assert.match(saved.description, /> Le jeu se fige\.\n> Après la phrase 3\./);
  assert.match(saved.description, /Version du logiciel : 0\.8\.66/);
  assert.doesNotMatch(saved.description, /Cabinet Dupont/);
  assert.deepEqual(
    saved.attachments.map(file => [file.name, file.type]),
    [
      ['journal.txt', 'text/plain'],
      ['capture.png', 'image/png'],
    ],
  );
  assert.equal(
    Buffer.from(saved.attachments[0].data, 'base64').toString(),
    'Windows 10.0.22631\n\nTypeError: x is undefined',
  );

  // Une seule carte par retour.
  assert.equal((await call('POST', path)).body.error.code, 'bug_report_card_exists');

  // Livrée, la carte fait passer le retour à « traité ».
  store.change(
    [{ type: 'card.update', projectId: project.id, cardId: card.id, fields: { status: 'done' } }],
    { ...admin, kind: 'agent' },
    { strict: true },
  );
  const [listed] = (await call('GET', `/projects/${project.id}/bug-reports`)).body.data;
  assert.equal(listed.handled, true);
  assert.equal(listed.card.status, 'done');
  // Rouvert ensuite à la main, il le reste.
  await call('PATCH', `/projects/${project.id}/bug-reports/${id}`, { handled: false });
  assert.equal((await call('GET', `/projects/${project.id}/bug-reports`)).body.data[0].handled, false);

  // Carte supprimée : le retour peut en recevoir une nouvelle.
  store.change([{ type: 'card.delete', projectId: project.id, cardId: card.id }], admin, { strict: true });
  assert.equal((await call('GET', `/projects/${project.id}/bug-reports`)).body.data[0].card, null);
  assert.equal((await call('POST', path)).status, 201);
});

test('a survey does not become a card', async t => {
  const { project, call, token } = await fixture(t);
  const sent = await call(
    'POST',
    '/bug-reports',
    report(token, { kind: 'survey', answers: [{ question: 'Note', answer: '8', score: 8 }] }),
    '',
  );
  const created = await call('POST', `/projects/${project.id}/bug-reports/${sent.body.data.id}/card`);
  assert.equal(created.body.error.code, 'bug_report_not_actionable');
});
