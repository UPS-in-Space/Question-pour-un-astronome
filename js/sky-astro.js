// js/sky-astro.js : positions du Soleil, de la Lune et des planètes à une date, et ciel vu d'un lieu
// ---------------------------------------------------------------------------
// Calculs dans le navigateur, sans Internet. Précision suffisante pour un jeu (quelques minutes d'arc pour
// les planètes, environ 0,3° pour la Lune) :
//   - planètes : éléments képlériens approchés de E. M. Standish (JPL, « Approximate Positions of the
//     Planets », valables de 1800 à 2050), repère J2000 comme le catalogue d'étoiles ;
//   - Lune : formules à faible précision de l'Astronomical Almanac (sans la parallaxe du lieu, < 1°) ;
//   - temps sidéral, hauteur et azimut (azimut compté depuis le nord, vers l'est).
// Toutes les positions sont en degrés : ra (ascension droite) et dec (déclinaison).
// ---------------------------------------------------------------------------
'use strict';

const SkyAstro = (() => {
    const RAD = Math.PI / 180;
    const EPS = 23.43928 * RAD;   // Obliquité de l'écliptique (J2000)
    const norm = d => ((d % 360) + 360) % 360;

    // Éléments : a (UA), e, I, L, longitude du périhélie, longitude du nœud (degrés) ; puis leurs variations par siècle
    const ELEMENTS = {
        mercury: [[0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
        venus: [[0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255], [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418]],
        earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0]],
        mars: [[1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
        jupiter: [[5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
        saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
        uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
        neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]]
    };
    // Nom, couleur et magnitude habituelle (pour la taille du point sur la carte)
    const BODIES = {
        sun: { name: 'Soleil', color: '#FFD84D', mag: -26.7 },
        moon: { name: 'Lune', color: '#E8E4D8', mag: -12 },
        mercury: { name: 'Mercure', color: '#C9B8A6', mag: 0 },
        venus: { name: 'Vénus', color: '#FFF3C4', mag: -4.2 },
        mars: { name: 'Mars', color: '#FF8A5C', mag: 0.6 },
        jupiter: { name: 'Jupiter', color: '#F3D9B1', mag: -2.3 },
        saturn: { name: 'Saturne', color: '#EBD48B', mag: 0.6 },
        uranus: { name: 'Uranus', color: '#A7E3E8', mag: 5.7 },
        neptune: { name: 'Neptune', color: '#8FA8FF', mag: 7.8 }
    };
    const BODY_KEYS = Object.keys(BODIES);

    function toDate(d) { return d instanceof Date ? d : new Date(d); }
    function julianDay(d) { return toDate(d).getTime() / 86400000 + 2440587.5; }
    function centuries(d) { return (julianDay(d) - 2451545.0) / 36525; }

    // Position héliocentrique écliptique (J2000) d'une planète, en UA
    function helio(key, T) {
        const [el, rate] = ELEMENTS[key];
        const [a, e, I, L, wbar, node] = el.map((v, i) => v + rate[i] * T);
        const w = wbar - node;
        let M = norm(L - wbar);
        if (M > 180) M -= 360;
        // Équation de Kepler (degrés)
        const eStar = e / RAD;
        let E = M + eStar * Math.sin(M * RAD);
        for (let k = 0; k < 8; k++) {
            const dM = M - (E - eStar * Math.sin(E * RAD));
            const dE = dM / (1 - e * Math.cos(E * RAD));
            E += dE;
            if (Math.abs(dE) < 1e-7) break;
        }
        const xp = a * (Math.cos(E * RAD) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E * RAD);
        const cw = Math.cos(w * RAD), sw = Math.sin(w * RAD), cO = Math.cos(node * RAD), sO = Math.sin(node * RAD), cI = Math.cos(I * RAD), sI = Math.sin(I * RAD);
        return [
            (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp,
            (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp,
            (sw * sI) * xp + (cw * sI) * yp
        ];
    }

    // Écliptique (x, y, z) → équatorial (ra, dec en degrés)
    function eclToEq(x, y, z) {
        const ye = y * Math.cos(EPS) - z * Math.sin(EPS), ze = y * Math.sin(EPS) + z * Math.cos(EPS);
        return { ra: norm(Math.atan2(ye, x) / RAD), dec: Math.atan2(ze, Math.hypot(x, ye)) / RAD, dist: Math.hypot(x, y, z) };
    }
    function eclLonLatToEq(lon, lat) {
        return eclToEq(Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD));
    }

    function moonEcliptic(T) {
        const s = (a, b) => Math.sin((a + b * T) * RAD), c = (a, b) => Math.cos((a + b * T) * RAD);
        const lon = 218.32 + 481267.881 * T + 6.29 * s(135.0, 477198.87) - 1.27 * s(259.3, -413335.36) + 0.66 * s(235.7, 890534.22)
            + 0.21 * s(269.9, 954397.74) - 0.19 * s(357.5, 35999.05) - 0.11 * s(186.5, 966404.03);
        const lat = 5.13 * s(93.3, 483202.02) + 0.28 * s(228.2, 960400.89) - 0.28 * s(318.3, 6003.15) - 0.17 * s(217.6, -407332.21);
        const par = 0.9508 + 0.0518 * c(135.0, 477198.87) + 0.0095 * c(259.3, -413335.36) + 0.0078 * c(235.7, 890534.22) + 0.0028 * c(269.9, 954397.74);
        // Longitude de la date → J2000 (précession d'environ 50" par an)
        return { lon: norm(lon - 1.3969713 * T), lat, dist: 6378.14 / Math.sin(par * RAD) };
    }

    // Tous les astres du Système solaire à une date : [{ id, name, ra, dec, mag, color, phase?, waxing? }]
    function bodies(date) {
        const T = centuries(date);
        const earth = helio('earth', T);
        const out = [];
        const sun = eclToEq(-earth[0], -earth[1], -earth[2]);
        const sunLon = norm(Math.atan2(-earth[1], -earth[0]) / RAD);
        out.push(Object.assign({ id: 'sun', ra: sun.ra, dec: sun.dec }, BODIES.sun));
        const m = moonEcliptic(T);
        const moon = eclLonLatToEq(m.lon, m.lat);
        const elong = Math.acos(Math.cos(m.lat * RAD) * Math.cos((m.lon - sunLon) * RAD)) / RAD;
        const phase = (1 - Math.cos(elong * RAD)) / 2;
        const waxing = norm(m.lon - sunLon) < 180;
        out.push(Object.assign({ id: 'moon', ra: moon.ra, dec: moon.dec, phase, waxing, age: norm(m.lon - sunLon) / 360 * 29.53 }, BODIES.moon));
        ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'].forEach(k => {
            const p = helio(k, T);
            const g = eclToEq(p[0] - earth[0], p[1] - earth[1], p[2] - earth[2]);
            out.push(Object.assign({ id: k, ra: g.ra, dec: g.dec, dist: g.dist }, BODIES[k]));
        });
        return out;
    }
    function body(id, date) { return bodies(date).find(b => b.id === id) || null; }

    // Nom de la phase de la Lune (8 phases)
    const PHASES = ['Nouvelle lune', 'Premier croissant', 'Premier quartier', 'Lune gibbeuse croissante', 'Pleine lune', 'Lune gibbeuse décroissante', 'Dernier quartier', 'Dernier croissant'];
    function moonPhaseName(date) {
        const m = body('moon', date);
        const angle = m.age / 29.53 * 360;
        return PHASES[Math.round(angle / 45) % 8];
    }

    // Temps sidéral local (degrés)
    function localSiderealTime(date, lonDeg) {
        const d = julianDay(date) - 2451545.0;
        const T = d / 36525;
        return norm(280.46061837 + 360.98564736629 * d + 0.000387933 * T * T + lonDeg);
    }

    // Équatorial ↔ horizontal pour un lieu (lat, lon) à une date
    function observer(date, lat, lon) {
        const lst = localSiderealTime(date, lon);
        const sp = Math.sin(lat * RAD), cp = Math.cos(lat * RAD);
        return {
            lst, lat, lon,
            toHor(ra, dec) {
                const H = (lst - ra) * RAD, d = dec * RAD;
                const sa = sp * Math.sin(d) + cp * Math.cos(d) * Math.cos(H);
                const alt = Math.asin(Math.max(-1, Math.min(1, sa)));
                const az = Math.atan2(-Math.cos(d) * Math.sin(H), Math.sin(d) * cp - Math.cos(d) * Math.cos(H) * sp);
                return { az: norm(az / RAD), alt: alt / RAD };
            },
            toEq(az, alt) {
                const A = az * RAD, h = alt * RAD;
                const sd = sp * Math.sin(h) + cp * Math.cos(h) * Math.cos(A);
                const dec = Math.asin(Math.max(-1, Math.min(1, sd)));
                const H = Math.atan2(-Math.sin(A) * Math.cos(h), Math.sin(h) * cp - Math.cos(h) * Math.cos(A) * sp);
                return { ra: norm(lst - H / RAD), dec: dec / RAD };
            }
        };
    }

    // Lieux proposés dans l'éditeur (latitude, longitude est positive)
    const PLACES = [
        ['Toulouse', 43.60, 1.44], ['Paris', 48.86, 2.35], ['Lyon', 45.76, 4.84], ['Marseille', 43.30, 5.37], ['Bordeaux', 44.84, -0.58],
        ['Lille', 50.63, 3.06], ['Strasbourg', 48.58, 7.75], ['Nantes', 47.22, -1.55], ['Montpellier', 43.61, 3.88], ['Rennes', 48.11, -1.68],
        ['Nice', 43.70, 7.27], ['Clermont-Ferrand', 45.78, 3.08], ['Pic du Midi', 42.94, 0.14], ['Bruxelles', 50.85, 4.35], ['Genève', 46.20, 6.14],
        ['Montréal', 45.50, -73.57], ['La Réunion (Saint-Denis)', -20.88, 55.45], ['Kourou (Guyane)', 5.16, -52.65], ['Nouméa', -22.27, 166.44]
    ];
    const CARDINALS = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SO', 225], ['O', 270], ['NO', 315]];
    function cardinalOf(az) { return CARDINALS[Math.round(norm(az) / 45) % 8][0]; }

    return { bodies, body, BODIES, BODY_KEYS, moonPhaseName, PHASES, observer, localSiderealTime, julianDay, PLACES, CARDINALS, cardinalOf };
})();
