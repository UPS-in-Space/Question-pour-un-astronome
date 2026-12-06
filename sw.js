// sw.js : copie de secours du site, pour jouer même si la connexion Internet de la salle est mauvaise.
// Toujours le réseau d'abord : la version en ligne reste celle qui est servie. La copie n'est utilisée
// que si le réseau ne répond pas. Rien ne passe par un serveur : tout reste dans le navigateur.
// Désactivation : config/asso.js › offlineCache: false (la copie est alors effacée).
'use strict';
const CACHE = 'qpa-site';
const CORE = [
    './', 'index.html', 'buzzer.html', 'master.html', 'editor.html', 'aide.html',
    'theme.css', 'index.css', 'buzzer.css', 'master.css', 'editor.css',
    'compat.js', 'config/asso.js', 'about.js', 'turn-config.js', 'common.js', 'settings-ui.js', 'sounds.js',
    'questions.js', 'teams.js', 'network.js', 'quiz-format.js', 'custom-game.js', 'extras.js', 'index.js',
    'host-tools.js', 'game-extras.js', 'bank.js', 'buzzer.js', 'phone-prefs.js', 'master.js', 'editor.js', 'editor-tools.js',
    'vendor/peerjs.min.js', 'vendor/qrcode.min.js', 'vendor/confetti.browser.min.js', 'vendor/fflate.min.js', 'vendor/fonts/fonts.css',
    'logo.png', 'assets/blob.svg', 'assets/icone-192.png', 'quizzes/index.json'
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
