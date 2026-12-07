// config/turn-config.js
// ---------------------------------------------------------------------------
// Adresse qui renvoie la liste des serveurs TURN/STUN (format "ICE servers").
//
// ⚠️ NE JAMAIS remettre d'identifiants TURN (username / credential) en clair ici :
// le dépôt est public, n'importe qui pourrait les réutiliser sur ton quota.
//
// Deux possibilités (voir serveur/turn-worker/README.md) :
//  1. RECOMMANDÉ : l'URL de ton Worker Cloudflare, qui garde secret le jeton turnix.io (ou la clé Metered)
//     ex. "https://astro-turn.ton-compte.workers.dev"
//  2. Dépannage, Metered seulement : l'URL directe de l'API Metered avec la clé "apiKey" d'un identifiant
//     ex. "https://TON-APP.metered.live/api/v1/turn/credentials?apiKey=XXXX"
//     (la clé reste visible dans le code ; impossible avec turnix.io, dont le jeton doit rester secret)
//
// Laissé vide : le jeu fonctionne sans relais TURN (STUN seul). Ça passe sur un
// Wi-Fi « normal », mais pas sur les réseaux publics restrictifs ni sur certaines 4G.
// ---------------------------------------------------------------------------
const TURN_CREDENTIALS_URL = "https://astro-turn.lxskingstar.workers.dev";
