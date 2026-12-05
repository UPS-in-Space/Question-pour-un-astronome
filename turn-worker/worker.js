// Cloudflare Worker : distribue les serveurs TURN Metered sans exposer la clé dans le dépôt.
//
// Variables à définir dans Cloudflare (Settings → Variables and Secrets) :
//   METERED_APP      (texte)  : nom de ton application Metered, ex. "astro-quiz"
//                               (celui de https://astro-quiz.metered.live)
//   METERED_API_KEY  (SECRET) : la clé "apiKey" de l'identifiant TURN créé dans Metered
//   ALLOWED_ORIGINS  (texte)  : sites autorisés, séparés par des virgules, ex.
//                               "https://loxuskingstar.github.io,http://localhost:5500"
//
// Le navigateur reçoit forcément les identifiants TURN (WebRTC en a besoin), mais :
//  - la clé n'est plus dans le code public : on la change sans republier le site ;
//  - seules les pages de ton site peuvent appeler ce Worker depuis un navigateur.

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

        if (!env.METERED_APP || !env.METERED_API_KEY) {
            return new Response('Worker non configuré', { status: 500, headers: cors });
        }

        const url = `https://${env.METERED_APP}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(env.METERED_API_KEY)}`;
        const upstream = await fetch(url);
        if (!upstream.ok) return new Response('Erreur Metered (' + upstream.status + ')', { status: 502, headers: cors });

        return new Response(await upstream.text(), {
            status: 200,
            headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
    }
};
