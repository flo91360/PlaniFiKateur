# API de consultation des cartes

Le site servi par Node et l’API utilisent le même stockage SQLite. Les modifications de l’interface deviennent consultables après l’indication « Sauvegardé sur le serveur ». La copie HTML autonome conserve des données locales ; elle n’héberge pas d’API.

## Démarrer

Node.js **24** est requis (`node:sqlite`). Depuis le dépôt :

```sh
npm ci
npm run build
npm start
```

Par défaut, le site et l’API écoutent uniquement sur `127.0.0.1:3000`. Ce mode de développement fonctionne sans clé. `npm run dev` propose la même API avec Vite et le rechargement de l’interface.

La base est conservée dans `.data/planifikateur.sqlite`. À sa création, elle reçoit les projets de démonstration en développement ; en production (`NODE_ENV=production`), elle commence vide. `PLANIFIKATEUR_DEMO=1` ou `0` impose l’un ou l’autre ; une base existante n’est jamais modifiée. `PLANIFIKATEUR_DB_PATH` permet de choisir un autre fichier. Les sauvegardes cohérentes sont automatiques et téléchargeables depuis le site ; voir [la procédure de sauvegarde et restauration](backups.md). Ne pas copier ou remplacer à la main une base ouverte. Le stockage n’est pas commité dans Git.

## Accès des agents

Pour un accès réseau, configurer dans les paramètres sécurisés de l’hébergement deux clés longues (au moins 32 caractères, refusées au démarrage sinon depuis la v0.1.120 ; par exemple `openssl rand -hex 32`), aléatoires et différentes :

- `PLANIFIKATEUR_OWNER_TOKEN` : initialisation du premier compte administrateur, utilisée une seule fois dans l’interface.
- `PLANIFIKATEUR_READ_TOKEN` : accès des agents à l’API, **lecture seule sur tous les projets**.

Ne pas inclure leurs valeurs dans le code, une URL ou un fichier HTML. Les fournir aux processus via les variables d’environnement. Un agent transmet sa clé dans `Authorization: Bearer …`. L’interface utilise une session personnelle HttpOnly qui expire après 12 heures et persiste après un redémarrage du serveur. Voir [les comptes individuels](accounts.md). Les tentatives de connexion sont limitées à 20 par minute et par adresse.

`PLANIFIKATEUR_HOST=0.0.0.0` permet une écoute réseau ; `PORT` choisit le port. Le serveur refuse cette exposition ou `NODE_ENV=production` sans les deux clés. Pour un déploiement, prévoir un volume persistant pour SQLite et un reverse proxy HTTPS qui conserve l’en-tête Host. Définir `PLANIFIKATEUR_PUBLIC_ORIGIN=https://votre-domaine` pour marquer le cookie de session Secure. Aucun domaine ou hébergement public n’est créé par ces commandes. L’API n’active pas de CORS : l’interface et l’API doivent partager la même origine ; les agents serveur peuvent utiliser HTTPS directement.

