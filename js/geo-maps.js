// js/geo-maps.js : cartes du mode « Où est-ce ? » (chargé par l'écran de jeu, l'éditeur et les téléphones)
// ---------------------------------------------------------------------------
// Chaque carte : une image (projection équirectangulaire, longitude 0 au centre pour la Lune, Mars et
// la Terre) et des lieux connus, pour choisir vite la bonne réponse dans l'éditeur ou les afficher
// sur la carte des joueurs. Positions en fraction de l'image (x de 0 à 1 vers la droite, y vers le bas).
// Images : NASA / USGS (domaine public), voir NOTICE.md. Un quiz peut aussi importer sa propre carte.
// ---------------------------------------------------------------------------
'use strict';

(function () {
    // Latitude, longitude (degrés, est positif) → position sur la carte
    const ll = (n, lat, lon) => ({ n, x: Math.round(((lon + 180) / 360) * 10000) / 10000, y: Math.round(((90 - lat) / 180) * 10000) / 10000 });

    const GEO_MAPS = {
        lune: {
            label: 'Lune', src: 'assets/maps/lune.jpg', aspect: 0.5,
            places: [
                ll('Apollo 11 (Mer de la Tranquillité)', 0.67, 23.47), ll('Apollo 12', -3.01, -23.42), ll('Apollo 14', -3.65, -17.47),
                ll('Apollo 15', 26.13, 3.63), ll('Apollo 16', -8.97, 15.5), ll('Apollo 17', 20.19, 30.77),
                ll('Luna 9', 7.08, -64.37), ll("Chang'e 3", 44.12, -19.51), ll("Chang'e 4 (face cachée)", -45.44, 177.6),
                ll('Mer de la Tranquillité', 8.5, 31.4), ll('Mer de la Sérénité', 28, 17.5), ll('Mer des Pluies', 32.8, -15.6),
                ll('Océan des Tempêtes', 18.4, -57.4), ll('Mer des Crises', 17, 59.1), ll('Mer de la Fécondité', -7.8, 51.3),
                ll('Mer Orientale', -19.4, -92.8), ll('Mer de Moscou (face cachée)', 27.3, 147.9),
                ll('Cratère Tycho', -43.31, -11.36), ll('Cratère Copernic', 9.62, -20.08), ll('Cratère Kepler', 8.1, -38),
                ll('Cratère Platon', 51.6, -9.4), ll('Cratère Clavius', -58.4, -14.4), ll('Bassin Pôle Sud-Aitken', -53, -169),
                ll('Pôle Nord', 89, 0), ll('Pôle Sud', -89, 0)
            ]
        },
        mars: {
            label: 'Mars', src: 'assets/maps/mars.jpg', aspect: 0.5,
            places: [
                ll('Olympus Mons', 18.65, -133.8), ll('Valles Marineris', -13.9, -59.2), ll('Hellas Planitia', -42.4, 70.5),
                ll('Arsia Mons', -8.26, -120.09), ll('Pavonis Mons', 1.48, -112.96), ll('Ascraeus Mons', 11.92, -104.08),
                ll('Elysium Mons', 25.02, 147.21), ll('Argyre Planitia', -49.7, -43.4), ll('Utopia Planitia', 46.7, 117.5),
                ll('Syrtis Major', 8.4, 69.5), ll('Cratère Gale (Curiosity)', -4.59, 137.44), ll('Cratère Jezero (Perseverance)', 18.44, 77.45),
                ll('Meridiani Planum (Opportunity)', -1.95, -5.53), ll('Cratère Gusev (Spirit)', -14.57, 175.47),
                ll('Chryse Planitia (Viking 1)', 22.27, -47.95), ll('Utopia Planitia (Viking 2)', 47.64, 134.29),
                ll('Ares Vallis (Pathfinder)', 19.13, -33.22), ll('Elysium Planitia (InSight)', 4.5, 135.62),
                ll('Utopia Planitia (Zhurong)', 25.07, 109.93), ll('Phoenix (plaines du nord)', 68.22, -125.75),
                ll('Calotte polaire nord', 86, 0), ll('Calotte polaire sud', -86, 0)
            ]
        },
        terre: {
            label: 'Terre', src: 'assets/maps/terre.jpg', aspect: 0.5,
            places: [
                ll('Centre spatial guyanais (Kourou)', 5.24, -52.77), ll('Cap Canaveral', 28.47, -80.56), ll('Baïkonour', 45.92, 63.34),
                ll('Vostochny', 51.88, 128.33), ll('Jiuquan', 40.96, 100.29), ll('Tanegashima', 30.4, 130.97), ll('Sriharikota', 13.72, 80.23),
                ll('Toulouse (CNES)', 43.56, 1.48), ll('Pic du Midi', 42.94, 0.14), ll('Observatoire de Paranal (Chili)', -24.63, -70.4),
                ll('Mauna Kea (Hawaï)', 19.82, -155.47), ll('La Palma (Canaries)', 28.76, -17.89), ll('Arecibo (Porto Rico)', 18.34, -66.75),
                ll('Meteor Crater (Arizona)', 35.03, -111.02), ll('Chicxulub (Mexique)', 21.4, -89.5), ll('Toungouska (Sibérie)', 60.9, 101.9),
                ll('Everest', 27.99, 86.93), ll('Delta du Nil', 31, 31), ll('Grand Canyon', 36.1, -112.1), ll('Kiruna (aurores)', 67.86, 20.23),
                ll('Houston (NASA)', 29.56, -95.09), ll('Station Concordia (Antarctique)', -75.1, 123.33), ll('Sahara', 23, 12)
            ]
        },
        'systeme-solaire': {
            label: 'Système solaire', src: 'assets/maps/systeme-solaire.svg', aspect: 0.5, schematic: true,
            places: [
                { n: 'Soleil', x: 0.025, y: 0.5 }, { n: 'Mercure', x: 0.0766, y: 0.5862 }, { n: 'Vénus', x: 0.1138, y: 0.3597 },
                { n: 'Terre', x: 0.1438, y: 0.7173 }, { n: 'Lune', x: 0.1558, y: 0.7033 }, { n: 'Mars', x: 0.1907, y: 0.2653 },
                { n: "Ceinture d'astéroïdes", x: 0.2808, y: 0.4347 }, { n: 'Jupiter', x: 0.3387, y: 0.6839 },
                { n: 'Saturne', x: 0.4529, y: 0.2047 }, { n: 'Titan', x: 0.4759, y: 0.2347 }, { n: 'Uranus', x: 0.6031, y: 0.7461 },
                { n: 'Neptune', x: 0.7404, y: 0.256 }, { n: 'Ceinture de Kuiper', x: 0.9049, y: 0.3035 }, { n: 'Pluton', x: 0.8615, y: 0.9117 }
            ]
        }
    };

    // Carte d'une question : intégrée, ou importée dans le quiz (q.mapImg)
    function geoMapOf(q) {
        if (q && q.map === 'custom') return { label: 'Carte importée', src: q.mapImg || null, aspect: null, places: [], custom: true };
        return GEO_MAPS[(q && q.map) || 'lune'] || GEO_MAPS.lune;
    }

    window.GEO_MAPS = GEO_MAPS;
    window.geoMapOf = geoMapOf;
})();
