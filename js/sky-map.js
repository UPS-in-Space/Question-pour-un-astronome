// js/sky-map.js : carte du ciel dessinée sur un <canvas> (questions « Carte du ciel »), commune au téléphone,
// à l'écran de jeu et à l'éditeur. Données : vendor/sky-data.js (chargé à la demande, ~220 Ko, hors ligne).
// ---------------------------------------------------------------------------
// Projection stéréographique centrée sur la vue : nord en haut, est à gauche (le ciel vu depuis la Terre).
// Coordonnées en degrés : ra (ascension droite, 0 à 360) et dec (déclinaison, -90 à 90).
// `fov` : diamètre en degrés du plus grand cercle centré qui tient dans le canvas.
// ---------------------------------------------------------------------------
'use strict';

const SkyMap = (() => {
    const RAD = Math.PI / 180;
    const VERSION = ((document.currentScript && /[?&]v=([^&]+)/.exec(document.currentScript.src)) || [])[1] || '';
    const DEFAULT_SHOW = { lines: true, conNames: true, starNames: false, grid: false, milkyway: true, messier: false, ngc: false, planets: false, mag: 5 };
    let loading = null;

    // Données chargées une seule fois, à la première carte
    function load() {
        if (window.SKY_DATA) return Promise.resolve(window.SKY_DATA);
        if (!loading) {
            loading = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = 'vendor/sky-data.js' + (VERSION ? '?v=' + VERSION : '');
                s.onload = () => window.SKY_DATA ? resolve(window.SKY_DATA) : reject(new Error('Données du ciel illisibles'));
                s.onerror = () => { loading = null; reject(new Error('Données du ciel introuvables (vendor/sky-data.js)')); };
                document.head.appendChild(s);
            });
        }
        return loading;
    }

    // -----------------------------------------------------------------------
    // FIGURES DES CONSTELLATIONS
    // 'simple' : figure habituelle (Stellarium « modern » : pentagone du Cocher, cerf-volant du Bouvier…) ;
    // 'full' : tracé détaillé de d3-celestial (proche de Sky & Telescope, avec beaucoup d'étoiles faibles).
    // figure(id, mode) → { segs: [[ra1, dec1, mag1, ra2, dec2, mag2]], stars: n }, sommets calés sur les étoiles du catalogue
    // -----------------------------------------------------------------------
    const figureCache = new Map();
    let starVecs = null;
    function snapStar(D, ra, dec) {
        if (!starVecs) {
            starVecs = new Float64Array(D.stars.length);
            for (let i = 0; i < D.stars.length; i += 3) {
                const r = D.stars[i] * RAD, d = D.stars[i + 1] * RAD;
                starVecs[i] = Math.cos(d) * Math.cos(r); starVecs[i + 1] = Math.cos(d) * Math.sin(r); starVecs[i + 2] = Math.sin(d);
            }
        }
        const r = ra * RAD, d = dec * RAD;
        const x = Math.cos(d) * Math.cos(r), y = Math.cos(d) * Math.sin(r), z = Math.sin(d);
        let best = -1, bd = Math.cos(2 * RAD);   // à moins de 2°
        for (let i = 0; i < starVecs.length; i += 3) {
            const c = x * starVecs[i] + y * starVecs[i + 1] + z * starVecs[i + 2];
            if (c > bd) { bd = c; best = i; }
        }
        return best < 0 ? [ra, dec, 4.5] : [D.stars[best], D.stars[best + 1], D.stars[best + 2]];
    }
    function figure(id, mode) {
        const D = window.SKY_DATA;
        const full = mode === 'full';
        const src = D && (full ? D.lines && D.lines[id] : (D.figures && D.figures[id]) || (D.lines && D.lines[id]));
        if (!src) return null;
        const key = id + '|' + (full ? 'full' : 'simple');
        if (figureCache.has(key)) return figureCache.get(key);
        const nodes = new Map(), adj = new Map();
        const kOf = p => p[0] + ',' + p[1];
        src.forEach(flat => {
            let prev = null;
            for (let i = 0; i + 1 < flat.length; i += 2) {
                const p = snapStar(D, flat[i], flat[i + 1]), k = kOf(p);
                if (!nodes.has(k)) { nodes.set(k, p); adj.set(k, new Set()); }
                if (prev && prev !== k) { adj.get(prev).add(k); adj.get(k).add(prev); }
                prev = k;
            }
        });
        const segs = [], seen = new Set();
        adj.forEach((set, a) => set.forEach(b => {
            const k = a < b ? a + '|' + b : b + '|' + a;
            if (seen.has(k)) return;
            seen.add(k);
            const pa = nodes.get(a), pb = nodes.get(b);
            segs.push([pa[0], pa[1], pa[2], pb[0], pb[1], pb[2]]);
        }));
        const out = { segs, stars: nodes.size };
        figureCache.set(key, out);
        return out;
    }

    // Distance angulaire entre deux positions, en degrés
    function distance(a, b) {
        const c = Math.sin(a.dec * RAD) * Math.sin(b.dec * RAD) + Math.cos(a.dec * RAD) * Math.cos(b.dec * RAD) * Math.cos((a.ra - b.ra) * RAD);
        return Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
    }
    const normRa = ra => ((ra % 360) + 360) % 360;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    // Libellé lisible d'une position (heures et degrés)
    function formatPos(p) {
        if (!p || !Number.isFinite(p.ra)) return '';
        const h = normRa(p.ra) / 15;
        const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
        return `${hh} h ${String(mm % 60).padStart(2, '0')} min · ${p.dec >= 0 ? '+' : '−'}${Math.abs(p.dec).toFixed(1).replace('.', ',')}°`;
    }

    // ------------------------------------------------------------- catalogue (recherche dans l'éditeur)
    let catalogCache = null;
    const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    function catalog() {
        if (catalogCache || !window.SKY_DATA) return catalogCache || [];
        const D = window.SKY_DATA;
        const out = [];
        D.names.forEach(([ra, dec, mag, name, desig, alt]) => out.push({ kind: 'star', name, sub: [desig, alt, 'étoile, mag ' + String(mag).replace('.', ',')].filter(Boolean).join(' · '), ra, dec, mag }));
        D.cons.forEach(([id, name, ra, dec]) => out.push({ kind: 'con', name, sub: 'constellation (' + id + ')', ra, dec, mag: 0 }));
        D.dso.forEach(([id, name, ra, dec, mag, type]) => out.push({ kind: 'dso', name: name && !name.startsWith(id + ' (') ? `${id} · ${name}` : id, sub: type + (mag != null ? ', mag ' + String(mag).replace('.', ',') : ''), ra, dec, mag: mag == null ? 20 : mag }));
        out.forEach(o => { o.key = fold(o.name + ' ' + o.sub); });
        catalogCache = out;
        return out;
    }
    function search(query, limit = 12) {
        const q = fold(query).trim();
        if (!q) return [];
        const words = q.split(/\s+/);
        return catalog()
            .filter(o => words.every(w => o.key.includes(w)))
            .map(o => ({ o, score: (fold(o.name).startsWith(q) ? 0 : 10) + (o.kind === 'con' ? 0 : o.kind === 'star' ? 1 : 2) + o.mag / 10 }))
            .sort((a, b) => a.score - b.score)
            .slice(0, limit)
            .map(x => x.o);
    }

    // ------------------------------------------------------------- carte
    // opts : { view: {ra, dec, fov} (ou {az, alt, fov} en vue horizon), show, interactive (déplacer / zoomer), onPick(pos),
    //         onView(view), markers, minFov, maxFov,
    //         site: {date, lat, lon, horizon, az, alt} (ciel d'une date : planètes, Lune, Soleil ; horizon : vu depuis ce lieu),
    //         eyepiece (champ rond d'oculaire avec réticule), dragOnly (pas de zoom) }
    // En vue horizon, la projection travaille en (−azimut, hauteur) : l'est reste à gauche quand on regarde au sud.
    function create(canvas, opts = {}) {
        const ctx = canvas.getContext('2d');
        let show = Object.assign({}, DEFAULT_SHOW, opts.show || {});
        let markers = opts.markers || [];
        let W = 0, H = 0, dpr = 1, frame = 0, destroyed = false;
        let minFov = opts.minFov || 8, maxFov = opts.maxFov || 200;
        let eyepiece = !!opts.eyepiece;
        let lastMagLimit = 5;

        // Date et lieu : astres du Système solaire, et vue horizon
        let obs = null, bodies = [], horizon = false;
        function setSite(site) {
            obs = null; bodies = []; horizon = false;
            if (!site || typeof SkyAstro === 'undefined' || !site.date) return;
            const d = new Date(site.date);
            if (isNaN(d)) return;
            bodies = SkyAstro.bodies(d);
            if (Number.isFinite(Number(site.lat)) && Number.isFinite(Number(site.lon))) {
                obs = SkyAstro.observer(d, Number(site.lat), Number(site.lon));
                horizon = !!site.horizon;
            }
        }
        setSite(opts.site);
        const view = { ra: 90, dec: 20, fov: 90 };
        function applyView(v) {
            if (!v) return;
            if (horizon && Number.isFinite(v.az)) { view.ra = normRa(-v.az); view.dec = Number.isFinite(v.alt) ? v.alt : 30; }
            else if (horizon && Number.isFinite(v.ra) && obs && v.az == null) { const h = obs.toHor(v.ra, v.dec); view.ra = normRa(-h.az); view.dec = h.alt; }
            else { if (Number.isFinite(v.ra)) view.ra = v.ra; if (Number.isFinite(v.dec)) view.dec = v.dec; }
            if (Number.isFinite(v.fov)) view.fov = v.fov;
        }
        if (horizon && opts.view && !Number.isFinite(opts.view.az)) applyView({ az: Number.isFinite(opts.site.az) ? opts.site.az : 180, alt: Number.isFinite(opts.site.alt) ? opts.site.alt : 30, fov: opts.view.fov });
        else applyView(opts.view);

        // Projection
        let sinD0, cosD0, S, cx, cy;
        function setup() {
            sinD0 = Math.sin(view.dec * RAD); cosD0 = Math.cos(view.dec * RAD);
            S = Math.min(W, H) / (4 * Math.tan(view.fov * RAD / 4));
            cx = W / 2; cy = H / 2;
        }
        // Renvoie [x, y, cosc] ; cosc < -0.3 : derrière, ne pas dessiner
        function proj(ra, dec) {
            if (horizon) { const h = obs.toHor(ra, dec); return projRaw(-h.az, h.alt); }
            return projRaw(ra, dec);
        }
        function projRaw(ra, dec) {
            const d = dec * RAD, da = (ra - view.ra) * RAD;
            const sd = Math.sin(d), cd = Math.cos(d), cda = Math.cos(da);
            const cosc = sinD0 * sd + cosD0 * cd * cda;
            const k = 2 / (1 + Math.max(cosc, -0.97));
            return [cx - S * k * cd * Math.sin(da), cy - S * k * (cosD0 * sd - sinD0 * cd * cda), cosc];
        }
        function unproject(X, Y) {
            const p = unprojectRaw(X, Y);
            if (!horizon) return p;
            const e = obs.toEq(normRa(-p.ra), p.dec);
            return { ra: Math.round(e.ra * 100) / 100, dec: Math.round(e.dec * 100) / 100 };
        }
        function unprojectRaw(X, Y) {
            const x = (cx - X) / S, y = (cy - Y) / S;
            const rho = Math.hypot(x, y);
            if (rho < 1e-9) return { ra: normRa(view.ra), dec: view.dec };
            const c = 2 * Math.atan(rho / 2);
            const sc = Math.sin(c), cc = Math.cos(c);
            const dec = Math.asin(clamp(cc * sinD0 + y * sc * cosD0 / rho, -1, 1)) / RAD;
            const ra = view.ra + Math.atan2(x * sc, rho * cosD0 * cc - y * sinD0 * sc) / RAD;
            return { ra: Math.round(normRa(ra) * 100) / 100, dec: Math.round(dec * 100) / 100 };
        }

        function resize() {
            const r = canvas.getBoundingClientRect();
            dpr = Math.min(2.5, window.devicePixelRatio || 1);
            const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
            if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; }
            W = w; H = h;
            draw();
        }

        function draw() {
            if (destroyed || !W) return;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(paint);
        }

        function line(points, close) {
            // points : [[x, y, cosc], …] ; un trait coupé dès qu'un point passe derrière
            let open = false;
            ctx.beginPath();
            points.forEach(p => {
                if (p[2] < -0.3 || Math.abs(p[0]) > 8 * W + 1e4 || Math.abs(p[1]) > 8 * H + 1e4) { open = false; return; }
                if (open) ctx.lineTo(p[0], p[1]); else { ctx.moveTo(p[0], p[1]); open = true; }
            });
            if (close) ctx.closePath();
        }

        function paint() {
            const D = window.SKY_DATA;
            setup();
            const u = dpr;   // Unité : 1 px CSS
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * 0.75);
            // Vue horizon : le ciel s'éclaircit au crépuscule et en plein jour
            const sun = horizon ? bodies.find(b => b.id === 'sun') : null;
            const sunAlt = sun ? obs.toHor(sun.ra, sun.dec).alt : -90;
            if (sunAlt > 0) { g.addColorStop(0, '#3d6fb5'); g.addColorStop(1, '#22488a'); }
            else if (sunAlt > -12) { g.addColorStop(0, '#26305e'); g.addColorStop(1, '#151a40'); }
            else { g.addColorStop(0, '#16133a'); g.addColorStop(1, '#0a0920'); }
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, W, H);
            if (!D) return;
            const zoom = clamp(90 / view.fov, 0.6, 6);

            // Voie lactée : contours remplis, très discrets
            if (show.milkyway) {
                [1, 2].forEach(level => {
                    ctx.beginPath();
                    D.mw.filter(r => r.l === level).forEach(r => {
                        const p = r.p;
                        // Les points loin derrière sont ramenés sur un grand cercle hors de l'écran (même direction) :
                        // le contour reste fermé, sans corde droite à travers la carte
                        const far = 2 * S * Math.tan(Math.acos(-0.85) / 2);
                        for (let i = 0; i < p.length; i += 2) {
                            let q = proj(p[i], p[i + 1]);
                            if (q[2] < -0.85) {
                                const dx = q[0] - cx, dy = q[1] - cy, len = Math.hypot(dx, dy) || 1;
                                q = [cx + dx / len * far, cy + dy / len * far];
                            }
                            if (i === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]);
                        }
                        ctx.closePath();
                    });
                    ctx.fillStyle = level === 1 ? 'rgba(170, 180, 255, 0.07)' : 'rgba(190, 200, 255, 0.07)';
                    ctx.fill('evenodd');
                });
            }

            // Quadrillage : ascension droite toutes les 2 h, déclinaison tous les 30°
            if (show.grid && horizon) {
                // Vue horizon : hauteur tous les 30°, azimut tous les 45°
                ctx.strokeStyle = 'rgba(120, 140, 220, 0.22)';
                ctx.lineWidth = 1 * u;
                for (let az = 0; az < 360; az += 45) {
                    const pts = [];
                    for (let alt = 0; alt <= 88; alt += 4) pts.push(projRaw(-az, alt));
                    line(pts); ctx.stroke();
                }
                [30, 60].forEach(alt => { const pts = []; for (let az = 0; az <= 360; az += 4) pts.push(projRaw(-az, alt)); line(pts); ctx.stroke(); });
            } else if (show.grid) {
                ctx.strokeStyle = 'rgba(120, 140, 220, 0.22)';
                ctx.lineWidth = 1 * u;
                for (let ra = 0; ra < 360; ra += 30) {
                    const pts = [];
                    for (let dec = -80; dec <= 80; dec += 4) pts.push(proj(ra, dec));
                    line(pts); ctx.stroke();
                }
                for (let dec = -60; dec <= 60; dec += 30) {
                    const pts = [];
                    for (let ra = 0; ra <= 360; ra += 4) pts.push(proj(ra, dec));
                    line(pts); ctx.strokeStyle = dec === 0 ? 'rgba(140, 160, 240, 0.4)' : 'rgba(120, 140, 220, 0.22)'; ctx.stroke();
                }
                if (view.fov <= 140) {
                    ctx.fillStyle = 'rgba(150, 165, 235, 0.7)';
                    ctx.font = `${11 * u}px sans-serif`;
                    ctx.textAlign = 'center';
                    for (let ra = 0; ra < 360; ra += 30) { const p = proj(ra, 0); if (p[2] > 0.2) ctx.fillText(ra / 15 + ' h', p[0], p[1] - 4 * u); }
                }
            }

            // Tracés des constellations
            if (show.lines) {
                ctx.strokeStyle = 'rgba(130, 155, 255, 0.5)';
                ctx.lineWidth = 1.1 * u;
                // Figures habituelles (voir figure())
                Object.keys(D.figures || D.lines).forEach(id => figure(id).segs.forEach(sg => {
                    line([proj(sg[0], sg[1]), proj(sg[3], sg[4])]); ctx.stroke();
                }));
            }

            // Objets du ciel profond : Messier, NGC (les plus faibles seulement en zoomant)
            const dsoLimit = view.fov > 100 ? 7 : view.fov > 50 ? 9 : view.fov > 25 ? 11 : 13;
            if (show.messier || show.ngc) {
                ctx.lineWidth = 1.2 * u;
                D.dso.forEach(([id, , ra, dec, mag, type, cat]) => {
                    if (cat === 'M' ? !show.messier : !show.ngc) return;
                    if (cat === 'N' && (mag == null ? view.fov > 40 : mag > dsoLimit)) return;
                    const p = proj(ra, dec);
                    if (p[2] < 0 || p[0] < -20 || p[1] < -20 || p[0] > W + 20 || p[1] > H + 20) return;
                    const r = (cat === 'M' ? 4 : 3) * u * Math.min(2, Math.sqrt(zoom));
                    if (eyepiece) {
                        // Oculaire : une tache floue, comme au télescope (environ ⅓° de diamètre)
                        const rr = clamp(S * Math.tan(0.17 * RAD) * 2, 5 * u, 70 * u);
                        const blob = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], rr);
                        blob.addColorStop(0, 'rgba(225, 230, 255, 0.55)'); blob.addColorStop(0.4, 'rgba(200, 210, 255, 0.22)'); blob.addColorStop(1, 'rgba(200, 210, 255, 0)');
                        ctx.fillStyle = blob;
                        ctx.beginPath();
                        if (type.startsWith('galaxie')) ctx.ellipse(p[0], p[1], rr, rr * 0.45, -0.5, 0, 2 * Math.PI); else ctx.arc(p[0], p[1], rr, 0, 2 * Math.PI);
                        ctx.fill();
                        return;
                    }
                    ctx.strokeStyle = cat === 'M' ? 'rgba(255, 210, 120, 0.85)' : 'rgba(255, 190, 140, 0.6)';
                    ctx.beginPath();
                    if (type.startsWith('galaxie')) ctx.ellipse(p[0], p[1], r * 1.5, r * 0.8, -0.5, 0, 2 * Math.PI);
                    else if (type.startsWith('amas')) ctx.arc(p[0], p[1], r, 0, 2 * Math.PI);
                    else ctx.rect(p[0] - r, p[1] - r, 2 * r, 2 * r);
                    ctx.stroke();
                    if (!eyepiece && view.fov <= (cat === 'M' ? 120 : 45)) {
                        ctx.fillStyle = cat === 'M' ? 'rgba(255, 215, 140, 0.9)' : 'rgba(255, 200, 160, 0.7)';
                        ctx.font = `${10 * u}px sans-serif`;
                        ctx.textAlign = 'left';
                        ctx.fillText(id, p[0] + r + 3 * u, p[1] + 3 * u);
                    }
                });
            }

            // Étoiles : plus brillantes = plus grosses ; les plus faibles n'apparaissent qu'en zoomant
            const magLimit = Number(show.mag) || 5;   // Magnitude choisie par l'auteur, quel que soit le champ
            lastMagLimit = magLimit;
            const s = D.stars;
            ctx.fillStyle = '#f4f1ff';
            for (let i = 0; i < s.length; i += 3) {
                const mag = s[i + 2];
                if (mag > magLimit) break;   // Triées par magnitude
                const p = proj(s[i], s[i + 1]);
                if (p[2] < -0.2 || p[0] < -5 || p[1] < -5 || p[0] > W + 5 || p[1] > H + 5) continue;
                const r = Math.max(0.55, (magLimit + 0.8 - mag) * 0.62) * u * Math.min(1.6, 0.75 + zoom * 0.25);
                ctx.globalAlpha = clamp(0.35 + (magLimit - mag) * 0.25, 0.35, 1);
                ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 2 * Math.PI); ctx.fill();
            }
            ctx.globalAlpha = 1;

            // Noms des constellations et des étoiles
            if (show.conNames) {
                ctx.fillStyle = 'rgba(165, 180, 255, 0.85)';
                ctx.font = `600 ${Math.round(11 * u * Math.min(1.5, 0.85 + zoom * 0.15))}px sans-serif`;
                ctx.textAlign = 'center';
                D.cons.forEach(([, name, ra, dec, rank]) => {
                    if (view.fov > 130 && rank > 2) return;
                    const p = proj(ra, dec);
                    if (p[2] > 0.1) ctx.fillText(name.toUpperCase(), p[0], p[1]);
                });
            }
            if (show.starNames) {
                const labelLimit = view.fov > 120 ? 1.3 : view.fov > 60 ? 2.2 : view.fov > 30 ? 3.2 : 4.5;
                ctx.fillStyle = 'rgba(255, 245, 220, 0.85)';
                ctx.font = `${Math.round(10.5 * u)}px sans-serif`;
                ctx.textAlign = 'left';
                D.names.forEach(([ra, dec, mag, name]) => {
                    if (mag > labelLimit || mag > show.mag) return;
                    const p = proj(ra, dec);
                    if (p[2] > 0.1) ctx.fillText(name, p[0] + 5 * u, p[1] - 4 * u);
                });
            }

            if (show.planets && bodies.length) drawBodies(u);
            if (horizon) drawGround(u);
            if (eyepiece) drawEyepiece(u);
            markers.forEach(m => drawMarker(m, u));
        }

        // Soleil, Lune (avec sa phase) et planètes à la date du site
        function drawBodies(u) {
            const sun = bodies.find(b => b.id === 'sun');
            ctx.font = `600 ${Math.round(11 * u)}px sans-serif`;
            ctx.textAlign = 'left';
            bodies.forEach(b => {
                const p = proj(b.ra, b.dec);
                if (p[2] < 0 || p[0] < -30 || p[1] < -30 || p[0] > W + 30 || p[1] > H + 30) return;
                let r;
                if (b.id === 'sun') {
                    r = 9 * u;
                    const glow = ctx.createRadialGradient(p[0], p[1], r * 0.5, p[0], p[1], r * 3);
                    glow.addColorStop(0, 'rgba(255, 220, 90, 0.55)'); glow.addColorStop(1, 'rgba(255, 220, 90, 0)');
                    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p[0], p[1], r * 3, 0, 2 * Math.PI); ctx.fill();
                    ctx.fillStyle = b.color; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 2 * Math.PI); ctx.fill();
                } else if (b.id === 'moon') {
                    r = 9 * u;
                    ctx.fillStyle = '#2a2a3a'; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 2 * Math.PI); ctx.fill();
                    // Partie éclairée tournée vers le Soleil
                    const ps = sun ? proj(sun.ra, sun.dec) : [p[0] - 1, p[1]];
                    const k = b.phase, xr = r * (1 - 2 * k);
                    ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(Math.atan2(ps[1] - p[1], ps[0] - p[0]));
                    ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
                    ctx.ellipse(0, 0, Math.abs(xr), r, 0, Math.PI / 2, -Math.PI / 2, xr > 0);
                    ctx.fillStyle = b.color; ctx.fill();
                    ctx.restore();
                    ctx.strokeStyle = 'rgba(232, 228, 216, 0.5)'; ctx.lineWidth = 1 * u; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 2 * Math.PI); ctx.stroke();
                } else {
                    r = clamp(3.6 - b.mag * 0.35, 2, 5) * u;
                    ctx.fillStyle = b.color; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 2 * Math.PI); ctx.fill();
                }
                ctx.fillStyle = b.color;
                ctx.fillText(b.name, p[0] + r + 4 * u, p[1] - 3 * u);
            });
        }

        // Sol (sous l'horizon), ligne d'horizon et points cardinaux
        function drawGround(u) {
            const far = 2 * S * Math.tan(Math.acos(-0.85) / 2);
            const pts = [];
            for (let az = 0; az <= 360; az += 3) {
                let q = projRaw(-az, 0);
                if (q[2] < -0.85) { const dx = q[0] - cx, dy = q[1] - cy, len = Math.hypot(dx, dy) || 1; q = [cx + dx / len * far, cy + dy / len * far]; }
                pts.push(q);
            }
            const path = new Path2D();
            pts.forEach((q, i) => i ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1]));
            path.closePath();
            const nadir = projRaw(view.ra, -89.5);
            if (!ctx.isPointInPath(path, nadir[0], nadir[1])) path.rect(-10, -10, W + 20, H + 20);
            ctx.fillStyle = 'rgba(16, 28, 20, 0.94)';
            ctx.fill(path, 'evenodd');
            line(pts.map(q => [q[0], q[1], 1]));
            ctx.strokeStyle = 'rgba(150, 210, 160, 0.75)'; ctx.lineWidth = 1.5 * u; ctx.stroke();
            ctx.font = `700 ${Math.round(14 * u)}px sans-serif`;
            ctx.textAlign = 'center';
            SkyAstro.CARDINALS.forEach(([name, az]) => {
                const q = projRaw(-az, 0);
                if (q[2] < 0.05 || q[0] < 0 || q[0] > W) return;
                ctx.fillStyle = name === 'N' ? '#FF8A7A' : 'rgba(200, 235, 205, 0.95)';
                ctx.fillText(name, q[0], Math.min(H - 6 * u, q[1] + 18 * u));
            });
        }

        // Oculaire : tout est noir autour du champ rond, avec un réticule fin
        function drawEyepiece(u) {
            const R = Math.min(W, H) / 2 - 2 * u;
            if (R <= 2) return;
            ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(cx, cy, R, 0, 2 * Math.PI, true);
            ctx.fillStyle = '#000'; ctx.fill();
            ctx.strokeStyle = 'rgba(160, 170, 200, 0.45)'; ctx.lineWidth = 2 * u;
            ctx.beginPath(); ctx.arc(cx, cy, R, 0, 2 * Math.PI); ctx.stroke();
            ctx.strokeStyle = 'rgba(255, 110, 100, 0.55)'; ctx.lineWidth = 1 * u;
            ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx - 8 * u, cy); ctx.moveTo(cx + 8 * u, cy); ctx.lineTo(cx + R, cy);
            ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy - 8 * u); ctx.moveTo(cx, cy + 8 * u); ctx.lineTo(cx, cy + R); ctx.stroke();
        }

        // Étoile la plus proche d'un point du canvas (pixels CSS), parmi celles dessinées
        function nearestStar(X, Y, maxPx) {
            const D = window.SKY_DATA;
            if (!D) return null;
            setup();
            const x = X * dpr, y = Y * dpr, lim = (maxPx || 24) * dpr;
            let best = null, bd = lim;
            const s = D.stars;
            for (let i = 0; i < s.length; i += 3) {
                if (s[i + 2] > lastMagLimit) break;
                const p = proj(s[i], s[i + 1]);
                if (p[2] < 0) continue;
                const d = Math.hypot(p[0] - x, p[1] - y) - (lastMagLimit - s[i + 2]) * 1.5 * dpr;   // Les brillantes attirent un peu plus
                if (d < bd) { bd = d; best = { ra: s[i], dec: s[i + 1], mag: s[i + 2] }; }
            }
            return best;
        }

        // Cercle de rayon angulaire `deg` autour d'une position (projeté point par point)
        function ring(ra, dec, deg) {
            const pts = [];
            const sd = Math.sin(dec * RAD), cd = Math.cos(dec * RAD), sr = Math.sin(deg * RAD), cr = Math.cos(deg * RAD);
            for (let a = 0; a <= 360; a += 6) {
                const b = a * RAD;
                const d2 = Math.asin(sd * cr + cd * sr * Math.cos(b));
                const r2 = ra + Math.atan2(Math.sin(b) * sr * cd, cr - sd * Math.sin(d2)) / RAD;
                pts.push(proj(r2, d2 / RAD));
            }
            return pts;
        }

        function drawMarker(m, u) {
            if (m.kind === 'segs') {
                // Traits entre étoiles (tracé d'une constellation)
                ctx.strokeStyle = m.color || '#FFDE3B'; ctx.lineWidth = (m.width || 2.5) * u; ctx.lineCap = 'round';
                if (m.dash) ctx.setLineDash([7 * u, 5 * u]);
                (m.segs || []).forEach(sg => { line([proj(sg[0], sg[1]), proj(sg[2], sg[3])]); ctx.stroke(); });
                ctx.setLineDash([]); ctx.lineCap = 'butt';
                return;
            }
            const p = proj(m.ra, m.dec);
            if (m.kind === 'star') {
                if (p[2] < 0) return;
                ctx.strokeStyle = m.color || '#FFDE3B'; ctx.lineWidth = 2.5 * u;
                ctx.beginPath(); ctx.arc(p[0], p[1], (m.r || 9) * u, 0, 2 * Math.PI); ctx.stroke();
                return;
            }
            if (m.kind === 'zone') {
                // Zone juste (et dégradé) autour de la bonne position
                if (m.outer) { line(ring(m.ra, m.dec, m.outer), true); ctx.fillStyle = 'rgba(127, 209, 168, 0.10)'; ctx.fill(); ctx.setLineDash([6 * u, 5 * u]); ctx.strokeStyle = 'rgba(127, 209, 168, 0.7)'; ctx.lineWidth = 1.5 * u; ctx.stroke(); ctx.setLineDash([]); }
                if (m.radius) { line(ring(m.ra, m.dec, m.radius), true); ctx.fillStyle = 'rgba(127, 209, 168, 0.25)'; ctx.fill(); ctx.strokeStyle = '#7FD1A8'; ctx.lineWidth = 2 * u; ctx.stroke(); }
                return;
            }
            if (m.kind === 'field') {
                // Champ fixe montré aux joueurs (éditeur)
                line(ring(m.ra, m.dec, m.radius), true);
                ctx.setLineDash([8 * u, 6 * u]); ctx.strokeStyle = 'rgba(120, 170, 255, 0.85)'; ctx.lineWidth = 2 * u; ctx.stroke(); ctx.setLineDash([]);
                return;
            }
            if (p[2] < -0.2) return;
            if (m.kind === 'target') {
                ctx.strokeStyle = '#FFDE3B'; ctx.lineWidth = 2.5 * u;
                ctx.beginPath(); ctx.arc(p[0], p[1], 10 * u, 0, 2 * Math.PI); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(p[0] - 16 * u, p[1]); ctx.lineTo(p[0] - 5 * u, p[1]); ctx.moveTo(p[0] + 5 * u, p[1]); ctx.lineTo(p[0] + 16 * u, p[1]);
                ctx.moveTo(p[0], p[1] - 16 * u); ctx.lineTo(p[0], p[1] - 5 * u); ctx.moveTo(p[0], p[1] + 5 * u); ctx.lineTo(p[0], p[1] + 16 * u); ctx.stroke();
                if (m.label) { ctx.fillStyle = '#FFDE3B'; ctx.font = `700 ${13 * u}px sans-serif`; ctx.textAlign = 'left'; ctx.fillText(m.label, p[0] + 14 * u, p[1] - 12 * u); }
                return;
            }
            // Épingle (réponse d'une équipe ou du joueur)
            const r = (m.big ? 13 : 10) * u;
            ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 2 * Math.PI);
            ctx.fillStyle = m.color || (m.win ? 'rgba(127, 209, 168, 0.95)' : 'rgba(242, 120, 110, 0.9)');
            ctx.fill();
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * u; ctx.stroke();
            if (m.label) {
                ctx.font = `${Math.round(r * 1.15)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillStyle = '#191631';
                ctx.fillText(m.label, p[0], p[1] + u);
                ctx.textBaseline = 'alphabetic';
            }
        }

        // ---- Interaction : glisser pour se déplacer, pincer / molette pour zoomer, toucher pour placer
        const pointers = new Map();
        let moved = false, pinch = null, downAt = null;
        function setFov(f) { view.fov = clamp(f, minFov, maxFov); }
        function emitView() { if (opts.onView) opts.onView(getView()); }
        canvas.style.touchAction = 'none';
        canvas.addEventListener('pointerdown', e => {
            canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
            pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pointers.size === 1) { moved = false; downAt = { x: e.clientX, y: e.clientY }; }
            if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), fov: view.fov }; moved = true; }
        });
        canvas.addEventListener('pointermove', e => {
            const prev = pointers.get(e.pointerId);
            if (!prev) return;
            const cur = { x: e.clientX, y: e.clientY };
            pointers.set(e.pointerId, cur);
            if (pointers.size === 2 && pinch) {
                if (!opts.interactive || opts.dragOnly) return;
                const [a, b] = [...pointers.values()];
                const d = Math.hypot(a.x - b.x, a.y - b.y);
                if (d > 10) { setFov(pinch.fov * pinch.d / d); draw(); }
                return;
            }
            if (downAt && Math.hypot(cur.x - downAt.x, cur.y - downAt.y) > 7) moved = true;
            if (!moved || !opts.interactive) return;
            // Pixels CSS → degrés au centre de la carte
            const perDeg = S * RAD / dpr;
            const dx = (cur.x - prev.x) / perDeg, dy = (cur.y - prev.y) / perDeg;
            view.dec = clamp(view.dec + dy, horizon ? -30 : -89.5, 89.5);
            view.ra = normRa(view.ra + dx / Math.max(0.15, Math.cos(view.dec * RAD)));
            draw();
        });
        const end = e => {
            if (!pointers.has(e.pointerId)) return;
            pointers.delete(e.pointerId);
            if (pointers.size < 2) pinch = null;
            if (pointers.size === 0) {
                if (!moved && e.type === 'pointerup' && opts.onPick) {
                    const r = canvas.getBoundingClientRect();
                    opts.onPick(unproject((e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr), { x: e.clientX - r.left, y: e.clientY - r.top });
                }
                if (moved) emitView();
                downAt = null;
            }
        };
        ['pointerup', 'pointercancel'].forEach(t => canvas.addEventListener(t, end));
        canvas.addEventListener('wheel', e => {
            if (!opts.interactive || opts.dragOnly) return;
            e.preventDefault();
            setFov(view.fov * Math.exp(e.deltaY * 0.0015));
            draw();
            emitView();
        }, { passive: false });

        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
        if (ro) ro.observe(canvas); else window.addEventListener('resize', resize);
        load().then(draw).catch(() => { });
        resize();

        // Vue courante : centre en coordonnées célestes (et, en vue horizon, azimut et hauteur du regard)
        function getView() {
            const r2 = x => Math.round(x * 100) / 100;
            const fov = view.fov < 10 ? Math.round(view.fov * 10) / 10 : Math.round(view.fov);
            if (!horizon) return { ra: r2(normRa(view.ra)), dec: r2(view.dec), fov };
            const e = obs.toEq(normRa(-view.ra), view.dec);
            return { ra: r2(e.ra), dec: r2(e.dec), fov, az: r2(normRa(-view.ra)), alt: r2(view.dec) };
        }
        return {
            getView,
            setView(v) { applyView(v); view.fov = clamp(view.fov, minFov, maxFov); draw(); },
            setSite(site) { const keep = getView(); setSite(site); applyView(horizon ? { az: Number.isFinite(site && site.az) ? site.az : (keep.az != null ? keep.az : 180), alt: Number.isFinite(site && site.alt) ? site.alt : (keep.alt != null ? keep.alt : 30), fov: keep.fov } : { ra: keep.ra, dec: keep.dec, fov: keep.fov }); draw(); },
            setEyepiece(on, fovLimits) { eyepiece = !!on; if (fovLimits) { minFov = fovLimits[0]; maxFov = fovLimits[1]; view.fov = clamp(view.fov, minFov, maxFov); } draw(); },
            nearestStar,
            project(ra, dec) { setup(); const p = proj(ra, dec); return p[2] < 0 ? null : { x: p[0] / dpr, y: p[1] / dpr }; },
            isHorizon: () => horizon,
            bodies: () => bodies.slice(),
            setShow(s2) { show = Object.assign({}, DEFAULT_SHOW, s2 || {}); draw(); },
            setMarkers(list) { markers = list || []; draw(); },
            zoom(f) { setFov(view.fov * f); draw(); emitView(); },
            unproject: (x, y) => unproject(x * dpr, y * dpr),
            redraw: draw,
            destroy() { destroyed = true; cancelAnimationFrame(frame); if (ro) ro.disconnect(); }
        };
    }

    return { load, create, distance, search, formatPos, figure, DEFAULT_SHOW };
})();
