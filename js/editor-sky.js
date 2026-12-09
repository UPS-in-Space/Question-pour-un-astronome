// js/editor-sky.js : éditeur des questions sur carte du ciel (date et lieu, « Quel astre ? », « Tracer la constellation »)
// ---------------------------------------------------------------------------
// Chargé après js/editor.js et js/editor-tools.js. Les positions des planètes viennent de js/sky-astro.js.
// ---------------------------------------------------------------------------
'use strict';

// Date ISO (temps universel) ↔ champ « date et heure » (heure de cet ordinateur)
function skyLocalInput(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function skyIsoFromLocal(v) {
    const d = new Date(v);
    return isNaN(d) ? '' : d.toISOString().slice(0, 16) + 'Z';
}

// Ce soir-là : phase de la Lune, astres au-dessus de l'horizon
function skySiteSummary(site) {
    if (typeof SkyAstro === 'undefined' || !site.date) return '';
    const bodies = SkyAstro.bodies(site.date);
    const moon = bodies.find(b => b.id === 'moon');
    const obs = SkyAstro.observer(site.date, site.lat, site.lon);
    const up = bodies.filter(b => obs.toHor(b.ra, b.dec).alt > 0);
    const sun = bodies.find(b => b.id === 'sun');
    const sunAlt = obs.toHor(sun.ra, sun.dec).alt;
    const sky = sunAlt > 0 ? 'en plein jour' : sunAlt > -12 ? 'au crépuscule' : 'de nuit';
    const names = up.filter(b => b.id !== 'sun').map(b => b.name + ' (' + SkyAstro.cardinalOf(obs.toHor(b.ra, b.dec).az) + ')');
    return `${sky} · Lune : ${SkyAstro.moonPhaseName(site.date).toLowerCase()} (${Math.round(moon.phase * 100)} % éclairée) · au-dessus de l'horizon : ${names.length ? names.join(', ') : 'aucune planète'}`;
}

// Bloc « ciel d'une date et d'un lieu » (commun aux trois types)
function skySiteHtml(q) {
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    const s = q.site;
    if (!s) return '';
    const places = SkyAstro.PLACES;
    const known = places.findIndex(([n, la, lo]) => Math.abs(la - s.lat) < 0.01 && Math.abs(lo - s.lon) < 0.01);
    return `
        <div class="f f-wide sky-site"><span class="f-label">Date et lieu</span>
            <label class="check-inline"><input type="checkbox" ${B('site.on', 'bool', 'data-refresh="card"')} ${s.on ? 'checked' : ''}> Le ciel d'une date précise : planètes, Lune et Soleil à leur place${s.on ? '' : ' <span class="muted">(sinon : étoiles seules)</span>'}</label>
            ${s.on ? `
            <div class="sky-site-grid">
                <label class="f"><span class="f-label">Date et heure <span class="muted">(heure de cet ordinateur)</span></span>
                    <input class="input" type="datetime-local" data-sky-date="${q.id}" value="${skyLocalInput(s.date)}"></label>
                <div class="f sky-site-quick"><span class="f-label">&nbsp;</span>
                    <span><button type="button" class="btn btn-ghost btn-xs" data-act="sky-now" data-id="${q.id}">Maintenant</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-act="sky-tonight" data-id="${q.id}">Ce soir, 22 h</button></span></div>
                <label class="f"><span class="f-label">Lieu</span>
                    <select class="input" data-sky-place="${q.id}">
                        ${places.map(([n], i) => `<option value="${i}" ${i === known ? 'selected' : ''}>${esc(n)}</option>`).join('')}
                        <option value="" ${known < 0 ? 'selected' : ''}>Autre (latitude, longitude)</option>
                    </select></label>
                <label class="f"><span class="f-label">Latitude (°, nord +)</span>
                    <input class="input" type="number" step="any" min="-90" max="90" ${B('site.lat', 'num', 'data-refresh="card"')} value="${s.lat}"></label>
                <label class="f"><span class="f-label">Longitude (°, est +)</span>
                    <input class="input" type="number" step="any" min="-180" max="180" ${B('site.lon', 'num', 'data-refresh="card"')} value="${s.lon}"></label>
            </div>
            <label class="check-inline"><input type="checkbox" ${B('site.horizon', 'bool', 'data-refresh="card"')} ${s.horizon ? 'checked' : ''}> Vue horizon : le ciel tel qu'on le voit depuis ce lieu (sol, points cardinaux, astres couchés cachés)</label>
            ${s.horizon ? `
            <div class="sky-site-grid">
                <label class="f"><span class="f-label">Regarder vers</span>
                    <select class="input" ${B('site.az', 'int', 'data-refresh="card"')}>
                        ${SkyAstro.CARDINALS.map(([n, az]) => `<option value="${az}" ${Math.round(s.az) === az ? 'selected' : ''}>${n}</option>`).join('')}
                        ${SkyAstro.CARDINALS.some(([, az]) => Math.round(s.az) === az) ? '' : `<option value="${Math.round(s.az)}" selected>${Math.round(s.az)}° (vue de la carte)</option>`}
                    </select></label>
                <label class="f"><span class="f-label">Hauteur du regard (°)</span>
                    <input class="input" type="number" min="-20" max="90" ${B('site.alt', 'num', 'data-refresh="card"')} value="${s.alt}"></label>
            </div>` : ''}
            <small class="hint">${s.date ? esc(skySiteSummary(s)) : 'Choisissez la date.'}${q.target && q.target.body ? ` · ${esc(q.target.name)} suit la date.` : ''}</small>` : ''}
        </div>`;
}

// Astre du Système solaire choisi comme objet : sa position suit la date
function skyRefreshBody(q) {
    if (!q.target || !q.target.body || !q.site || !q.site.date || typeof SkyAstro === 'undefined') return;
    const b = SkyAstro.body(q.target.body, q.site.date);
    if (!b) return;
    q.target.ra = Math.round(b.ra * 100) / 100;
    q.target.dec = Math.round(b.dec * 100) / 100;
    if (!q.scoring && q.view) { q.view.ra = q.target.ra; q.view.dec = q.target.dec; }
}

document.addEventListener('change', e => {
    const date = e.target.closest && e.target.closest('[data-sky-date]');
    if (date) {
        const q = findQuestion(date.dataset.skyDate).q;
        q.site.date = skyIsoFromLocal(date.value);
        skyRefreshBody(q);
        touch();
        rerenderCard(q.id);
        return;
    }
    const place = e.target.closest && e.target.closest('[data-sky-place]');
    if (place) {
        const q = findQuestion(place.dataset.skyPlace).q;
        const p = SkyAstro.PLACES[Number(place.value)];
        if (!p || place.value === '') { q.site.place = ''; touch(); return; }
        q.site.place = p[0]; q.site.lat = p[1]; q.site.lon = p[2];
        touch();
        rerenderCard(q.id);
        return;
    }
    const con = e.target.closest && e.target.closest('[data-trace-con]');
    if (con) traceSetConstellation(findQuestion(con.dataset.traceCon).q, con.value);
});

Object.assign(ACTIONS, {
    // Tracé habituel ou complet : les traits à retrouver sont recalculés
    'trace-figure': el => {
        const q = findQuestion(el.dataset.id).q;
        q.figure = el.dataset.value === 'full' ? 'full' : 'simple';
        if (q.con) traceSetConstellation(q, q.con);
        else { touch(); rerenderCard(q.id); }
    },
    'sky-now': el => {
        const q = findQuestion(el.dataset.id).q;
        q.site.date = new Date().toISOString().slice(0, 16) + 'Z';
        skyRefreshBody(q); touch(); rerenderCard(q.id);
    },
    'sky-tonight': el => {
        const q = findQuestion(el.dataset.id).q;
        const d = new Date(); d.setHours(22, 0, 0, 0);
        q.site.date = d.toISOString().slice(0, 16) + 'Z';
        skyRefreshBody(q); touch(); rerenderCard(q.id);
    },
    // Quel astre ? : propositions remplies automatiquement (le nom de l'astre + des astres du même genre)
    'skyid-auto': el => {
        const q = findQuestion(el.dataset.id).q;
        const name = (q.target.name || '').trim();
        if (!name) { showToast("Choisissez d'abord l'astre dans le catalogue.", 'warn'); return; }
        SkyMap.load().then(D => {
            let pool;
            if (q.target.body) pool = Object.values(QF.SKY_BODIES);
            else if (/^(M|NGC|IC)\s?\d|\((M|NGC |IC )\d+\)$/.test(name)) pool = D.dso.filter(o => o[6] === 'M' && o[1]).map(o => String(o[1]).replace(/^.+? \((.+)\)$/, '$1'));
            else if (D.cons.some(c => c[1] === name)) pool = D.cons.map(c => c[1]);
            else pool = D.names.filter(s => s[2] < 2.6).map(s => s[3]);
            const others = shuffleList(pool.filter(n => n && n !== name && !n.includes(name) && !name.includes(n))).slice(0, 3);
            q.choices = [{ text: name, correct: true }].concat(others.map(text => ({ text, correct: false })));
            touch();
            rerenderCard(q.id);
        });
    }
});
function shuffleList(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// Carte de l'éditeur + recherche dans le catalogue (même balisage que la carte du ciel)
function skyPickerHtml(q, label) {
    const placed = q.target.ra != null;
    return `
        <div class="f f-wide sky-pick"><span class="f-label">${label}</span>
            <div class="sky-search">
                <input class="input" type="search" data-sky-search="${q.id}" autocomplete="off" spellcheck="false" placeholder="Chercher : Véga, Jupiter, M42, Pléiades…">
                <ul class="sky-results" data-sky-results="${q.id}" hidden></ul>
            </div>
            <small class="hint" data-sky-chosen="${q.id}">${skyChosenText(q)}</small></div>
        <div class="f f-wide"><span class="f-label">Carte <span class="muted">(glisser, molette pour zoomer, clic pour choisir une position)</span></span>
            <div class="sky-editor-map"><canvas data-sky-q="${q.id}" data-sky-mode="edit" aria-label="Carte du ciel de l'éditeur"></canvas></div>
            <div class="sky-ed-tools">
                <button type="button" class="btn btn-ghost btn-sm" data-act="sky-center" data-id="${q.id}" ${placed ? '' : 'disabled'}>Centrer sur l'astre</button>
            </div></div>`;
}

// Libellé d'une magnitude limite
function skyMagLabel(m) {
    const n = String(m).replace('.', ',');
    return n + ({ 2: ' (très brillantes seulement)', 3: ' (les plus brillantes)', 4: ' (ciel de ville)', 5: ' (ciel de banlieue)', 6: ' (toutes, ciel noir)' }[m] || '');
}

function skyShowHtml(q, skip) {
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    const sh = q.show;
    return `
        <label class="f"><span class="f-label">Étoiles jusqu'à la magnitude</span>
            <select class="input" ${B('show.mag', 'num', 'data-refresh="card"')}>
                ${QF.SKY_MAGS.map(m => `<option value="${m}" ${sh.mag === m ? 'selected' : ''}>${skyMagLabel(m)}</option>`).join('')}
            </select>
            <small class="hint">Plus le nombre est grand, plus on voit d'étoiles faibles (6 = ciel noir à la campagne, 4 = ciel de ville).</small></label>
        <div class="f f-wide"><span class="f-label">Sur la carte</span>
            <div class="sky-show">
                ${Object.entries(QF.SKY_SHOW).filter(([k]) => !(skip || []).includes(k)).map(([k, l]) => `<label class="check-inline"><input type="checkbox" ${B('show.' + k, 'bool', 'data-refresh="card"')} ${sh[k] ? 'checked' : ''}> ${l}</label>`).join('')}
            </div></div>`;
}

// « Quel est cet astre ? »
function skyIdBlockHtml(q) {
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    const v = q.view, eye = v.mode === 'eyepiece';
    const text = q.answerMode === 'text';
    return `
        ${skySiteHtml(q)}
        ${skyPickerHtml(q, 'Astre à entourer')}
        <label class="f f-wide"><span class="f-label">Nom de l'astre <span class="muted">(affiché avec la réponse)</span></span>
            <input class="input" ${B('target.name', 'text', 'data-refresh="head"')} value="${valueAttr(q.target.name)}" maxlength="80" placeholder="ex. Bételgeuse"></label>
        <div class="f"><span class="f-label">Vue sur l'écran</span>
            <div class="seg">
                ${segBtn('question', q.id, 'view.mode', 'fixed', 'Carte', v.mode)}
                ${segBtn('question', q.id, 'view.mode', 'eyepiece', 'Oculaire', v.mode)}
            </div>
            <small class="hint">${eye ? "Comme dans un télescope : champ rond, l'astre au centre." : "Carte centrée sur l'astre, qui est entouré."}</small></div>
        <label class="f"><span class="f-label">Champ (degrés)</span>
            <input class="input" type="number" min="${eye ? 1 : 10}" max="${eye ? 30 : 180}" ${B('view.fov', 'int', 'data-refresh="card"')} value="${v.fov}">
            <small class="hint">${eye ? '1 à 2 = fort grossissement, 5 = jumelles.' : '20 = une constellation, 60 = un grand morceau de ciel.'}</small></label>
        ${skyShowHtml(q)}
        <div class="f f-wide"><span class="f-label">Réponse sur le téléphone</span>
            <div class="seg">
                ${segBtn('question', q.id, 'answerMode', 'qcm', 'QCM', q.answerMode)}
                ${segBtn('question', q.id, 'answerMode', 'text', 'Réponse libre', q.answerMode)}
            </div></div>
        ${text ? `
        <label class="f f-wide"><span class="f-label">Réponse attendue</span>
            <input class="input" ${B('a', 'text', 'data-refresh="head"')} value="${valueAttr(q.a)}" maxlength="120" placeholder="${valueAttr(q.target.name || 'ex. Bételgeuse')} (vide = nom de l'astre)"></label>
        <label class="f f-wide"><span class="f-label">Autres réponses acceptées <span class="muted">(une par ligne)</span></span>
            <textarea class="input" rows="2" ${B('accept', 'lines')} maxlength="1500" placeholder="ex. Alpha Orionis">${esc((q.accept || []).join('\n'))}</textarea></label>`
        : `${qcmBlockHtml(q)}
        <div class="f f-wide"><button type="button" class="btn btn-ghost btn-xs" data-act="skyid-auto" data-id="${q.id}">✨ Remplir les propositions (l'astre + 3 au hasard)</button></div>`}`;
}

// « Tracer la constellation »
function traceBlockHtml(q) {
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    const D = window.SKY_DATA;
    if (!D) SkyMap.load().then(() => rerenderCard(q.id)).catch(() => { });
    const cons = D ? D.cons.slice().sort((a, b) => a[1].localeCompare(b[1], 'fr')) : [];
    const v = q.view;
    const n = q.lines.length;
    return `
        <label class="f f-wide"><span class="f-label">Constellation à tracer</span>
            <select class="input" data-trace-con="${q.id}" ${D ? '' : 'disabled'}>
                <option value="">${D ? '— choisir —' : 'Chargement du catalogue…'}</option>
                ${cons.filter(c => D.lines[c[0]]).map(c => `<option value="${c[0]}" ${q.con === c[0] ? 'selected' : ''}>${esc(c[1])}</option>`).join('')}
            </select>
            <small class="hint">${n ? `${n} trait${n > 1 ? 's' : ''} à retrouver (en vert sur la carte). Le joueur touche une étoile, puis la suivante.` : 'Les traits sont repris du tracé habituel de la constellation.'}</small></label>
        <div class="f f-wide"><span class="f-label">Tracé</span>
            <div class="seg">
                <button type="button" class="seg-btn ${q.figure !== 'full' ? 'on' : ''}" aria-pressed="${q.figure !== 'full'}" data-act="trace-figure" data-id="${q.id}" data-value="simple">Habituel (comme dans Stellarium)</button>
                <button type="button" class="seg-btn ${q.figure === 'full' ? 'on' : ''}" aria-pressed="${q.figure === 'full'}" data-act="trace-figure" data-id="${q.id}" data-value="full">Détaillé (plus d'étoiles)</button>
            </div>
            <small class="hint">${q.figure === 'full' ? 'Tracé détaillé (proche des cartes Sky & Telescope) : plus d\'étoiles, souvent faibles ; plus long et plus difficile.' : 'La figure que l\'on reconnaît d\'habitude, celle du logiciel Stellarium (pentagone du Cocher, cerf-volant du Bouvier…).'}</small></div>
        <div class="f f-wide"><span class="f-label">Carte <span class="muted">(glisser, molette pour zoomer)</span></span>
            <div class="sky-editor-map"><canvas data-sky-q="${q.id}" data-sky-mode="edit" aria-label="Carte du ciel de l'éditeur"></canvas></div>
            <div class="sky-ed-tools">
                <button type="button" class="btn btn-secondary btn-sm" data-act="sky-use-view" data-id="${q.id}">Utiliser cette vue pour les joueurs</button>
            </div></div>
        <div class="f"><span class="f-label">Vue du joueur</span>
            <div class="seg">
                ${segBtn('question', q.id, 'view.mode', 'fixed', 'Champ fixe', v.mode)}
                ${segBtn('question', q.id, 'view.mode', 'free', 'Carte libre', v.mode)}
            </div></div>
        <label class="f"><span class="f-label">Champ (degrés)</span>
            <input class="input" type="number" min="10" max="180" ${B('view.fov', 'int', 'data-refresh="card"')} value="${v.fov}"></label>
        ${skyShowHtml(q, ['lines'])}
        ${skySiteHtml(q)}
        <div class="f f-wide"><span class="f-label">Points</span>
            <div class="seg">
                ${segBtn('question', q.id, 'scoring.mode', 'partial', 'À chaque bon trait', q.scoring.mode)}
                ${segBtn('question', q.id, 'scoring.mode', 'exact', 'Tout ou rien', q.scoring.mode)}
            </div>
            <small class="hint">${q.scoring.mode === 'exact' ? 'Les points seulement pour un tracé parfait.' : 'Points selon la part de bons traits ; les traits en trop font baisser le score.'}</small></div>`;
}

// Traits d'une constellation, chaque sommet calé sur l'étoile du catalogue (le téléphone relie les étoiles du catalogue) ;
// centre et champ qui contiennent toute la figure, magnitude de l'étoile la plus faible
function traceFigure(id, mode) {
    const D = window.SKY_DATA;
    const c = D && D.cons.find(x => x[0] === id);
    const fig = c && SkyMap.figure(id, mode);
    if (!fig) return null;
    const segs = fig.segs.map(sg => [sg[0], sg[1], sg[3], sg[4]]);
    const pts = fig.segs.flatMap(sg => [[sg[0], sg[1], sg[2]], [sg[3], sg[4], sg[5]]]);
    const faintest = Math.max(0, ...pts.map(p => p[2]));
    const R = Math.PI / 180;
    let x = 0, y = 0, z = 0;
    pts.forEach(p => { x += Math.cos(p[1] * R) * Math.cos(p[0] * R); y += Math.cos(p[1] * R) * Math.sin(p[0] * R); z += Math.sin(p[1] * R); });
    const center = { ra: Math.round((((Math.atan2(y, x) / R) % 360) + 360) % 360 * 100) / 100, dec: Math.round(Math.atan2(z, Math.hypot(x, y)) / R * 100) / 100 };
    const far = Math.max(...pts.map(p => QF.skyDistance(center, { ra: p[0], dec: p[1] })));
    return { id, name: c[1], lines: segs.slice(0, 80), center, fov: Math.max(20, Math.min(70, Math.round(far * 2.6))), faintest };
}

function traceSetConstellation(q, id) {
    if (!window.SKY_DATA) return;
    const fig = traceFigure(id, q.figure);
    if (!fig) { q.con = ''; q.conName = ''; q.lines = []; touch(); rerenderCard(q.id); return; }
    q.con = id;
    q.conName = fig.name;
    q.lines = fig.lines;
    q.view.ra = fig.center.ra; q.view.dec = fig.center.dec;
    q.view.fov = fig.fov;
    q.show.mag = Math.min(6, Math.max(q.show.mag, Math.ceil(fig.faintest * 2) / 2));
    if (!q.q.trim()) q.q = `Reliez les étoiles de la constellation : ${fig.name}.`;
    skyEditorViews.set(q.id, { ra: fig.center.ra, dec: fig.center.dec, fov: q.view.fov + 10 });
    touch();
    rerenderCard(q.id);
}

// Branchement dans le formulaire et l'aperçu de l'éditeur
const extraTypeBlockHtmlSkyBase = extraTypeBlockHtml;
window.extraTypeBlockHtml = function (q, type) {
    if (type === 'skyid') return skyIdBlockHtml(q);
    if (type === 'trace') return traceBlockHtml(q);
    return extraTypeBlockHtmlSkyBase(q, type);
};

// Passage en oculaire : un champ de télescope (5° par défaut), pas une demi-carte du ciel
const actionSetSkyBase = ACTIONS.set;
ACTIONS.set = (el, e) => {
    actionSetSkyBase(el, e);
    if (el.dataset.scope !== 'question' || el.dataset.path !== 'view.mode') return;
    const found = findQuestion(el.dataset.id);
    if (!found) return;
    const q = found.q;
    if (q.view.mode === 'eyepiece' && q.view.fov > 30) { q.view.fov = 5; touch(); rerenderCard(q.id); }
    else if (q.view.mode !== 'eyepiece' && q.view.fov < 10) { q.view.fov = q.scoring ? 60 : 30; touch(); rerenderCard(q.id); }
};

// =====================================================================
// « Le ciel de ce soir » : manche mixte générée pour une date et un lieu
// (phase de la Lune, planètes visibles, la Lune et les planètes à placer, une étoile brillante à reconnaître,
// une constellation haute dans le ciel à tracer). Tout est calculé ici, sans Internet.
// =====================================================================
function tonightQuestions(dateIso, place) {
    const D = window.SKY_DATA;
    const [placeName, lat, lon] = place;
    const obs = SkyAstro.observer(dateIso, lat, lon);
    const bodies = SkyAstro.bodies(dateIso);
    const hor = b => obs.toHor(b.ra, b.dec);
    const when = new Date(dateIso).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const site = extra => Object.assign(QF.newSite(), { on: true, date: dateIso, lat, lon, place: placeName, horizon: true }, extra || {});
    const lookAt = h => ({ az: Math.round(h.az / 45) * 45 % 360, alt: Math.max(15, Math.min(60, Math.round(h.alt))) });
    const qcm = (text, right, wrong, extra) => {
        const q = QF.newQuestion('qcm', true);
        q.q = text;
        q.choices = shuffleList([{ text: right, correct: true }].concat(wrong.slice(0, 3).map(t => ({ text: t, correct: false }))));
        return Object.assign(q, extra || {});
    };
    const out = [];
    const moon = bodies.find(b => b.id === 'moon');
    const moonH = hor(moon);
    const phase = SkyAstro.moonPhaseName(dateIso);
    out.push(qcm(`Quelle est la phase de la Lune ce ${when} ?`, phase, shuffleList(SkyAstro.PHASES.filter(p => p !== phase)),
        { d: `La Lune est éclairée à ${Math.round(moon.phase * 100)} % (${Math.round(moon.age)} jours après la nouvelle lune).` }));
    const tf = QF.newQuestion('truefalse', true);
    tf.q = `À ${placeName}, ce ${when}, la Lune est au-dessus de l'horizon.`;
    tf.answer = moonH.alt > 0;
    tf.d = moonH.alt > 0 ? `Elle est à ${Math.round(moonH.alt)}° de hauteur, vers ${SkyAstro.cardinalOf(moonH.az)}.` : 'Elle est couchée (ou pas encore levée).';
    out.push(tf);
    if (moonH.alt > 3) {
        const q = QF.newQuestion('sky', true);
        q.q = 'Placez la Lune dans le ciel de ce soir.';
        q.target = { ra: Math.round(moon.ra * 100) / 100, dec: Math.round(moon.dec * 100) / 100, name: 'Lune', body: 'moon' };
        q.site = site(lookAt(moonH));
        q.view = { mode: 'free', ra: q.target.ra, dec: q.target.dec, fov: 110 };
        q.show = Object.assign(q.show, { conNames: false, planets: false });
        q.scoring = { mode: 'zone', radius: 10, outer: 30 };
        q.difficulty = 2;
        out.push(q);
    }
    // Planètes visibles à l'œil nu (au-dessus de 5°, Soleil couché)
    const naked = bodies.filter(b => ['mercury', 'venus', 'mars', 'jupiter', 'saturn'].includes(b.id));
    const sunAlt = hor(bodies[0]).alt;
    const up = naked.filter(b => hor(b).alt > 5 && sunAlt < -4).sort((a, b) => a.mag - b.mag);
    const down = naked.filter(b => !up.includes(b));
    if (up.length && down.length) {
        out.push(qcm(`Laquelle de ces planètes peut-on voir à ${placeName} ce ${when} ?`, up[0].name, shuffleList(down.map(b => b.name)),
            { d: `Visibles : ${up.map(b => `${b.name} (vers ${SkyAstro.cardinalOf(hor(b).az)})`).join(', ')}.` }));
    }
    up.slice(0, 2).forEach(b => {
        const q = QF.newQuestion('sky', true);
        q.q = `Placez ${b.name} dans le ciel de ce soir.`;
        q.target = { ra: Math.round(b.ra * 100) / 100, dec: Math.round(b.dec * 100) / 100, name: b.name, body: b.id };
        q.site = site(lookAt(hor(b)));
        q.view = { mode: 'free', ra: q.target.ra, dec: q.target.dec, fov: 110 };
        q.show = Object.assign(q.show, { conNames: false, planets: false });
        q.scoring = { mode: 'zone', radius: 8, outer: 30 };
        q.difficulty = 2;
        out.push(q);
    });
    // Étoile brillante, haute dans le ciel
    const bright = D.names.filter(s => s[2] < 1.6).map(s => ({ ra: s[0], dec: s[1], mag: s[2], name: s[3], h: obs.toHor(s[0], s[1]) }));
    const star = bright.filter(s => s.h.alt > 25).sort((a, b) => b.h.alt - a.h.alt)[0];
    if (star) {
        const q = QF.newQuestion('skyid', true);
        q.q = 'Quelle est cette étoile brillante, haute dans le ciel ce soir ?';
        q.target = { ra: star.ra, dec: star.dec, name: star.name, body: '' };
        q.site = site({ az: Math.round(star.h.az), alt: Math.round(star.h.alt) });
        q.view = { mode: 'fixed', ra: star.ra, dec: star.dec, fov: 60 };
        q.choices = shuffleList([{ text: star.name, correct: true }].concat(shuffleList(bright.filter(s => s.name !== star.name)).slice(0, 3).map(s => ({ text: s.name, correct: false }))));
        q.d = `${star.name} est à ${Math.round(star.h.alt)}° de hauteur, vers ${SkyAstro.cardinalOf(star.h.az)}.`;
        out.push(q);
    }
    // Constellation (parmi les plus connues) la plus haute dans le ciel
    const con = D.cons.filter(c => c[4] === 1 && D.lines[c[0]]).map(c => ({ c, h: obs.toHor(c[2], c[3]) })).filter(x => x.h.alt > 30).sort((a, b) => b.h.alt - a.h.alt)[0];
    const fig = con && traceFigure(con.c[0], 'simple');
    if (fig) {
        const q = QF.newQuestion('trace', true);
        q.q = `Reliez les étoiles de la constellation : ${fig.name}.`;
        q.con = fig.id; q.conName = fig.name; q.lines = fig.lines; q.figure = 'simple';
        const h = obs.toHor(fig.center.ra, fig.center.dec);
        q.site = site({ az: Math.round(h.az), alt: Math.round(h.alt) });
        q.view = { mode: 'fixed', ra: fig.center.ra, dec: fig.center.dec, fov: fig.fov };
        q.show.mag = Math.min(6, Math.max(5, Math.ceil(fig.faintest * 2) / 2));
        q.difficulty = 3;
        out.push(q);
    }
    return { questions: out, sunAlt, when };
}

function showTonightModal() {
    const d = new Date(); d.setHours(22, 0, 0, 0);
    openModal(`
        <h2>Le ciel de ce soir</h2>
        <p class="muted">Une manche mixte calculée pour une date et un lieu : phase de la Lune, planètes visibles, la Lune et les planètes à placer dans le ciel, une étoile brillante à reconnaître, une constellation à tracer. Vous pourrez tout modifier ensuite.</p>
        <div class="form-grid">
            <label class="f"><span class="f-label">Date et heure de la soirée</span>
                <input class="input" type="datetime-local" id="tonight-date" value="${skyLocalInput(d.toISOString())}"></label>
            <label class="f"><span class="f-label">Lieu</span>
                <select class="input" id="tonight-place">${SkyAstro.PLACES.map(([n], i) => `<option value="${i}">${esc(n)}</option>`).join('')}</select></label>
        </div>
        <p class="hint" id="tonight-summary"></p>
        <div class="modal-actions">
            <button class="btn btn-ghost" data-act="modal-close">Annuler</button>
            <button class="btn btn-primary" data-act="sky-tonight-create">Créer la manche</button>
        </div>`);
    const upd = () => {
        const iso = skyIsoFromLocal(document.getElementById('tonight-date').value);
        const p = SkyAstro.PLACES[Number(document.getElementById('tonight-place').value)];
        document.getElementById('tonight-summary').textContent = iso && p ? 'Ce soir-là, ' + skySiteSummary({ date: iso, lat: p[1], lon: p[2] }) + '.' : '';
    };
    ['tonight-date', 'tonight-place'].forEach(id => document.getElementById(id).addEventListener('change', upd));
    upd();
    SkyMap.load().catch(() => { });
}

Object.assign(ACTIONS, {
    'sky-tonight-open': () => { closeModal(); showTonightModal(); },
    'sky-tonight-create': () => {
        const iso = skyIsoFromLocal(document.getElementById('tonight-date').value);
        const place = SkyAstro.PLACES[Number(document.getElementById('tonight-place').value)];
        if (!iso || !place) { showToast('Choisissez la date et le lieu.', 'warn'); return; }
        SkyMap.load().then(() => {
            const gen = tonightQuestions(iso, place);
            const round = QF.newRound('mixed');
            round.title = 'Le ciel de ce soir';
            round.intro = `Le ciel de ${place[0]}, ce ${gen.when}. Levez les yeux !`;
            round.questions = gen.questions;
            state.quiz.rounds.push(round);
            closeModal();
            touch();
            navigate(round.id);
            showToast(`${gen.questions.length} questions créées${gen.sunAlt > -6 ? " (attention : il fait encore jour à cette heure-là)" : ''}.`, 'ok');
        }).catch(err => showToast(err.message, 'error'));
    }
});

// Dans le choix du type de manche : la manche générée, avec la famille « Le ciel »
const showTypePickerSkyBase = window.showTypePicker;
window.showTypePicker = function () {
    showTypePickerSkyBase();
    const grid = [...document.querySelectorAll('#modal-root .tp-group')].find(g => g.querySelector('[data-type="sky"]'));
    if (!grid) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'type-card tc-tonight';
    b.dataset.act = 'sky-tonight-open';
    b.innerHTML = `<span class="tc-bar type-sky" aria-hidden="true"></span><strong>✨ Le ciel de ce soir</strong><span class="type-sketch">Manche calculée<i aria-hidden="true">→</i>date + lieu</span>`;
    grid.querySelector('.type-grid').appendChild(b);
};
