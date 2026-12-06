// Serveur de mise en relation PeerJS de l'association (facultatif)
// ---------------------------------------------------------------------------
// Remplace le serveur public gratuit de PeerJS : s'il tombe, plus aucune partie n'est possible.
// Il ne fait que présenter les appareils les uns aux autres ; les données du jeu passent ensuite
// directement entre l'écran et les téléphones (ou par le relais TURN).
//
// Installation (Node.js 18 ou plus) :
//     cd serveur/peerserver && npm install && npm start
// Derrière un proxy HTTPS (Apache, Nginx, Caddy…) qui transmet les WebSocket vers le port PORT.
// Puis dans config/asso.js :
//     peerServer: { host: 'peer.mon-asso.fr', port: 443, path: '/', secure: true }
// ---------------------------------------------------------------------------
'use strict';
const { PeerServer } = require('peer');

const PORT = Number(process.env.PORT) || 9000;
const PATH = process.env.PEER_PATH || '/';

const server = PeerServer({
    port: PORT,
    path: PATH,
    proxied: true,                 // derrière un proxy HTTPS : adresse réelle des clients
    allow_discovery: false,        // personne ne peut lister les salons ouverts
    alive_timeout: 60000,
    concurrent_limit: 5000
});

server.on('connection', () => { });
server.on('disconnect', () => { });
console.log(`Serveur PeerJS en écoute sur le port ${PORT}, chemin ${PATH}`);