Un administrateur invite les membres ; chacun se connecte avec son e-mail et son mot de passe. Chaque membre a sur chaque projet un rôle (lecture, contribution ou responsable), ou n’y a pas accès : voir [les droits par projet](accounts.md#droits-par-projet--v0127). Les routes de l’interface et la consultation avec une session n’exposent que les projets visibles par le compte ; un projet masqué répond 404, un rôle insuffisant 403 (`project_forbidden`).

## Routes GET

| Route | Réponse |
| --- | --- |
| `/api/v1/projects` | Projets et nombres de listes/cartes |
| `/api/v1/projects/{projectId}` | Informations d’un projet |
| `/api/v1/projects/{projectId}/lists` | Listes et nombre de cartes de chaque liste |
| `/api/v1/projects/{projectId}/cards` | Cartes du projet, filtrées et paginées |
| `/api/v1/projects/{projectId}/cards/{cardId}` | Carte complète appartenant au projet indiqué |
| `/api/v1/cards?projectId={projectId}` | Cartes du projet obligatoire, filtrées et paginées |
| `/api/v1/cards/{cardId}?projectId={projectId}` | Carte complète avec projet obligatoire |

Depuis la v0.1.63, les cartes consultées listent leurs pièces jointes sans leur contenu (`id`, `name`, `type`, `size`) : il se télécharge par `GET /api/v1/projects/{projectId}/cards/{cardId}/attachments/{attachmentId}`. Les routes de collection de cartes acceptent `listId`, `status`, `q`, `archived`, `limit` (1 à 200, défaut 50) et `offset` (défaut 0). Depuis la v0.1.62, les cartes archivées en sont exclues par défaut ; `archived=true` ne renvoie qu’elles et `archived=all` les mêle aux autres. Les routes `/cards` et `/cards/{cardId}` exigent désormais `projectId` : son absence renvoie 400 (`project_required`). Un projet inexistant ou une carte appartenant à un autre projet renvoie 404. Un paramètre `projectId` répété, vide ou contradictoire avec le chemin est refusé avec 400. `q` cherche dans le titre, la description et les étiquettes, sans distinction de casse. Un filtre de liste sans résultat renvoie une liste vide ; un projet inexistant renvoie 404.

Les statuts sont `draft`, `ready`, `progress`, `clarify`, `review`, `flo` (« À relire », relecture humaine ; anciennement « Flo regarde »), `done`. Une catégorie de liste et un statut sont indépendants.

```sh
# Développement local : configurer PLANIFIKATEUR_READ_TOKEN sur le serveur
# et dans le terminal qui effectue les requêtes
curl --header "Authorization: Bearer $PLANIFIKATEUR_READ_TOKEN" 'http://127.0.0.1:3000/api/v1/projects'
curl --header "Authorization: Bearer $PLANIFIKATEUR_READ_TOKEN" 'http://127.0.0.1:3000/api/v1/projects/planifikateur/cards?status=ready&limit=20'
curl --header "Authorization: Bearer $PLANIFIKATEUR_READ_TOKEN" 'http://127.0.0.1:3000/api/v1/projects/planifikateur/cards/c1'

# Avec une clé agent déjà injectée dans le processus
curl --header "Authorization: Bearer $PLANIFIKATEUR_READ_TOKEN" \
  'https://votre-domaine/api/v1/projects/planifikateur/cards?status=ready'
```

Pour rechercher « Amélioration menu principal », commencer par `GET /api/v1/projects`, identifier le projet voulu puis utiliser son **id**, pas son nom, dans `GET /api/v1/projects/{projectId}/cards?q=Am%C3%A9lioration%20menu%20principal`. La recherche renvoie une liste uniquement dans ce projet. Si plusieurs cartes correspondent dans ce même projet, choisir l’id de la carte voulue puis consulter `GET /api/v1/projects/{projectId}/cards/{cardId}` ; ne pas sélectionner automatiquement le premier résultat. Les noms de projets et titres de cartes ne sont pas des identifiants uniques.

Cette modification impose le projet aux anciennes requêtes de cartes : les clients doivent ajouter `projectId` ou passer aux routes imbriquées. La clé agent conserve l’accès en lecture à tous les projets ; cette sélection explicite évite les confusions, sans introduire de permissions par projet. Les routes internes de l’interface (`workspace`) restent réservées à la session personnelle.

Les réponses sont `{ "data": …, "meta": … }`. Une carte inclut `projectId`, `projectName`, `listId`, `listName`, `title`, `description`, `status`, `priority`, `tags`, `checklist` et `comments`. La pagination fournit `total`, `limit`, `offset` et `nextOffset` (null pour la dernière page). Toutes les réponses indiquent la `revision` du tableau : si elle change pendant un parcours paginé, recommencer la lecture pour obtenir une vue cohérente. Les données ne sont pas mises en cache.

```json
{
  "data": [],
  "meta": { "revision": 1, "total": 0, "limit": 50, "offset": 0, "nextOffset": null }
}
```

Quelques routes de l’interface, plus anciennes que cette convention, renvoient leur objet sans enveloppe `data` : `/api/v1/session`, `/api/v1/accounts/setup`, `/accounts/accept` et `/accounts/password`, `GET` et `PUT /api/v1/workspace`, `GET /api/v1/backups` (formats décrits dans `openapi.json`). Les nouvelles routes utilisent toutes `{ "data": … }`. Les erreurs renvoient `{ "error": { "code": "…", "message": "…" } }`, avec 400 pour un paramètre invalide, 401 pour un accès non autorisé et 404 pour une ressource absente. Les modifications de cartes via la clé agent sont refusées.

La spécification **OpenAPI 3.1** est servie à `/openapi.json` et conservée dans `public/openapi.json`. Elle décrit toutes les routes servies, y compris celles réservées à l’interface (session, comptes, `workspace`, historique, sauvegardes, paramètres du projet, suivi des cartes) et au worker. Les routes sont déclarées par domaine dans `server/routes/` ; `tests/openapi.test.js` lit cette table et échoue si une route servie manque dans la spécification, ou si la spécification décrit une route qui n’existe pas.

## Synchronisation de l’interface

Les routes `/api/v1/session` et `/api/v1/workspace` sont réservées à l’interface. GET session indique le compte connecté et si le premier compte administrateur doit être créé ; il n’établit pas de session anonyme. Avec un compte connecté, GET session renvoie aussi `preferences`, les préférences d’affichage de ce compte (voir ci-dessous). POST session reçoit `{ "email": "…", "password": "…" }` ; DELETE termine la session. GET workspace fournit les projets visibles par le compte, la révision et `access`, le rôle du compte sur chacun (`viewer`, `editor`, `manager`). Depuis la v0.1.34, les pièces jointes y figurent sans leur contenu (`id`, `name`, `type`, `size`) : il se télécharge par `GET /api/v1/projects/{projectId}/cards/{cardId}/attachments/{attachmentId}`, et `GET /api/v1/workspace?attachments=data` l’inclut pour l’export JSON. Une pièce jointe renvoyée sans `data` dans une modification garde le contenu enregistré sous son identifiant ; une pièce jointe nouvelle doit l’inclure. Depuis la v0.1.122, ce contenu ne change jamais sous le même identifiant : le serveur ne le relit ni ne le compare plus à chaque modification (seules les métadonnées le sont), et un contenu différent envoyé pour une pièce jointe existante est refusé (400 `invalid_workspace`) ; remplacer un fichier revient à joindre une nouvelle pièce jointe.

### Apparence personnelle

`GET /api/v1/accounts/preferences` renvoie `{ "data": { "accent": "foret" } }`, la couleur dominante choisie par le compte connecté. `PUT /api/v1/accounts/preferences` reçoit `{ "accent": "prune" }` et renvoie les préférences enregistrées ; `"accent": null` ou `"foret"` rétablit la couleur par défaut du site. Seules les couleurs de la palette sont acceptées : `foret` (par défaut), `ocean`, `prune`, `framboise`, `cuivre`, `ardoise` (liste et teintes dans `src/lib/accents.js`). Toute autre valeur répond 400 `invalid_preferences`.

Ces routes exigent une session personnelle de la même origine (401 sinon, 403 pour une autre origine) ; une clé de lecture ou d’agent est refusée. Le choix est enregistré dans le compte sur le serveur : il suit l’utilisateur sur tous ses appareils et navigateurs, et n’est jamais renvoyé aux autres comptes (ni dans `GET /api/v1/users`). La suppression d’un compte efface ses préférences.

L’interface enregistre ses changements avec `PATCH /api/v1/workspace` et `{ "changes": [...] }` : seulement ce qui a changé depuis sa dernière lecture (voir [Modifier le tableau](#modifier-le-tableau)). Le serveur l’applique sur son état courant, sans révision à fournir. Deux navigateurs qui modifient des projets, des cartes ou des champs différents ne sont donc plus en conflit ; pour un même champ, la dernière écriture l’emporte. La réponse contient le tableau à jour, qui apporte aussi les changements des autres sessions. `PUT /api/v1/workspace` remplace tout le tableau : réservé aux administrateurs, il exige l’en-tête `If-Match: "révision"` et renvoie 409 si le tableau a changé depuis.

Une sauvegarde refusée (statut piloté par une exécution IA, contenu invalide) ou en échec réseau laisse les modifications en mémoire. L’interface permet de les exporter, de relancer l’envoi ou de recharger explicitement le serveur. Les limites de contenu sont documentées dans `src/lib/workspace.js` ; une requête ne peut dépasser 4 Mo.

## Modifier le tableau

Toutes ces routes exigent une **session personnelle** de la même origine ; une clé de lecture ou d’agent reçoit 401. Modifier des cartes, des listes ou des commentaires demande le rôle Contribution ; placer une carte au statut `ready`, modifier la demande d’une carte déjà `ready`, modifier ou supprimer le projet demande le rôle Responsable (sinon 403 `project_forbidden`, pour tout le lot). Seul l’auteur d’un commentaire le modifie ; son auteur ou un responsable le supprime (sinon 403 `comment_forbidden`). Une modification qui vise un projet masqué est traitée comme un élément inexistant. Les auteurs, créateurs et dates sont attribués par le serveur, et chaque changement apparaît dans l’historique ; les champs `downloads`, `readme` et `changelog` d’une carte envoyée sont ignorés. Une suppression effective de projet, liste ou carte est précédée d’une sauvegarde de sécurité, après le contrôle des droits. Le créateur d’un projet en devient responsable ; l’identifiant d’un projet supprimé ne peut pas être réutilisé (409 `project_deleted`). `project.order` ne range que les projets que la session peut modifier. Voir [les règles complémentaires](accounts.md#règles-complémentaires--v0131).

`GET /api/v1/projects/{projectId}/members` décrit les droits du projet : `memberRole` (rôle des membres non nommés, `none` pour masquer le projet) et, pour chaque compte actif, son rôle effectif et son rôle nommé. `PUT` sur la même route, réservé aux responsables, reçoit `{ memberRole?, members?: { identifiantDuCompte: rôle | null } }` ; `null` rend le membre à la règle commune. Un administrateur est toujours responsable.

| Route | Usage |
| --- | --- |
| `PATCH /api/v1/workspace` | Lot de modifications fines, appliqué en une transaction ; réponse `{ "data": { projects, revision, updatedAt, skipped, rejected? } }`, pièces jointes sans contenu |
| `POST /api/v1/projects` | `{ name, description?, emoji?, color?, lists? }` ; trois listes par défaut, les listes « Discussion » et « À tester » et les cartes Infos ; réponse 201 |
| `PATCH /api/v1/projects/{projectId}` | `{ name?, description?, emoji?, color? }` |
| `DELETE /api/v1/projects/{projectId}` | Supprime le projet, ses listes et ses cartes |
| `POST /api/v1/projects/{projectId}/lists` | `{ name, color? }` (`green`, `purple`, `orange`) ; réponse 201 |
| `PATCH /api/v1/projects/{projectId}/lists/{listId}` | `{ name?, color? }` |
| `DELETE /api/v1/projects/{projectId}/lists/{listId}` | Liste vide uniquement, sinon 409 (`change_not_empty`) |
| `POST /api/v1/projects/{projectId}/cards` | `{ listId, title, description?, status?, priority?, aiEffort?, dueDate?, assigneeId?, archived?, tags?, checklist?, attachments? }` ; réponse 201. Dans la liste Discussion, le statut `ready` devient `draft` : ces cartes ne sont jamais confiées à l’agent |
| `PATCH /api/v1/projects/{projectId}/cards/{cardId}` | Mêmes champs, tous facultatifs ; seuls les champs envoyés changent |
| `DELETE /api/v1/projects/{projectId}/cards/{cardId}` | Supprime la carte, ses commentaires et ses pièces jointes |
| `POST /api/v1/projects/{projectId}/cards/{cardId}/comments` | `{ text }` ; réponse 201 avec le commentaire signé par le serveur |
| `GET /api/v1/projects/{projectId}/cards/{cardId}/attachments/{attachmentId}` | Contenu d’une pièce jointe (lecteur du projet) : images PNG, JPEG, GIF et WebP affichées en ligne, autres fichiers téléchargés en `application/octet-stream` avec `Content-Security-Policy: sandbox` |
| `GET /api/v1/projects/{projectId}/documents/{document}` | README (`readme`) ou `CHANGELOG.md` (`changelog`) de la branche par défaut du dépôt associé (lecteur du projet), lu avec `PLANIFIKATEUR_GITHUB_TOKEN` et présenté en page HTML mise en forme (Markdown converti par `server/markdown.js`, HTML brut échappé, CSP stricte, thème clair ou sombre repris du cookie `planifikateur_theme` posé par l’interface, sinon celui du système) : un dépôt privé reste lisible sans compte GitHub ; 404 (`document_not_found`, `repository_missing`), 502 (`document_unavailable`) si GitHub ne le fournit pas |
| `GET /api/v1/projects/{projectId}/releases/{tag}/files/{file}` | Exécutable d’une Release GitHub du dépôt associé (lecteur du projet) : redirection 302 vers l’adresse signée et temporaire fournie par GitHub, obtenue avec `PLANIFIKATEUR_GITHUB_TOKEN` (dépôt privé possible) ; 404 (`release_file_not_found`) pour un fichier absent du changelog du projet, 502 (`release_unavailable`) si GitHub ne le fournit pas |

Les routes par élément répondent 404 (`change_missing`) quand l’élément n’existe pas et 400 pour un champ inconnu ou un contenu invalide. Les cartes renvoyées ont la même forme qu’en consultation (projet et nom de liste). Modifier la demande d’une carte (titre, description, étiquettes, critères, pièces jointes ou effort) annule son exécution IA en cours ; changer le statut d’une carte prise en charge renvoie 409 (`managed_status`).

Dans `PATCH /api/v1/workspace`, chaque modification a un `type` :

| Type | Champs |
| --- | --- |
| `project.create`, `project.update`, `project.delete` | `project` (complet), ou `projectId` et `fields` (`name`, `description`, `emoji`, `color`) |
| `list.create`, `list.update`, `list.delete` | `projectId` puis `list`, ou `listId` et `fields` (`name`, `color`) |
| `card.create`, `card.update`, `card.delete` | `projectId` puis `card`, ou `cardId` et `fields` (`listId`, `title`, `description`, `status`, `priority`, `aiEffort`, `dueDate`, `assigneeId`, `archived`, `tags`, `checklist`, `attachments`) |
| `comment.create`, `comment.update`, `comment.delete` | `projectId`, `cardId` puis `comment` (`id`, `text`), ou `commentId` et `text` |
| `project.order`, `list.order`, `card.order` | `projectIds`, ou `projectId` et `listIds` / `cardIds` |
| `checklist.create`, `checklist.update`, `checklist.delete` | `projectId`, `cardId` puis `item` (`id`, `text`, `done`), ou `itemId` et `fields` (`text`, `done`) |
| `attachment.create`, `attachment.delete` | `projectId`, `cardId` puis `attachment` (`id`, `name`, `type`, `size`, `data`), ou `attachmentId` |
| `tag.add`, `tag.remove` | `projectId`, `cardId` et `tag` |

Dans `fields`, `null` retire un champ facultatif (`aiEffort`, `dueDate`, `assigneeId`, `archived`). Une carte peut porter une échéance `dueDate` (AAAA-MM-JJ), un responsable `assigneeId` (compte actif qui voit le projet, sinon 400 `invalid_assignee`) et `archived: true` : une carte archivée quitte le tableau et la file de l’agent ; elle ne peut pas être archivée pendant qu’une exécution IA la traite (409 `managed_status`), ni confiée à l’agent (409 `archived_card`). Un ordre ne déplace que les éléments cités : ceux ajoutés entre-temps par une autre session gardent leur place. Une modification dont la cible a disparu (carte supprimée ailleurs, par exemple), qui recrée un élément existant ou qui supprime une liste encore utilisée est ignorée et listée dans `skipped` avec son `index` et sa raison (`missing`, `exists`, `not_empty`). Le lot entier est refusé (400) si une modification est mal formée ou si le tableau obtenu est invalide (403 ou 409 pour un refus de droits ou de statut). Avec `"partial": true`, les modifications acceptées sont enregistrées et les autres listées dans `rejected` (`index`, `type`, `code`, `message`) : c’est ce qu’envoie l’interface, qui retire alors de la page les modifications refusées et l’explique dans un message, sans bloquer les enregistrements suivants. Un lot compte au plus 1 000 modifications (413 `too_many_changes`) ; l’interface découpe les siens. En mode `partial`, le serveur isole les modifications refusées en coupant le lot en deux, en au plus 50 tentatives : au-delà, les modifications restantes figurent dans `rejected` avec le code `not_attempted`, sans avoir été tentées, et l’interface les renvoie. Au-delà de 200 tentatives de ce type par minute et par compte, la route répond 429 (`too_many_refusals`). Les critères, pièces jointes et étiquettes se modifient élément par élément (`checklist.*`, `attachment.*`, `tag.*`) : deux sessions qui cochent des critères différents de la même carte gardent toutes deux leur coche. Les remplacer en entier par `card.update` reste possible ; l’interface ne le fait que lorsqu’elle en change l’ordre. Le module `src/lib/workspace-changes.js` calcule ces modifications (`diffWorkspace`) et les applique (`applyChanges`).

## Récupérer des projets locaux

Dans la nouvelle copie autonome, ouvrir le bouton d’information puis « Exporter les projets (JSON) ». Dans le site connecté, utiliser « Importer des projets ». L’import ajoute les projets avec de nouveaux identifiants sans remplacer ceux du serveur. Vérifier l’indication de sauvegarde avant de fermer la page.

Les anciennes copies HTML restent indépendantes : les projets de votre navigateur ne sont pas accessibles à l’agent tant qu’ils n’ont pas été importés sur le serveur. La nouvelle copie ne peut pas récupérer les données d’une ancienne copie si le navigateur isole le stockage par fichier.

## Actualisation et sauvegardes

`GET /api/v1/workspace` accepte `If-None-Match: "révision"` et renvoie **304 sans corps** si la révision est inchangée. L’authentification du compte est vérifiée même pour cette réponse.

Depuis la v0.1.35, les échanges se font projet par projet :

- `GET /api/v1/workspace?projects=a,b` ne renvoie que ces projets (ceux que le compte voit), avec la révision et `access` complet.
- Un événement `workspace` dont `fromRevision` est la révision connue du navigateur ne fait relire que les projets de `projectIds` ; sinon (événement manqué, liste des projets changée), tout le tableau est relu.
- Un changement dans un projet masqué n’est pas annoncé aux comptes qui ne le voient pas.
- `PATCH /api/v1/workspace` avec `"scope": "changed"` ne renvoie que les projets visés par le lot (`projectIds`, et `fromRevision`, la révision lue au départ) ; tout le tableau quand le lot crée, supprime ou réordonne des projets. L’interface fusionne ces projets dans son état et relit tout le tableau si d’autres écritures ont eu lieu entre-temps.
- « À traiter », le suivi des cartes et l’abonnement d’une carte sont relus sur les événements qui les concernent, plus à chaque frappe.

Les réponses JSON de plus d’1 Ko sont compressées (brotli ou gzip, selon `Accept-Encoding`), comme les fichiers de l’interface, précompressés à la compilation ; le flux d’événements ne l’est jamais.

Le site reste à jour grâce au flux **`GET /api/v1/events`** (Server-Sent Events, session personnelle) :

| Événement | Données | Envoyé |
| --- | --- | --- |
| `ready` | `{ revision }` | À la connexion et à chaque reconnexion |
| `workspace` | `{ revision, fromRevision?, projectIds? }` | Après chaque enregistrement du tableau, par une personne, l’agent ou GitHub ; `projectIds` cite les projets modifiés que le compte voit (absent si la liste des projets elle-même a changé) |
| `work` | `{ projectId, cardId, executionId, state }` | Après chaque étape d’une exécution IA |
| `subscriptions` | `{ projectId, cardId }` | Après un changement de suivi d’une carte |
| `notifications` | `{}` | Au compte destinataire, quand une notification arrive ou qu’il les marque comme lues |

Un événement n’est envoyé qu’après la validation de l’écriture et ne contient que des identifiants, une révision et un état : l’interface relit ensuite les données par les routes habituelles. Le serveur envoie un commentaire toutes les 25 secondes pour garder la connexion ouverte et ferme le flux quand la session n’est plus valide ; le navigateur se reconnecte seul. Il accepte 200 flux au total et 10 par compte (`429 too_many_streams` au-delà). Tant que le flux est connecté, le site ne relit le tableau qu’une fois par minute par sécurité ; sans flux (proxy qui le bloque, coupure), il revient à une vérification toutes les 5 secondes et au retour sur l’onglet. Un onglet masqué depuis une minute ferme son flux et ne fait plus aucune lecture périodique, pour que le serveur puisse se mettre en veille (Railway) ; le retour sur l’onglet rouvre le flux et relit les données. Dans les deux cas, il n’envoie pas de nouvelle écriture pour les données reçues. Les lectures sont suspendues pendant une fenêtre d’édition, un déplacement ou une sauvegarde ; une réponse arrivée pendant une saisie ou après une nouvelle sauvegarde est ignorée. Les modifications locales sont fusionnées par le serveur au moment de l’enregistrement. Un problème réseau d’actualisation est affiché sans remplacer le tableau, puis réessayé automatiquement. La copie HTML hors ligne n’effectue aucune actualisation serveur.

Les routes suivantes nécessitent une **session administrateur**, vérifient l’origine et refusent la clé agent :

| Route | Usage |
| --- | --- |
| `GET /api/v1/backups` | Copies disponibles, erreur éventuelle, intervalle et rétention |
| `POST /api/v1/backups` | Créer une copie, réponse 201 avec `data.name` |
| `GET /api/v1/backups/{filename}` | Télécharger une copie SQLite existante |

Depuis la v0.1.88, la clé `PLANIFIKATEUR_BACKUP_TOKEN` (en-tête `Authorization: Bearer`) permet aussi au serveur de la copie quotidienne hors du site de lister et télécharger les copies (`GET` uniquement), puis de confirmer celle qu’il conserve avec `POST /api/v1/backups/offsite` `{ "name": "planifikateur-….sqlite" }` (réponse `{ "data": { name, createdAt, at } }`, 401 `backup_key_required` sans cette clé, 400 `invalid_backup` pour un nom qui n’est pas celui d’une copie régulière). `GET /api/v1/backups` indique la dernière confirmation dans `offsite` (`null` sinon). Voir [backups.md](backups.md#copie-quotidienne-sur-le-vps-aws).

Les sauvegardes ne sont jamais servies comme fichiers publics. Une suppression de projet, liste ou carte est précédée d’une sauvegarde, sauf si la dernière copie de moins de 24 heures contient déjà ces éléments inchangés (voir [backups.md](backups.md)) ; si elle échoue, l’écriture renvoie 503 (`backup_failed`) et laisse les données intactes. La restauration est une commande d’administration décrite dans [backups.md](backups.md), sans route publique de restauration.

Les cartes incluent `createdBy`, `createdAt`, `updatedBy`, `updatedAt` et les commentaires `authorId`. Les identités sont attribuées par le serveur et restent nulles pour les créateurs inconnus d’avant la migration. Les routes de comptes et d’historique sont décrites dans [accounts.md](accounts.md). Aucun mot de passe, e-mail de compte ou secret de session n’est retourné par les routes de cartes.

## Licences du logiciel d’un projet

Depuis la v0.1.101, un responsable crée dans **Paramètres du projet → Licences** une clé par
personne autorisée à lancer l’exécutable livré par le dépôt du projet. Le logiciel l’échange contre
un jeton signé qu’il vérifie hors ligne avec la clé publique du serveur ; il le renouvelle en silence
et s’arrête si le jeton n’est plus renouvelé (licence désactivée, supprimée ou arrivée à sa date de
fin) au plus tard 30 jours après le dernier renouvellement.

| Route | Rôle |
| --- | --- |
| `GET /api/v1/projects/{projectId}/licenses` | Licences du projet (responsables) : nom, 4 derniers caractères de la clé, postes utilisés et autorisés, date de fin, état |
| `POST /api/v1/projects/{projectId}/licenses` | `{ name, maxMachines?, offer?, maxProfiles?, cabinet?, expiresOn? }` (2 postes, formule complète, enfants sans limite et aucune fin par défaut ; `offer` vaut `famille`, `cabinet` ou `etablissement`, `maxProfiles` de 1 à 100) ; réponse 201 avec `key`, affichée une seule fois : seule son empreinte est gardée |
| `PATCH /api/v1/projects/{projectId}/licenses/{licenseId}` | `{ name?, maxMachines?, offer?, maxProfiles?, cabinet?, expiresOn?, revoked?, resetMachines? }` : désactiver ou réactiver, prolonger un abonnement, libérer les postes |
| `DELETE /api/v1/projects/{projectId}/licenses/{licenseId}` | Supprime la licence et ses postes |
| `POST /api/v1/licenses/activate` | Public, 30 essais par minute et par adresse. `{ key, product, machine }` : `product` est le dépôt GitHub du projet, `machine` l’empreinte SHA-256 (64 caractères hexadécimaux) du poste. Réponse `{ token, product, license, name, offer, maxProfiles, cabinet, machine, iat, exp, expiresOn }` (formule, nombre d’enfants et cabinet aussi inscrits dans le jeton signé) ; erreurs `license_invalid` (404), `license_revoked` ou `license_expired` (403), `license_machines` (409) |
| `GET /api/v1/licenses/public-key` | Public. `{ algorithm: "Ed25519", publicKey }` (SPKI PEM) à intégrer au logiciel |
| `POST /api/v1/bug-reports` | Public, 20 envois par minute et par adresse. `{ token, id, description, kind?, crash?, version?, screen?, system?, journal?, screenshot?, reportedAt? }` envoyé par le bouton « bug » du logiciel (`kind` : `bug` par défaut, `idea`, `opinion` ou `survey` pour le questionnaire de fin d’essai, avec `answers` : `[{ question, answer, score? }]` ; `crash` : proposé après un plantage). Chaque nouveau retour est notifié (cloche et téléphone) aux responsables du projet (`bug_report.received`) : `token` est le jeton de licence du poste (même expiré, la licence doit exister), `id` l’identifiant choisi par le logiciel (un renvoi de sa file d’attente répond 200 sans doublon), `screenshot` une URL `data:` PNG ou JPEG d’1 Mo au plus. Réponse 201 `{ id, duplicate }` ; erreurs `invalid_bug_report` (400), `bug_report_unauthorized` (401) |
| `GET /api/v1/projects/{projectId}/bug-reports` | Retours du logiciel (responsables), les plus récents d’abord, sans les captures : `kind`, `crash`, titulaire de la licence, version, écran, système, description, journal, `hasScreenshot`, `handled`, `card` (carte tirée du retour, `{ id, title, status }` ou `null`). Un retour dont la carte est livrée passe à « traité » à la lecture suivante. 500 au plus par projet, les plus anciens partent |
| `PATCH /api/v1/projects/{projectId}/bug-reports/{reportId}` | `{ handled }` : marquer comme traité ou rouvrir |
| `POST /api/v1/projects/{projectId}/bug-reports/{reportId}/card` | Crée une carte en brouillon dans Améliorations (ou la première liste de travail) : titre « Bug/Plantage/Idée/Avis : … », texte du retour cité comme un témoignage à vérifier, version, écran et système, journal (`journal.txt`) et capture en pièces jointes, étiquette « Retour du logiciel », priorité haute pour un plantage ; le nom de la licence n’est pas recopié. Réponse 201 `{ report, card, list }`. Erreurs `bug_report_card_exists` (409, une carte existe encore), `bug_report_not_actionable` (400, questionnaire), `no_target_list` (409) |
| `DELETE /api/v1/projects/{projectId}/bug-reports/{reportId}` | Supprime le signalement |
| `GET /api/v1/projects/{projectId}/bug-reports/{reportId}/screenshot` | `{ screenshot }` (URL `data:`) ; `screenshot_missing` (404) sans capture |

Les retours (problèmes, idées, avis, questionnaires) se lisent dans la page **Retours du logiciel** du projet, ouverte par le bouton du même nom en tête du tableau (`#/projets/<id>/retours`, et `#/projets/<id>/retours/<reportId>` pour le détail d’un retour, adresse aussi ouverte par la notification) : la liste se filtre par état, type et texte, avec la moyenne des notes des questionnaires. Ils ne contiennent rien
sur les enfants (ni prénom, ni résultats) : seulement ce que l’adulte écrit, l’écran en cours, la
version, le journal technique et, si l’adulte l’a choisie, une capture d’écran.

Le jeton vaut `base64url(JSON).base64url(signature Ed25519 du premier segment)`. `exp` (ms) est
la fin du bail hors ligne : 30 jours, ou la date de fin de la licence si elle est plus proche. La
clé privée est créée au premier besoin et gardée dans la base, comme les clés Web Push : une base
restaurée garde les mêmes licences, une base neuve invaliderait les logiciels déjà livrés.
L’adresse du site est en revanche écrite dans le logiciel : après un changement d’hébergement,
publier une version qui pointe vers la nouvelle adresse avant d’arrêter l’ancienne
([bascule vers le VPS](vps.md#7-repointer-les-logiciels-sous-licence)).

## Reformulation des descriptions

Avec une session personnelle, `POST /api/v1/projects/{projectId}/refine` reçoit
`{ "description": "…", "title": "…", "listId": "…", "exchanges": [{ "question": "…", "answer": "…" }] }`
et renvoie `{ "data": { "prompt": "…", "questions": ["…"], "model": "…", "sources": ["README", "CLAUDE.md"] } }`. Seule
`description` est obligatoire (20 000 caractères au plus). Le serveur transmet la
description, le titre et le contexte du projet (nom, présentation, dépôt GitHub,
liste) à Claude Code, par le SDK Claude Agent et l’abonnement du propriétaire.
Quand un dépôt est associé, le serveur y ajoute le README et `CLAUDE.md` (ou
`AGENTS.md` à défaut) de la branche cible, lus par l’API GitHub avec
`PLANIFIKATEUR_GITHUB_TOKEN` s’il est défini, tronqués à 12 000 caractères chacun
et conservés tant que la branche reste sur le même commit (vérification au plus
une fois par minute). `sources` liste les fichiers transmis ; un dépôt
inaccessible n’empêche pas la reformulation, qui se fait alors sans eux.
Claude Code s’exécute sans aucun outil, dans un dossier temporaire vide, sans
charger de réglages ni conserver de session : il ne réalise rien et ne modifie
rien. Il reformule la demande pour l’agent, signale les points ambigus
« À préciser » et pose au plus six questions. `exchanges` transmet les réponses
aux questions précédentes ; les questions sans réponse sont ignorées. La route
n’enregistre rien : la carte change uniquement si la personne remplace elle-même
sa description.

Variables du serveur du site, jamais transmises au navigateur :

| Variable | Rôle |
| --- | --- |
| `CLAUDE_CODE_OAUTH_TOKEN` | Jeton d’abonnement créé avec `claude setup-token`. Sans lui, la route répond 503 (`ai_not_configured`). C’est la seule variable transmise au processus Claude Code avec `PATH`, la langue et le proxy éventuel. |
| `PLANIFIKATEUR_REFINE_MODEL` | Facultatif : modèle imposé ; sinon, modèle par défaut de l’abonnement. |

Erreurs : 400 (`invalid_refinement`), 429 au-delà de dix reformulations par minute
et par compte (`too_many_refinements`) ou quand la limite de l’abonnement est
atteinte (`ai_quota`), 502 pour un jeton refusé ou expiré (`ai_unauthorized`), un
modèle indisponible (`ai_rejected`) ou une réponse inexploitable, 503 si Claude est
saturé (`ai_busy`), 504 au-delà de deux minutes (`ai_timeout`).

Depuis une carte de la liste Discussion, `POST /api/v1/projects/{projectId}/cards/{cardId}/implementation`
(corps vide, rôle éditeur au moins) crée la carte d’implémentation et répond 201 avec
`{ "data": { "card": { "id": "…", "title": "…", "listId": "…", "status": "ready" }, "list": "Améliorations", "attachments": 1, "deleted": "…", "model": "…", "sources": ["README"] } }`.
Le serveur lit la carte enregistrée : son titre, sa question et ses commentaires
(personnes et agent, sans les messages du site), avec le même contexte de projet
et de dépôt que la reformulation. Claude Code, toujours sans outil, résume ce que
les personnes ont demandé ou validé en une demande d’implémentation structurée,
signale « À préciser » les points restés ouverts et propose un titre (celui de la
carte Discussion à défaut). Au-delà de 60 000 caractères, les commentaires les
plus anciens sont omis. La carte est créée dans la liste « Améliorations » (sinon
la première liste hors Discussion, « À tester » et Infos), avec la demande pour
description, une copie des pièces jointes, la priorité, l’effort et les étiquettes
de la discussion. Créée par un responsable, elle est « Prête à démarrer » et
l’agent la prend en charge sans autre étape ; créée par un éditeur, elle reste en
brouillon. La carte Discussion est supprimée dans la même transaction (`deleted`
donne son identifiant) et l’interface ouvre la nouvelle carte à sa place. Dans l’interface, c’est le bouton « Créer la carte d’implémentation »
sous la discussion. Erreurs : 400 pour une carte hors Discussion
(`not_discussion`) ou une discussion vide (`empty_discussion`), 404
(`card_not_found`), 409 sans liste de destination (`no_target_list`), puis les
mêmes erreurs IA que la reformulation (`summary_invalid` pour une réponse
inexploitable) ; la limite de dix appels par minute est commune aux deux routes.

Le suivi personnel des cartes utilise les routes de souscription documentées dans [Comptes individuels](accounts.md#suivre-une-carte), avec une session et un projet explicite.

## Travail des agents

La consultation reste disponible avec la clé de lecture. Les transitions de travail utilisent une identité d’agent distincte, limitée aux projets autorisés, et des réservations exclusives. Voir [le parcours et le contrat API](agents.md). La validation des résultats exige toujours une session humaine.

Avec une session personnelle, `GET /api/v1/attention` alimente la boîte « À traiter » : les exécutions de tous les projets qui attendent une personne (`projectId`, `projectName`, `cardId`, `cardTitle`, `executionId`, `state` parmi `waiting` et `review`, `message` limité à 500 caractères, `since`), de la plus récente à la plus ancienne. Une clé d’agent ou de lecture reçoit 401.

Depuis la v0.1.90, `GET /api/v1/worker-activity` (session personnelle) alimente l’indicateur du worker dans la barre du haut : `worker` donne le dernier contact (`lastSeenAt`) et la révision annoncée (`revision`, ou `null`) de l’agent actif vu le plus récemment, ou vaut `null` si aucun ne s’est manifesté ; `executions` liste, de la plus ancienne à la plus récente, les cartes des projets visibles en attente de l’agent (`ready`, dans l’ordre de prise en charge), en cours de réalisation (`running`) ou en tests GitHub (`merging`), avec `projectId`, `projectName`, `cardId`, `cardTitle`, `state` et `since`. Une clé d’agent ou de lecture reçoit 401.

Depuis la v0.1.92, les notifications Web Push d’un appareil se règlent avec une session personnelle : `GET /api/v1/push` donne la clé publique VAPID du serveur (`{ data: { publicKey } }`, à passer en `applicationServerKey`) ; `PUT /api/v1/push/subscription` enregistre l’abonnement du navigateur (`PushSubscription.toJSON()` : `endpoint` d’un service de notification connu, `keys.p256dh` et `keys.auth`), sinon 400 `invalid_subscription` ; `DELETE /api/v1/push/subscription` avec `{ endpoint }` le retire. `POST /api/v1/push/test` avec `{ endpoint }` envoie une notification de test à cet appareil et renvoie `{ data: { delivered, status, reason, service, subscribed } }` : statut HTTP et raison du refus du service de notification (Apple : `BadJwtToken`…), `subscribed: false` si l’abonnement expiré a été oublié ; 404 `subscription_not_found` si le serveur ne connaît pas cet appareil. Voir [les comptes](accounts.md#sur-lappareil-web-push--v0192).

`GET /api/v1/projects/{projectId}/work-status` (session d’un compte qui voit le projet) alimente les badges du tableau : pour chaque carte ayant une exécution en cours, `{ state, checks }`, où `checks` est le dernier résultat des tests GitHub. L’interface la relit à chaque événement `work` du projet.

Chaque projet et chaque carte ouverte ont leur adresse dans l’interface : `#/projets/{projectId}` et `#/projets/{projectId}/cartes/{cardId}`. Elle se garde au rechargement, se partage, et le retour arrière ferme la carte.

Les livraisons GitHub utilisent le mode `delivery: "github"` et l’état `merging`. Voir [la fusion automatique et les webhooks](github.md).
