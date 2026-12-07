// config/asso.js : personnalisation de VOTRE version du jeu
// ---------------------------------------------------------------------------
// C'est le seul fichier à modifier pour adapter le jeu à votre association.
// Laissez une valeur vide ('' ou null) pour garder le comportement par défaut.
// Après une modification : node outils/maj-version.js (les navigateurs rechargent ce fichier).
//
// ⚠️ Ce fichier est public : n'y mettez JAMAIS de mot de passe ni de clé secrète.
// ---------------------------------------------------------------------------
window.QPA_CONFIG = {
    // Votre association : nom et logo (affiché en haut à droite des écrans, à côté du logo du jeu)
    association: {
        name: 'UPS in Space',
        logo: 'assets/ups-in-space.png',   // '' pour ne pas afficher de logo
        url: ''                            // site web de l'association (facultatif)
    },

    // Version modifiée par une autre association : affiché dans « À propos » (« Version adaptée par … »).
    // Obligatoire si vous modifiez le jeu (licence AGPL-3.0, voir NOTICE.md).
    adaptedBy: '',

    // Adresse du code source de VOTRE version (licence AGPL-3.0 : les joueurs doivent pouvoir y accéder).
    // Si vous modifiez le jeu, mettez l'adresse de votre propre dépôt.
    sourceUrl: 'https://github.com/loxuskingstar/Question-pour-un-astronome',

    // Couleur d'accent (boutons, minuteurs, surlignages). '' = jaune de la charte (#FFDE3B)
    accentColor: '',

    // Thème complet du club (facultatif). null = charte du jeu. Exemple :
    // theme: {
    //     colors: { background: '#0B1E3A', surface: '#13294D', surface2: '#1B3561', text: '#FFFFFF', title: '#E8F1FF', muted: '#9FB3D1', accent: '#F5B700' },
    //     backgroundImage: 'assets/fond-club.jpg',                       // image dans le site (facultatif)
    //     titleFont: { name: 'MaPolice', url: 'assets/ma-police.woff2' }  // police des titres (facultatif)
    // },
    theme: null,

    // Relais TURN : adresse qui renvoie les identifiants (voir serveur/turn-worker/README.md).
    // '' = celle de config/turn-config.js
    turnCredentialsUrl: '',

    // Serveur de connexion PeerJS. null = serveur public gratuit de PeerJS.
    // Exemple pour votre propre serveur : { host: 'peer.mon-asso.fr', port: 443, path: '/', secure: true }
    peerServer: null,

    // Banque de quiz de l'association (facultative, voir serveur/BANQUE-INTERFACE.md et serveur/banque.php).
    // null = pas de banque : les quiz s'ouvrent depuis un fichier ou le dossier public quizzes/.
    // Exemple : bank: { url: 'banque.php', name: 'Banque du club' },
    bank: null,

    // Copie de secours du site dans le navigateur (si Internet est lent ou coupé, les pages déjà ouvertes une fois
    // se chargent quand même) et installation comme une application. false = désactivé (la copie est effacée).
    offlineCache: true
};
