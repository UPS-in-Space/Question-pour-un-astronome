<?php
// turn-credentials.php : équivalent PHP du Worker Cloudflare, pour le serveur de l'association.
// ---------------------------------------------------------------------------
// Distribue les serveurs TURN (turnix.io ou Metered) sans mettre la clé dans le site public.
// Si 'turnix_token' est rempli, turnix.io est utilisé ; sinon Metered.
//
// 1. Copier ce fichier sur le serveur, par exemple dans /turn/turn-credentials.php
// 2. Créer, HORS du dossier public du site (ex. /home/asso/config/turn-secrets.php),
//    un fichier contenant :
//
//      <?php
//      return [
//          'turnix_token'    => 'LE_JETON_API_TURNIX',         // turnix.io (ne jamais le mettre dans le dépôt)
//          'turn_ttl'        => 21600,                         // facultatif : durée de vie des identifiants (s), défaut 6 h
//          'turn_region'     => 'eu-central',                  // facultatif : région des serveurs turnix (défaut eu-central)
//          // ou, pour Metered :
//          // 'metered_app'     => 'nom-de-l-application',      // le xxx de https://xxx.metered.live
//          // 'metered_api_key' => 'LA_CLE_API_DE_L_IDENTIFIANT',
//          'allowed_origins' => ['https://quiz.mon-asso.fr'],  // adresse(s) du site du jeu
//      ];
//
// 3. Indiquer son chemin ci-dessous (ou dans la variable d'environnement QPA_TURN_SECRETS).
// 4. Dans config/turn-config.js : TURN_CREDENTIALS_URL = "https://quiz.mon-asso.fr/turn/turn-credentials.php"
//
// Si le jeu et ce script sont sur le même site (même adresse), l'origine est la même :
// mettre quand même cette adresse dans allowed_origins.
// ---------------------------------------------------------------------------

$secretsFile = getenv('QPA_TURN_SECRETS') ?: __DIR__ . '/../../config/turn-secrets.php';
$cacheSeconds = 300;   // Réponse du fournisseur gardée 5 min (moins d'appels, mêmes identifiants)

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

if (!is_readable($secretsFile)) {
    http_response_code(500);
    exit('Configuration TURN introuvable');
}
$cfg = require $secretsFile;
$token = isset($cfg['turnix_token']) ? (string)$cfg['turnix_token'] : '';
$ttl = isset($cfg['turn_ttl']) ? min(max((int)$cfg['turn_ttl'], 600), 86400) : 21600;
$region = isset($cfg['turn_region']) && preg_match('/^[a-z]+-[a-z]+$/', (string)$cfg['turn_region']) ? (string)$cfg['turn_region'] : 'eu-central';
$app = isset($cfg['metered_app']) ? (string)$cfg['metered_app'] : '';
$key = isset($cfg['metered_api_key']) ? (string)$cfg['metered_api_key'] : '';
$allowed = isset($cfg['allowed_origins']) && is_array($cfg['allowed_origins']) ? $cfg['allowed_origins'] : [];

// Seules les pages du jeu peuvent appeler ce script depuis un navigateur
$origin = isset($_SERVER['HTTP_ORIGIN']) ? $_SERVER['HTTP_ORIGIN'] : '';
if (!in_array($origin, $allowed, true)) {
    http_response_code(403);
    exit('Forbidden');
}
header('Access-Control-Allow-Origin: ' . $origin);
header('Vary: Origin');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    header('Access-Control-Allow-Methods: GET');
    header('Access-Control-Max-Age: 86400');
    http_response_code(204);
    exit;
}
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    exit('Method not allowed');
}
if ($token === '' && ($app === '' || $key === '' || !preg_match('/^[a-z0-9-]+$/i', $app))) {
    http_response_code(500);
    exit('Script non configuré');
}

// Petit cache disque (dans le dossier temporaire du serveur, nom non devinable)
$cacheFile = sys_get_temp_dir() . '/qpa-turn-' . hash('sha256', $token . '|' . $app . '|' . $key) . '.json';
if (is_readable($cacheFile) && time() - filemtime($cacheFile) < $cacheSeconds) {
    header('Content-Type: application/json');
    readfile($cacheFile);
    exit;
}

// Fournisseurs essayés dans l'ordre : turnix.io, puis Metered en secours (si les deux sont configurés)
$attempts = [];
if ($token !== '') {
    // turnix.io : POST avec le jeton ; la réponse { iceServers: [...], expiresAt } est réduite à la liste
    $attempts[] = ['turnix.io', 'https://turnix.io/api/v1/credentials/ice', stream_context_create(['http' => [
        'method' => 'POST',
        'header' => "Authorization: Bearer " . $token . "\r\nContent-Type: application/json\r\n",
        'content' => json_encode(['ttl' => $ttl, 'preferred_region' => $region]),
        'timeout' => 8, 'ignore_errors' => true]])];
}
if ($app !== '' && $key !== '' && preg_match('/^[a-z0-9-]+$/i', $app)) {
    $attempts[] = ['Metered', 'https://' . $app . '.metered.live/api/v1/turn/credentials?apiKey=' . rawurlencode($key),
        stream_context_create(['http' => ['timeout' => 8, 'ignore_errors' => true]])];
}
$data = null;
$errors = [];
foreach ($attempts as [$provider, $url, $ctx]) {
    $http_response_header = null;
    $body = @file_get_contents($url, false, $ctx);
    $status = 0;
    if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) $status = (int)$m[1];
    $try = $body === false ? null : json_decode($body, true);
    if (is_array($try) && isset($try['iceServers'])) $try = $try['iceServers'];
    if ($status === 200 && is_array($try) && $try && array_keys($try) === range(0, count($try) - 1)) { $data = $try; break; }
    $errors[] = 'Erreur ' . $provider . ' (' . $status . ')';
}
if ($data === null) {
    http_response_code(502);
    exit(implode(' ; ', $errors));
}
$body = json_encode($data, JSON_UNESCAPED_SLASHES);
@file_put_contents($cacheFile, $body, LOCK_EX);
@chmod($cacheFile, 0600);
header('Content-Type: application/json');
echo $body;
