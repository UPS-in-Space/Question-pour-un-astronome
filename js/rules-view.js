// js/rules-view.js : règles du jeu en cartes qui défilent (une manche à la fois, en grand)
// ---------------------------------------------------------------------------
// Sur l'écran des règles, une petite barre propose « Toutes » (la grille habituelle) ou « Une par une » :
// la carte de la manche en cours au centre, en grand, les voisines sur les côtés. On passe d'une carte à
// l'autre avec les flèches ‹ › de l'écran, les touches ← → du clavier, un clic sur une carte voisine, ou
// depuis la télécommande. Le choix est gardé sur cet ordinateur.
// ---------------------------------------------------------------------------
'use strict';

const RULES_VIEW_KEY = 'qpa_rules_view';
const rulesView = { carousel: storageGet(RULES_VIEW_KEY) === 'carousel', index: 0 };

function rulesGrid() { return currentScreen === 'rules' ? mainContent.querySelector('.rules-grid') : null; }

function applyRulesView() {
    const grid = rulesGrid();
    if (!grid) return;
    const cards = [...grid.querySelectorAll(':scope > .rule-card')];
    if (!cards.length) return;
    rulesView.index = Math.max(0, Math.min(cards.length - 1, rulesView.index));
    let bar = mainContent.querySelector('.rules-viewbar');
    if (!bar) {
        bar = document.createElement('div');
        bar.className = 'rules-viewbar';
        bar.innerHTML = `
            <div class="rv-seg" role="group" aria-label="Affichage des règles">
                <button type="button" data-rv="grid">Toutes</button>
                <button type="button" data-rv="carousel">Une par une</button>
            </div>
            <div class="rv-nav">
                <button type="button" data-rv-step="-1" aria-label="Manche précédente">‹</button>
                <span class="rv-count" aria-live="polite"></span>
                <button type="button" data-rv-step="1" aria-label="Manche suivante">›</button>
            </div>`;
        grid.parentNode.insertBefore(bar, grid);
        bar.addEventListener('click', e => {
            const mode = e.target.closest('[data-rv]');
            const step = e.target.closest('[data-rv-step]');
            if (mode) setRulesCarousel(mode.dataset.rv === 'carousel');
            if (step) stepRules(Number(step.dataset.rvStep));
        });
        grid.addEventListener('click', e => {
            if (!rulesView.carousel || e.target.closest('button')) return;
            const card = e.target.closest('.rule-card');
            const i = cards.indexOf(card);
            if (i >= 0 && i !== rulesView.index) { rulesView.index = i; applyRulesView(); syncMaster(); }
        });
    }
    bar.querySelectorAll('[data-rv]').forEach(b => {
        const on = (b.dataset.rv === 'carousel') === rulesView.carousel;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
    });
    bar.querySelector('.rv-nav').hidden = !rulesView.carousel;
    bar.querySelector('.rv-count').textContent = `${rulesView.index + 1} / ${cards.length}`;
    bar.querySelector('[data-rv-step="-1"]').disabled = rulesView.index === 0;
    bar.querySelector('[data-rv-step="1"]').disabled = rulesView.index === cards.length - 1;
    grid.classList.toggle('rules-carousel', rulesView.carousel);
    cards.forEach((c, i) => {
        const off = i - rulesView.index;
        c.style.setProperty('--off', off);
        c.classList.toggle('is-active', rulesView.carousel && off === 0);
        c.classList.toggle('far', rulesView.carousel && Math.abs(off) > 1);
        if (rulesView.carousel && off !== 0) c.setAttribute('aria-hidden', 'true'); else c.removeAttribute('aria-hidden');
    });
    if (typeof scheduleFit === 'function') scheduleFit();
}

function setRulesCarousel(on) {
    rulesView.carousel = !!on;
    storageSet(RULES_VIEW_KEY, on ? 'carousel' : 'grid');
    applyRulesView();
    syncMaster();
}

function stepRules(delta) {
    const grid = rulesGrid();
    if (!grid) return;
    const n = grid.querySelectorAll(':scope > .rule-card').length;
    if (!rulesView.carousel) { rulesView.carousel = true; storageSet(RULES_VIEW_KEY, 'carousel'); }
    rulesView.index = Math.max(0, Math.min(n - 1, rulesView.index + (delta > 0 ? 1 : -1)));
    applyRulesView();
    syncMaster();
}

// Nouvelle partie : on repart de la première manche
gameHooks.before('showRules', function () { if (currentScreen !== 'rules') rulesView.index = 0; });
gameHooks.after('afterRenderView', applyRulesView);

document.addEventListener('keydown', e => {
    if (!rulesView.carousel || !rulesGrid() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (document.querySelector('.settings-popup.open, #pause-overlay[style*="flex"]')) return;
    e.preventDefault();
    stepRules(e.key === 'ArrowRight' ? 1 : -1);
});

// Télécommande : changer d'affichage, carte précédente / suivante
const handleMasterCommandRulesBase = handleMasterCommand;
window.handleMasterCommand = function (data) {
    if (data && data.action === 'rulesView') { if (rulesGrid()) setRulesCarousel(!!data.carousel); return; }
    if (data && data.action === 'rulesStep') { stepRules(Number(data.delta)); return; }
    return handleMasterCommandRulesBase(data);
};
const extrasMasterInfoRulesBase = extrasMasterInfo;
window.extrasMasterInfo = function () {
    const info = extrasMasterInfoRulesBase();
    const grid = rulesGrid();
    const cards = grid ? [...grid.querySelectorAll(':scope > .rule-card')] : [];
    info.rules = cards.length ? {
        carousel: rulesView.carousel, index: rulesView.index, count: cards.length,
        title: (cards[rulesView.index].querySelector('h3') || {}).textContent || ''
    } : null;
    return info;
};
