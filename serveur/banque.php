<?php
/*
 * banque.php : banque de quiz de l'association (connecteur « autonome »)
 * ---------------------------------------------------------------------------
 * Un seul fichier à déposer à côté de index.html, sur un hébergement PHP (7.4 ou plus, extension zip).
 * Interface décrite dans serveur/BANQUE-INTERFACE.md. Activation dans config/asso.js :
 *     bank: { url: 'banque.php', name: 'Banque du club' }
 * Installation : ouvrir banque.php?action=install dans le navigateur et créer le compte administrateur.
 * Gestion des comptes : banque.php?action=admin
 *
 * Les quiz et les comptes sont rangés dans un dossier HORS du site public (DATA_DIR ci-dessous) :
 * personne ne peut les télécharger directement. Le site doit être en HTTPS.
 * ---------------------------------------------------------------------------
 * Licence AGPL-3.0 (voir LICENSE)
 */
declare(strict_types=1);

// ------------------------------------------------------------------ Réglages
// Dossier des données : par défaut, à côté du dossier du site (donc pas accessible depuis le web).
// Exemple : site dans /home/asso/www/quiz/ → données dans /home/asso/www/qpa-banque-donnees/
// Mettre un chemin absolu si besoin, par ex. '/home/asso/qpa-banque-donnees'.
const DATA_DIR = __DIR__ . '/../qpa-banque-donnees';
const BANK_NAME = 'Banque du club';
const MAX_BYTES = 30 * 1024 * 1024;           // Taille maximale d'un quiz envoyé
const MAX_UNZIPPED = 120 * 1024 * 1024;       // Taille décompressée maximale (protection « bombe zip »)
const MAX_ENTRIES = 3000;                     // Nombre maximal de fichiers dans un zip
const TRASH_DAYS = 30;                        // Durée de conservation dans la corbeille
const LOGIN_MAX_FAILS = 5;                    // Échecs de connexion permis…
const LOGIN_WINDOW = 15 * 60;                 // …sur cette durée (secondes)
const SESSION_HOURS = 12;
const ALLOWED_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp3', 'ogg', 'm4a', 'wav', 'mp4', 'webm'];
const API_VERSION = 1;

