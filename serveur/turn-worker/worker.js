// Cloudflare Worker : distribue les serveurs TURN sans exposer la clé dans le dépôt.
// Fournisseurs : turnix.io (recommandé) ou Metered. Si TURNIX_TOKEN est défini, turnix.io est utilisé.
//
// Variables à définir dans Cloudflare (Settings → Variables and Secrets) :
//   TURNIX_TOKEN     (SECRET) : jeton d'API turnix.io (tableau de bord turnix.io → API)
//   TURN_TTL         (texte, facultatif) : durée de vie des identifiants turnix en secondes (défaut 21600 = 6 h,
//                               plus longue qu'une soirée : une connexion ouverte garde ses identifiants)
//   TURN_REGION      (texte, facultatif) : région des serveurs turnix (défaut "eu-central"). Indispensable :
//                               sans elle, turnix choisit d'après l'adresse de Cloudflare (souvent "us-west"),
//                               et ces identifiants ne fonctionnent pas depuis la France.
//   ou bien, pour Metered :
//   METERED_APP      (texte)  : nom de ton application Metered, ex. "astro-quiz"
//                               (celui de https://astro-quiz.metered.live)
//   METERED_API_KEY  (SECRET) : la clé "apiKey" de l'identifiant TURN créé dans Metered
//   ALLOWED_ORIGINS  (texte)  : sites autorisés, séparés par des virgules, ex.
//                               "https://ups-in-space.github.io,http://localhost:5500" (domaine seul, sans chemin)
//
// Réponse envoyée au jeu : la liste des serveurs au format du navigateur, [{ urls, username, credential }, …]
//
// Le navigateur reçoit forcément les identifiants TURN (WebRTC en a besoin), mais :
//  - la clé n'est plus dans le code public : on la change sans republier le site ;
//  - seules les pages de ton site peuvent appeler ce Worker depuis un navigateur.

async function turnix(env) {
    const ttl = Math.min(Math.max(parseInt(env.TURN_TTL, 10) || 21600, 600), 86400);
    const res = await fetch('https://turnix.io/api/v1/credentials/ice', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + env.TURNIX_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl, preferred_region: /^[a-z]+-[a-z]+$/.test(env.TURN_REGION || '') ? env.TURN_REGION : 'eu-central' })
    });
    if (!res.ok) throw new Error('Erreur turnix.io (' + res.status + ')');
    const data = await res.json();
    if (!data || !Array.isArray(data.iceServers) || !data.iceServers.length) throw new Error('Réponse turnix.io inattendue');
    return data.iceServers;
}

async function metered(env) {
    const url = `https://${env.METERED_APP}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(env.METERED_API_KEY)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Erreur Metered (' + res.status + ')');
    const list = await res.json();
    if (!Array.isArray(list) || !list.length) throw new Error('Réponse Metered inattendue');
    return list;
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin') || '';
        const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
        const originOk = allowed.includes(origin);

        const cors = originOk
            ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' }
            : {};

        if (request.method === 'OPTIONS') {
            return new Response(null, {
                status: originOk ? 204 : 403,
                headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' }
            });
        }
        if (!originOk) return new Response('Forbidden', { status: 403 });
        if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });

        const provider = env.TURNIX_TOKEN ? turnix : (env.METERED_APP && env.METERED_API_KEY ? metered : null);
        if (!provider) return new Response('Worker non configuré', { status: 500, headers: cors });

        let servers;
        try { servers = await provider(env); }
        catch (e) { return new Response(e.message, { status: 502, headers: cors }); }

        return new Response(JSON.stringify(servers), {
            status: 200,
            headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
    }
};
