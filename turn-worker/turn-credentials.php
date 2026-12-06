<?php
// turn-credentials.php : équivalent PHP du Worker Cloudflare, pour le serveur de l'association.
// ---------------------------------------------------------------------------
// Distribue les serveurs TURN Metered sans mettre la clé dans le site public.
//
// 1. Copier ce fichier sur le serveur, par exemple dans /turn/turn-credentials.php
// 2. Créer, HORS du dossier public du site (ex. /home/asso/config/turn-secrets.php),
//    un fichier contenant :
//
//      <?php
//      return [
//          'metered_app'     => 'nom-de-l-application',      // le xxx de https://xxx.metered.live
//          'metered_api_key' => 'LA_CLE_API_DE_L_IDENTIFIANT', // ne jamais la mettre dans le dépôt
//          'allowed_origins' => ['https://quiz.mon-asso.fr'],  // adresse(s) du site du jeu
//      ];
//
// 3. Indiquer son chemin ci-dessous (ou dans la variable d'environnement QPA_TURN_SECRETS).
// 4. Dans turn-config.js : TURN_CREDENTIALS_URL = "https://quiz.mon-asso.fr/turn/turn-credentials.php"
//
// Si le jeu et ce script sont sur le même site (même adresse), l'origine est la même :
// mettre quand même cette adresse dans allowed_origins.
// ---------------------------------------------------------------------------

$secretsFile = getenv('QPA_TURN_SECRETS') ?: __DIR__ . '/../../config/turn-secrets.php';
$cacheSeconds = 300;   // Réponse de Metered gardée 5 min (moins d'appels, même identifiants)

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

if (!is_readable($secretsFile)) {
    http_response_code(500);
    exit('Configuration TURN introuvable');
}
$cfg = require $secretsFile;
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
if ($app === '' || $key === '' || !preg_match('/^[a-z0-9-]+$/i', $app)) {
    http_response_code(500);
    exit('Script non configuré');
}

// Petit cache disque (dans le dossier temporaire du serveur, nom non devinable)
$cacheFile = sys_get_temp_dir() . '/qpa-turn-' . hash('sha256', $app . '|' . $key) . '.json';
if (is_readable($cacheFile) && time() - filemtime($cacheFile) < $cacheSeconds) {
    header('Content-Type: application/json');
    readfile($cacheFile);
    exit;
}

$url = 'https://' . $app . '.metered.live/api/v1/turn/credentials?apiKey=' . rawurlencode($key);
$ctx = stream_context_create(['http' => ['timeout' => 8, 'ignore_errors' => true]]);
$body = @file_get_contents($url, false, $ctx);
$status = 0;
if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) $status = (int)$m[1];

if ($body === false || $status !== 200 || json_decode($body) === null) {
    http_response_code(502);
    exit('Erreur Metered (' . $status . ')');
}
@file_put_contents($cacheFile, $body, LOCK_EX);
@chmod($cacheFile, 0600);
header('Content-Type: application/json');
echo $body;
