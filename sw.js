// sw.js : copie de secours du site, pour jouer même si la connexion Internet de la salle est mauvaise.
// Toujours le réseau d'abord : la version en ligne reste celle qui est servie. La copie n'est utilisée
// que si le réseau ne répond pas. Rien ne passe par un serveur : tout reste dans le navigateur.
// Désactivation : config/asso.js › offlineCache: false (la copie est alors effacée).
'use strict';
const CACHE = 'qpa-site';
const CORE = [
    './', 'index.html', 'buzzer.html', 'master.html', 'editor.html', 'aide.html',
    'css/theme.css', 'css/index.css', 'css/buzzer.css', 'css/master.css', 'css/editor.css',
    'js/compat.js', 'config/asso.js', 'js/about.js', 'config/turn-config.js', 'js/common.js', 'js/settings-ui.js', 'js/sounds.js',
    'js/questions.js', 'js/teams.js', 'js/network.js', 'js/quiz-format.js', 'js/custom-game.js', 'js/extras.js', 'js/index.js',
    'js/host-tools.js', 'js/game-extras.js', 'js/specials.js', 'js/fx.js', 'js/streak.js', 'js/wheel.js', 'js/survival.js', 'js/grid-round.js', 'js/rules-view.js', 'js/lobby.js', 'js/question-stats.js', 'js/host-guide.js', 'js/public.js', 'js/public-phone.js', 'js/sky-astro.js', 'js/sky-map.js', 'js/geo-maps.js', 'js/match-board.js', 'js/game-setup.js', 'js/rehearsal.js', 'js/pause-lock.js', 'js/quiz-library.js', 'js/bank.js', 'js/buzzer.js', 'js/phone-prefs.js', 'js/master.js', 'js/editor.js', 'js/editor-tools.js', 'js/editor-sky.js', 'js/editor-flow.js',
    'vendor/peerjs.min.js', 'vendor/qrcode.min.js', 'vendor/confetti.browser.min.js', 'vendor/fflate.min.js', 'vendor/sky-data.js', 'vendor/fonts/fonts.css',
    'assets/logo.png', 'assets/blob.svg', 'assets/icone-192.png', 'assets/maps/lune.jpg', 'assets/maps/mars.jpg', 'assets/maps/terre.jpg', 'assets/maps/systeme-solaire.svg', 'quizzes/index.json'
];

self.addEventListener('install', e => {
    self.skipWaiting();
    // Un fichier absent ne doit pas tout bloquer : chacun est mis en cache séparément
    e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => { })))));
});

self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET' || req.headers.has('range')) return;
    const url = new URL(req.url);
    // Seulement les fichiers du site (pas le serveur de mise en relation, le relais, la banque de quiz…)
    if (url.origin !== self.location.origin || /\.php$|\/api\//.test(url.pathname)) return;
    e.respondWith(fetch(req).then(res => {
        if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy)).catch(() => { });
        }
        return res;
    }).catch(() => caches.match(req).then(hit => hit || caches.match(req, { ignoreSearch: true })).then(hit => hit || Response.error())));
});