// ------------------------------------------------------------------ Outils
function out(array $data, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function fail(string $error, string $message, int $code): void { out(['ok' => false, 'error' => $error, 'message' => $message], $code); }

function data_path(string $name): string { return rtrim(DATA_DIR, '/\\') . '/' . $name; }

function ensure_dirs(): void {
    foreach (['', 'quiz', 'corbeille'] as $d) {
        $p = data_path($d);
        if (!is_dir($p) && !@mkdir($p, 0750, true)) fail('server', "Impossible de créer le dossier des données ($d). Vérifiez DATA_DIR et les droits d'écriture.", 500);
    }
    // Au cas où le dossier serait quand même dans le site : rien n'est servi
    $ht = data_path('.htaccess');
    if (!file_exists($ht)) @file_put_contents($ht, "Require all denied\nDeny from all\n");
}

// Lecture / écriture JSON avec verrou (deux personnes peuvent écrire en même temps)
function read_json(string $name, $default) {
    $p = data_path($name);
    if (!file_exists($p)) return $default;
    $fh = fopen($p, 'r');
    if (!$fh) return $default;
    flock($fh, LOCK_SH);
    $raw = stream_get_contents($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    $v = json_decode((string)$raw, true);
    return is_array($v) ? $v : $default;
}
function write_json(string $name, $value): void {
    $p = data_path($name);
    $tmp = $p . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (@file_put_contents($tmp, json_encode($value, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX) === false || !@rename($tmp, $p)) {
        @unlink($tmp);
        fail('server', "Écriture impossible dans le dossier des données (droits ?).", 500);
    }
}

function log_event(string $what): void {
    $user = $_SESSION['user'] ?? '-';
    @file_put_contents(data_path('journal.log'), gmdate('c') . "\t" . client_ip() . "\t" . $user . "\t" . $what . "\n", FILE_APPEND | LOCK_EX);
}

function client_ip(): string { return (string)($_SERVER['REMOTE_ADDR'] ?? '?'); }

function body_json(): array {
    $raw = file_get_contents('php://input');
    $v = json_decode((string)$raw, true);
    return is_array($v) ? $v : [];
}

function valid_name(string $n): bool { return (bool)preg_match('/^[A-Za-z0-9._-]{2,40}$/', $n); }
function valid_id(string $id): bool { return (bool)preg_match('/^[a-f0-9]{12}$/', $id); }

// ------------------------------------------------------------------ Session
function start_session(): void {
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    session_name('qpa_banque');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => dirname($_SERVER['SCRIPT_NAME'] ?? '/') ?: '/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
    if (!empty($_SESSION['until']) && $_SESSION['until'] < time()) { $_SESSION = []; session_regenerate_id(true); }
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(24));
}

function current_user(): ?array {
    if (empty($_SESSION['user'])) return null;
    $users = read_json('comptes.json', []);
    $u = $users[$_SESSION['user']] ?? null;
    if (!$u) { unset($_SESSION['user']); return null; }
    return ['name' => $_SESSION['user'], 'role' => $u['role']];
}

const RANK = ['reader' => 1, 'editor' => 2, 'admin' => 3];
function require_role(string $role): array {
    $u = current_user();
    if (!$u) fail('auth_required', 'Connectez-vous pour utiliser la banque.', 401);
    if ((RANK[$u['role']] ?? 0) < RANK[$role]) fail('forbidden', "Votre compte ne permet pas cette action.", 403);
    return $u;
}

function check_csrf(): void {
    $sent = (string)($_SERVER['HTTP_X_QPA_CSRF'] ?? ($_POST['csrf'] ?? ''));
    if ($sent === '' || !hash_equals((string)$_SESSION['csrf'], $sent)) fail('csrf', 'Session expirée : rechargez la page.', 403);
}

// ------------------------------------------------------------------ Limite des tentatives de connexion
function too_many_fails(): bool {
    $all = read_json('tentatives.json', []);
    $now = time();
    $mine = array_filter($all[client_ip()] ?? [], fn($t) => $t > $now - LOGIN_WINDOW);
    return count($mine) >= LOGIN_MAX_FAILS;
}
function note_fail(): void {
    $all = read_json('tentatives.json', []);
    $now = time();
    foreach ($all as $ip => $list) { $all[$ip] = array_values(array_filter($list, fn($t) => $t > $now - LOGIN_WINDOW)); if (!$all[$ip]) unset($all[$ip]); }
    $all[client_ip()][] = $now;
    write_json('tentatives.json', $all);
}

// ------------------------------------------------------------------ Quiz
function quiz_index(): array { return read_json('quiz.json', []); }

// Contrôle complet d'un zip envoyé ; renvoie les informations du quiz (titre, nombre de questions…)
function inspect_zip(string $file): array {
    if (!class_exists('ZipArchive')) fail('server', "L'extension PHP « zip » n'est pas installée sur ce serveur.", 500);
    $size = filesize($file);
    if ($size === false || $size > MAX_BYTES) fail('too_large', 'Fichier trop gros (maximum ' . round(MAX_BYTES / 1048576) . ' Mo).', 413);
    $zip = new ZipArchive();
    if ($zip->open($file) !== true) fail('invalid_quiz', "Ce fichier n'est pas un zip lisible.", 422);
    if ($zip->numFiles > MAX_ENTRIES) fail('invalid_quiz', 'Trop de fichiers dans le zip.', 422);
    $total = 0;
    $quizName = null;
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $st = $zip->statIndex($i);
        $name = (string)$st['name'];
        if ($name === '' || substr($name, -1) === '/') continue;   // dossier
        if (strpos($name, '..') !== false || $name[0] === '/' || $name[0] === '\\' || preg_match('/^[A-Za-z]:/', $name) || strpos($name, "\0") !== false) {
            fail('invalid_quiz', "Chemin de fichier refusé dans le zip : $name", 422);
        }
        $total += (int)$st['size'];
        if ($total > MAX_UNZIPPED) fail('invalid_quiz', 'Quiz trop volumineux une fois décompressé.', 422);
        $base = strtolower(basename($name));
        if ($base === 'quiz.json') {
            if ($quizName === null || substr_count($name, '/') < substr_count($quizName, '/')) $quizName = $name;
            continue;
        }
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        if (!in_array($ext, ALLOWED_EXT, true)) fail('invalid_quiz', "Fichier non autorisé dans le quiz : $name (seulement images, sons et vidéos).", 422);
    }
    if ($quizName === null) { $zip->close(); fail('invalid_quiz', 'Pas de quiz.json dans le zip.', 422); }
    $raw = $zip->getFromName($quizName);
    $zip->close();
    $raw = preg_replace('/^\xEF\xBB\xBF/', '', (string)$raw);
    $quiz = json_decode($raw, true);
    if (!is_array($quiz) || !isset($quiz['rounds']) || !is_array($quiz['rounds']) || !count($quiz['rounds'])) {
        fail('invalid_quiz', 'quiz.json illisible ou sans manche.', 422);
    }
    $meta = is_array($quiz['meta'] ?? null) ? $quiz['meta'] : [];
    $questions = 0;
    foreach ($quiz['rounds'] as $r) {
        if (!is_array($r)) continue;
        if (isset($r['themes']) && is_array($r['themes'])) { foreach ($r['themes'] as $t) $questions += is_array($t['questions'] ?? null) ? count($t['questions']) : 0; }
        else $questions += is_array($r['questions'] ?? null) ? count($r['questions']) : 0;
    }
    $str = fn($v, $n) => mb_substr(is_string($v) ? $v : '', 0, $n);
    return [
        'title' => $str($meta['title'] ?? '', 120) ?: 'Sans titre',
        'author' => $str($meta['author'] ?? '', 80),
        'description' => $str($meta['description'] ?? '', 300),
        'playMode' => ($meta['playMode'] ?? '') === 'solo' ? 'solo' : 'teams',
        'rounds' => count($quiz['rounds']),
        'questions' => $questions,
        'bytes' => (int)$size,
    ];
}

function public_entry(string $id, array $q): array {
    return ['id' => $id, 'file' => $id . '.quiz.zip', 'title' => $q['title'], 'author' => $q['author'], 'description' => $q['description'],
        'playMode' => $q['playMode'], 'rounds' => $q['rounds'], 'questions' => $q['questions']];
}

function send_zip(string $id, array $q): void {
    $p = data_path('quiz/' . $id . '.quiz.zip');
    if (!is_file($p)) fail('not_found', 'Fichier du quiz introuvable.', 404);
    $slug = trim(preg_replace('/[^a-z0-9]+/', '-', strtolower(iconv('UTF-8', 'ASCII//TRANSLIT', $q['title']) ?: 'quiz')), '-') ?: 'quiz';
    header('Content-Type: application/zip');
    header('Content-Length: ' . filesize($p));
    header('Content-Disposition: attachment; filename="' . $slug . '.quiz.zip"');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    readfile($p);
    exit;
}

function purge_trash(): void {
    $trash = read_json('corbeille.json', []);
    $changed = false;
    foreach ($trash as $id => $q) {
        if (($q['deletedAt'] ?? 0) < time() - TRASH_DAYS * 86400) {
            @unlink(data_path('corbeille/' . $id . '.quiz.zip'));
            unset($trash[$id]);
            $changed = true;
        }
    }
    if ($changed) write_json('corbeille.json', $trash);
}

// ------------------------------------------------------------------ Pages HTML (installation, comptes)
function page(string $title, string $body): void {
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    header("Content-Security-Policy: default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
    echo '<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        . '<title>' . htmlspecialchars($title) . '</title><style>body{font-family:system-ui,sans-serif;background:#191631;color:#fff;max-width:720px;margin:0 auto;padding:24px;line-height:1.5}'
        . 'h1{color:#FAF0C9}a{color:#FFDE3B}input,select,button{font:inherit;padding:8px 10px;border-radius:8px;border:1px solid #585C89;background:#24204a;color:#fff;margin:4px 0}'
        . 'button{background:#FFDE3B;color:#191631;font-weight:700;cursor:pointer;border:0}label{display:block;margin-top:10px}.err{color:#ff8a8a}.ok{color:#6ee7a0}'
        . 'table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:6px;border-bottom:1px solid #333}</style></head><body>'
        . $body . '</body></html>';
    exit;
}

function install_page(): void {
    $users = read_json('comptes.json', []);
    if ($users) page('Banque installée', '<h1>Banque déjà installée</h1><p>Un compte administrateur existe. Gérez les comptes depuis <a href="?action=admin">la page des comptes</a>.</p>');
    $msg = '';
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        check_csrf();
        $name = trim((string)($_POST['name'] ?? ''));
        $pass = (string)($_POST['password'] ?? '');
        if (!valid_name($name)) $msg = 'Nom : 2 à 40 caractères (lettres, chiffres, point, tiret).';
        elseif (mb_strlen($pass) < 10) $msg = 'Mot de passe : 10 caractères minimum.';
        elseif ($pass !== (string)($_POST['password2'] ?? '')) $msg = 'Les deux mots de passe sont différents.';
        else {
            write_json('comptes.json', [$name => ['hash' => password_hash($pass, PASSWORD_DEFAULT), 'role' => 'admin', 'created' => gmdate('c')]]);
            write_json('quiz.json', []);
            log_event("installation, admin $name");
            page('Banque installée', '<h1>C\'est prêt</h1><p class="ok">Compte administrateur « ' . htmlspecialchars($name) . ' » créé.</p>'
                . '<p>Ajoutez dans <code>config/asso.js</code> : <code>bank: { url: \'banque.php\', name: \'' . htmlspecialchars(BANK_NAME) . '\' }</code></p>'
                . '<p>Puis créez les comptes des animateurs depuis <a href="?action=admin">la page des comptes</a>.</p>');
        }
    }
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $checks = [
        ['HTTPS', $https],
        ['PHP ' . PHP_VERSION . ' (7.4 ou plus)', version_compare(PHP_VERSION, '7.4', '>=')],
        ['Extension zip', class_exists('ZipArchive')],
        ['Dossier des données accessible en écriture', is_writable(DATA_DIR)],
        ['Dossier des données hors du site public', strpos(realpath(DATA_DIR) ?: '', realpath(__DIR__) ?: '//') !== 0],
    ];
    $list = implode('', array_map(fn($c) => '<li class="' . ($c[1] ? 'ok' : 'err') . '">' . ($c[1] ? '✓ ' : '✗ ') . htmlspecialchars($c[0]) . '</li>', $checks));
    page('Installation de la banque', '<h1>Installation de la banque de quiz</h1><ul>' . $list . '</ul>'
        . ($msg ? '<p class="err">' . htmlspecialchars($msg) . '</p>' : '')
        . '<h2>Compte administrateur</h2><form method="post"><input type="hidden" name="csrf" value="' . htmlspecialchars($_SESSION['csrf']) . '">'
        . '<label>Nom <input name="name" required autocomplete="username"></label>'
        . '<label>Mot de passe (10 caractères minimum) <input name="password" type="password" required minlength="10" autocomplete="new-password"></label>'
        . '<label>Encore une fois <input name="password2" type="password" required minlength="10" autocomplete="new-password"></label>'
        . '<p><button type="submit">Créer le compte</button></p></form>');
}

function admin_page(): void {
    // Page de gestion : elle utilise la même interface JSON que le jeu
    $csrf = htmlspecialchars($_SESSION['csrf']);
    page('Comptes de la banque', <<<HTML
<h1>Comptes de la banque</h1>
<div id="login"><form id="f-login"><label>Nom <input name="user" required autocomplete="username"></label>
<label>Mot de passe <input name="password" type="password" required autocomplete="current-password"></label><p><button>Se connecter</button></p></form></div>
<div id="app" hidden><p id="me"></p>
<table><thead><tr><th>Nom</th><th>Rôle</th><th>Créé le</th><th></th></tr></thead><tbody id="list"></tbody></table>
<h2>Nouveau compte</h2><form id="f-new"><label>Nom <input name="name" required></label>
<label>Mot de passe (10 caractères minimum) <input name="password" type="password" required minlength="10" autocomplete="new-password"></label>
<label>Rôle <select name="role"><option value="reader">Lecteur (ouvre les quiz)</option><option value="editor">Éditeur (envoie et modifie)</option><option value="admin">Administrateur</option></select></label>
<p><button>Créer</button></p></form>
<h2>Changer mon mot de passe</h2><form id="f-pass"><label>Nouveau mot de passe <input name="password" type="password" required minlength="10" autocomplete="new-password"></label><p><button>Changer</button></p></form>
<p><button id="out" type="button">Se déconnecter</button></p></div>
<p id="msg" role="status"></p>
<script>
let csrf = "$csrf", me = null;
const msg = (t, ok) => { const m = document.getElementById('msg'); m.textContent = t; m.className = ok ? 'ok' : 'err'; };
async function call(action, body) {
  const r = await fetch('?action=' + action, body ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-QPA-CSRF': csrf }, body: JSON.stringify(body) } : { credentials: 'same-origin' });
  const j = await r.json(); if (j.csrf) csrf = j.csrf; if (!j.ok) throw new Error(j.message || j.error); return j;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function refresh() {
  const info = await call('info'); me = info.user;
  document.getElementById('login').hidden = !!me; document.getElementById('app').hidden = !me;
  if (!me) return;
  document.getElementById('me').textContent = 'Connecté : ' + me.name + ' (' + me.role + ')';
  if (me.role !== 'admin') { document.getElementById('list').innerHTML = '<tr><td colspan="4">Seul un administrateur gère les comptes.</td></tr>'; document.getElementById('f-new').hidden = true; return; }
  const { users } = await call('users');
  document.getElementById('list').innerHTML = users.map(u => '<tr><td>' + esc(u.name) + '</td><td>' + esc(u.role) + '</td><td>' + esc((u.created || '').slice(0, 10)) + '</td><td>' + (u.name === me.name ? '' : '<button type="button" data-del="' + esc(u.name) + '">Supprimer</button>') + '</td></tr>').join('');
}
document.getElementById('f-login').onsubmit = async e => { e.preventDefault(); const f = e.target; try { await call('login', { user: f.user.value, password: f.password.value }); f.reset(); msg('', true); refresh(); } catch (err) { msg(err.message); } };
document.getElementById('f-new').onsubmit = async e => { e.preventDefault(); const f = e.target; try { await call('user_create', { name: f.name.value, password: f.password.value, role: f.role.value }); f.reset(); msg('Compte créé.', true); refresh(); } catch (err) { msg(err.message); } };
document.getElementById('f-pass').onsubmit = async e => { e.preventDefault(); const f = e.target; try { await call('user_password', { name: me.name, password: f.password.value }); f.reset(); msg('Mot de passe changé.', true); } catch (err) { msg(err.message); } };
document.getElementById('list').onclick = async e => { const n = e.target.dataset.del; if (!n || !confirm('Supprimer le compte « ' + n + ' » ?')) return; try { await call('user_delete', { name: n }); refresh(); } catch (err) { msg(err.message); } };
document.getElementById('out').onclick = async () => { await call('logout', {}); refresh(); };
refresh().catch(err => msg(err.message));
</script>
HTML);
}

// ------------------------------------------------------------------ Routeur
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
ensure_dirs();
start_session();

$action = (string)($_GET['action'] ?? 'info');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$installed = (bool)read_json('comptes.json', []);

if ($action === 'install') install_page();
if ($action === 'admin') admin_page();
if ($method === 'POST') check_csrf();
if (!$installed && !in_array($action, ['info', 'catalog'], true)) fail('not_installed', "La banque n'est pas encore installée (banque.php?action=install).", 503);

switch ($action) {
    case 'info':
        out(['ok' => true, 'api' => API_VERSION, 'name' => BANK_NAME, 'connector' => 'autonome', 'installed' => $installed,
            'user' => current_user(), 'csrf' => $_SESSION['csrf'], 'limits' => ['maxBytes' => MAX_BYTES]]);

    case 'login':
        if ($method !== 'POST') fail('bad_request', 'POST attendu.', 400);
        if (too_many_fails()) fail('rate_limited', 'Trop de tentatives : réessayez dans 15 minutes.', 429);
        $b = body_json();
        $name = (string)($b['user'] ?? '');
        $users = read_json('comptes.json', []);
        $u = $users[$name] ?? null;
        // Même durée de calcul que le compte existe ou non
        $ok = password_verify((string)($b['password'] ?? ''), $u['hash'] ?? '$2y$10$abcdefghijklmnopqrstuuJ0vYwZ8tYq3H6m2bE7mHq8yR0sQe9a');
        if (!$u || !$ok) { note_fail(); log_event("échec de connexion ($name)"); fail('bad_credentials', 'Nom ou mot de passe incorrect.', 401); }
        if (password_needs_rehash($u['hash'], PASSWORD_DEFAULT)) { $users[$name]['hash'] = password_hash((string)$b['password'], PASSWORD_DEFAULT); write_json('comptes.json', $users); }
        session_regenerate_id(true);
        $_SESSION['user'] = $name;
        $_SESSION['until'] = time() + SESSION_HOURS * 3600;
        $_SESSION['csrf'] = bin2hex(random_bytes(24));
        log_event('connexion');
        out(['ok' => true, 'user' => ['name' => $name, 'role' => $u['role']], 'csrf' => $_SESSION['csrf']]);

    case 'logout':
        if ($method !== 'POST') fail('bad_request', 'POST attendu.', 400);
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(24));
        out(['ok' => true, 'csrf' => $_SESSION['csrf']]);

    case 'list':
        require_role('reader');
        purge_trash();
        $list = [];
        foreach (quiz_index() as $id => $q) $list[] = ['id' => $id] + $q;
        usort($list, fn($a, $b) => strcmp($b['updated'], $a['updated']));
        out(['ok' => true, 'quizzes' => $list]);

    case 'get':
        require_role('reader');
        $id = (string)($_GET['id'] ?? '');
        $idx = quiz_index();
        if (!valid_id($id) || !isset($idx[$id])) fail('not_found', 'Quiz introuvable.', 404);
        send_zip($id, $idx[$id]);

    case 'put':
        if ($method !== 'POST') fail('bad_request', 'POST attendu.', 400);
        $u = require_role('editor');
        if (empty($_FILES['file']) || ($_FILES['file']['error'] ?? 1) !== UPLOAD_ERR_OK) {
            $err = $_FILES['file']['error'] ?? null;
            if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) fail('too_large', 'Fichier trop gros pour ce serveur (upload_max_filesize).', 413);
            fail('bad_request', 'Aucun fichier reçu.', 400);
        }
        $tmp = $_FILES['file']['tmp_name'];
        $info = inspect_zip($tmp);
        $idx = quiz_index();
        $id = (string)($_POST['id'] ?? '');
        $replaced = $id !== '' && valid_id($id) && isset($idx[$id]);
        if (!$replaced) $id = bin2hex(random_bytes(6));
        if ($replaced) {
            // Version précédente gardée dans la corbeille
            @copy(data_path('quiz/' . $id . '.quiz.zip'), data_path('corbeille/' . $id . '-' . time() . '.quiz.zip'));
        }
        if (!move_uploaded_file($tmp, data_path('quiz/' . $id . '.quiz.zip'))) fail('server', "Écriture du quiz impossible (droits ?).", 500);
        $public = isset($_POST['public']) ? $_POST['public'] === '1' : ($replaced ? (bool)$idx[$id]['public'] : false);
        $idx[$id] = $info + ['public' => $public, 'updated' => gmdate('c'), 'updatedBy' => $u['name']];
        write_json('quiz.json', $idx);
        log_event(($replaced ? 'remplacé' : 'ajouté') . " $id « {$info['title']} »");
        out(['ok' => true, 'id' => $id, 'replaced' => $replaced]);

    case 'delete':
        require_role('editor');
        $id = (string)(body_json()['id'] ?? '');
        $idx = quiz_index();
        if (!valid_id($id) || !isset($idx[$id])) fail('not_found', 'Quiz introuvable.', 404);
        $trash = read_json('corbeille.json', []);
        $trash[$id] = $idx[$id] + ['deletedAt' => time(), 'deletedBy' => $_SESSION['user']];
        @rename(data_path('quiz/' . $id . '.quiz.zip'), data_path('corbeille/' . $id . '.quiz.zip'));
        unset($idx[$id]);
        write_json('quiz.json', $idx);
        write_json('corbeille.json', $trash);
        log_event("supprimé $id « {$trash[$id]['title']} »");
        out(['ok' => true]);

    case 'public':
        require_role('editor');
        $b = body_json();
        $id = (string)($b['id'] ?? '');
        $idx = quiz_index();
        if (!valid_id($id) || !isset($idx[$id])) fail('not_found', 'Quiz introuvable.', 404);
        $idx[$id]['public'] = !empty($b['public']);
        write_json('quiz.json', $idx);
        log_event(($idx[$id]['public'] ? 'rendu public' : 'rendu privé') . " $id");
        out(['ok' => true]);

    case 'catalog':
        $list = [];
        foreach (quiz_index() as $id => $q) if (!empty($q['public'])) $list[] = public_entry($id, $q);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: public, max-age=60');
        echo json_encode($list, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
        exit;

    case 'catalog_get':
        $id = (string)($_GET['id'] ?? '');
        $idx = quiz_index();
        if (!valid_id($id) || empty($idx[$id]['public'])) fail('not_found', 'Quiz introuvable.', 404);
        send_zip($id, $idx[$id]);

    case 'users':
        require_role('admin');
        $list = [];
        foreach (read_json('comptes.json', []) as $n => $u) $list[] = ['name' => $n, 'role' => $u['role'], 'created' => $u['created'] ?? ''];
        out(['ok' => true, 'users' => $list]);

    case 'user_create':
        require_role('admin');
        $b = body_json();
        $name = (string)($b['name'] ?? '');
        $role = (string)($b['role'] ?? 'reader');
        if (!valid_name($name)) fail('bad_request', 'Nom : 2 à 40 caractères (lettres, chiffres, point, tiret).', 400);
        if (!isset(RANK[$role])) fail('bad_request', 'Rôle inconnu.', 400);
        if (mb_strlen((string)($b['password'] ?? '')) < 10) fail('bad_request', 'Mot de passe : 10 caractères minimum.', 400);
        $users = read_json('comptes.json', []);
        if (isset($users[$name])) fail('conflict', 'Ce nom est déjà pris.', 409);
        $users[$name] = ['hash' => password_hash((string)$b['password'], PASSWORD_DEFAULT), 'role' => $role, 'created' => gmdate('c')];
        write_json('comptes.json', $users);
        log_event("compte créé $name ($role)");
        out(['ok' => true]);

    case 'user_password':
        $me = require_role('reader');
        $b = body_json();
        $name = (string)($b['name'] ?? $me['name']);
        if ($name !== $me['name'] && $me['role'] !== 'admin') fail('forbidden', 'Vous ne pouvez changer que votre mot de passe.', 403);
        if (mb_strlen((string)($b['password'] ?? '')) < 10) fail('bad_request', 'Mot de passe : 10 caractères minimum.', 400);
        $users = read_json('comptes.json', []);
        if (!isset($users[$name])) fail('not_found', 'Compte introuvable.', 404);
        $users[$name]['hash'] = password_hash((string)$b['password'], PASSWORD_DEFAULT);
        write_json('comptes.json', $users);
        log_event("mot de passe changé $name");
        out(['ok' => true]);

    case 'user_delete':
        $me = require_role('admin');
        $name = (string)(body_json()['name'] ?? '');
        $users = read_json('comptes.json', []);
        if (!isset($users[$name])) fail('not_found', 'Compte introuvable.', 404);
        $admins = array_filter($users, fn($u) => $u['role'] === 'admin');
        if ($users[$name]['role'] === 'admin' && count($admins) <= 1) fail('conflict', 'Impossible de supprimer le dernier administrateur.', 409);
        unset($users[$name]);
        write_json('comptes.json', $users);
        log_event("compte supprimé $name");
        out(['ok' => true]);

    default:
        fail('bad_request', 'Action inconnue.', 400);
}
