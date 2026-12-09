// js/match-board.js
// ---------------------------------------------------------------------------
// Question « Associer » : deux colonnes d'étiquettes reliées par des traits.
// Partagé entre le téléphone (le joueur relie à la main) et l'écran de jeu
// (les bonnes associations se tracent à la révélation).
//
// MatchBoard.create(conteneur, {
//     left:  ['Mars', 'Jupiter', …],                       // colonne de gauche, dans l'ordre
//     right: [{ i: 2, text: 'Titan' }, …],                  // colonne de droite (i = paire d'origine)
//     value: [i | null, …],                                  // lien de chaque élément de gauche (i de droite)
//     interactive: true,                                     // le joueur relie (glisser ou toucher deux étiquettes)
//     onChange: value => …,                                  // à chaque lien ajouté ou retiré
//     links: [{ l: 0, r: 2, state: 'ok' | 'bad' | 'missing' }], // affichage seul (correction)
//     animate: true                                          // les traits se dessinent
// }) → { getValue(), setValue(v), clear(), destroy() }
//
// Interaction : glisser une étiquette jusqu'à une étiquette de l'autre colonne, ou toucher l'une
// puis l'autre. Glisser un lien existant dans le vide le retire. Chaque élément n'a qu'un partenaire.
// ---------------------------------------------------------------------------
(function () {
    'use strict';

    const NS = 'http://www.w3.org/2000/svg';
    const COLORS = ['#f5b041', '#5dade2', '#58d68d', '#ec7063', '#af7ac5', '#48c9b0', '#f0e68c', '#ff9ff3'];

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }
    function svgEl(tag, attrs) {
        const e = document.createElementNS(NS, tag);
        Object.keys(attrs || {}).forEach(k => e.setAttribute(k, attrs[k]));
        return e;
    }

    function create(container, opts) {
        const left = Array.isArray(opts.left) ? opts.left : [];
        const right = Array.isArray(opts.right) ? opts.right : [];
        const interactive = !!opts.interactive;
        let value = left.map((_, k) => (opts.value && opts.value[k] != null && right.some(r => r.i === opts.value[k])) ? opts.value[k] : null);
        let selected = null;   // { side: 'l' | 'r', key }
        let drag = null;       // { side, key, id, x0, y0, moved }

        const board = el('div', 'mb' + (interactive ? ' mb-interactive' : '') + (opts.animate ? ' mb-animate' : ''));
        const colL = el('div', 'mb-col mb-left');
        const colR = el('div', 'mb-col mb-right');
        const svg = svgEl('svg', { class: 'mb-lines', 'aria-hidden': 'true' });
        const temp = svgEl('path', { class: 'mb-temp' });
        const leftItems = left.map((text, k) => {
            const b = el(interactive ? 'button' : 'div', 'mb-item', text);
            if (interactive) b.type = 'button';
            b.dataset.side = 'l';
            b.dataset.key = String(k);
            b.style.setProperty('--mb-color', COLORS[k % COLORS.length]);
            colL.appendChild(b);
            return b;
        });
        const rightItems = right.map(r => {
            const b = el(interactive ? 'button' : 'div', 'mb-item', r.text);
            if (interactive) b.type = 'button';
            b.dataset.side = 'r';
            b.dataset.key = String(r.i);
            colR.appendChild(b);
            return b;
        });
        board.append(colL, svg, colR);
        container.appendChild(board);

        const itemOf = (side, key) => side === 'l' ? leftItems[key] : rightItems.find(b => Number(b.dataset.key) === key);
        const leftOfRight = ri => value.findIndex(v => v === ri);

        // Points d'ancrage : bord intérieur de chaque étiquette, au milieu
        function anchor(item, side) {
            const b = board.getBoundingClientRect(), r = item.getBoundingClientRect();
            return { x: (side === 'l' ? r.right : r.left) - b.left, y: r.top + r.height / 2 - b.top };
        }
        function curve(a, b) {
            const dx = Math.max(20, Math.abs(b.x - a.x) * 0.45);
            const sa = a.x <= b.x ? 1 : -1;
            return `M${a.x},${a.y} C${a.x + dx * sa},${a.y} ${b.x - dx * sa},${b.y} ${b.x},${b.y}`;
        }

        function linkList() {
            if (Array.isArray(opts.links)) return opts.links;
            return value.map((r, l) => r == null ? null : { l, r, state: '' }).filter(Boolean);
        }

        function draw() {
            const w = board.clientWidth, h = board.clientHeight;
            svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
            svg.setAttribute('width', w);
            svg.setAttribute('height', h);
            [...svg.querySelectorAll('.mb-link, .mb-dot')].forEach(n => n.remove());
            leftItems.concat(rightItems).forEach(b => { b.classList.remove('linked', 'ok', 'bad'); b.style.removeProperty('--mb-link'); });
            linkList().forEach((lk, n) => {
                const a = leftItems[lk.l], b = itemOf('r', lk.r);
                if (!a || !b) return;
                const color = (lk.state === 'ok' || lk.state === 'missing') ? 'var(--ok, #9ADBB0)' : lk.state === 'bad' ? 'var(--ko, #F2A39A)' : COLORS[lk.l % COLORS.length];
                const pa = anchor(a, 'l'), pb = anchor(b, 'r');
                const path = svgEl('path', { class: 'mb-link' + (lk.state ? ' ' + lk.state : ''), d: curve(pa, pb) });
                path.style.stroke = color;
                if (opts.animate) path.style.animationDelay = (n * 0.18) + 's';
                svg.appendChild(path);
                [pa, pb].forEach(p => { const c = svgEl('circle', { class: 'mb-dot' + (lk.state ? ' ' + lk.state : ''), cx: p.x, cy: p.y, r: 5 }); c.style.fill = color; svg.appendChild(c); });
                if (lk.state !== 'missing') {
                    [a, b].forEach(it => { it.classList.add('linked'); if (lk.state) it.classList.add(lk.state); it.style.setProperty('--mb-link', color); });
                }
            });
            svg.appendChild(temp);
            leftItems.concat(rightItems).forEach(b => b.classList.toggle('selected', !!selected && b === itemOf(selected.side, selected.key)));
        }

        function changed() {
            draw();
            if (typeof opts.onChange === 'function') opts.onChange(value.slice());
        }

        function link(l, r) {
            value = value.map(v => v === r ? null : v);
            value[l] = r;
            selected = null;
            if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { } }
            changed();
        }
        function unlink(side, key) {
            if (side === 'l') value[key] = null;
            else value = value.map(v => v === key ? null : v);
        }
        const isLinked = (side, key) => side === 'l' ? value[key] != null : leftOfRight(key) >= 0;

        // Toucher (sans glisser) : sélectionner, puis toucher l'autre colonne pour relier
        function tap(side, key) {
            if (selected && selected.side !== side) {
                const l = side === 'l' ? key : selected.key, r = side === 'r' ? key : selected.key;
                link(l, r);
                return;
            }
            if (selected && selected.side === side && selected.key === key) {
                // Second toucher sur la même étiquette : on retire son lien
                if (isLinked(side, key)) { unlink(side, key); selected = null; changed(); return; }
                selected = null;
            } else selected = { side, key };
            draw();
        }

        function targetAt(x, y) {
            const hit = document.elementFromPoint(x, y);
            const item = hit && hit.closest && hit.closest('.mb-item');
            return item && board.contains(item) ? item : null;
        }

        function onDown(e) {
            const item = e.target.closest('.mb-item');
            if (!item || item.disabled || drag || (e.button != null && e.button > 0)) return;
            drag = { side: item.dataset.side, key: Number(item.dataset.key), id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, item };
            try { board.setPointerCapture(e.pointerId); } catch (err) { }
        }
        function onMove(e) {
            if (!drag || e.pointerId !== drag.id) return;
            if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
            if (!drag.moved) { drag.moved = true; selected = null; board.classList.add('mb-dragging'); draw(); }
            e.preventDefault();
            const b = board.getBoundingClientRect();
            const a = anchor(drag.item, drag.side);
            const p = { x: e.clientX - b.left, y: e.clientY - b.top };
            temp.setAttribute('d', drag.side === 'l' ? curve(a, p) : curve(p, a));
            temp.style.stroke = drag.side === 'l' ? COLORS[drag.key % COLORS.length] : '';
            const over = targetAt(e.clientX, e.clientY);
            leftItems.concat(rightItems).forEach(it => it.classList.toggle('hover', it === over && it.dataset.side !== drag.side));
        }
        function onUp(e) {
            if (!drag || e.pointerId !== drag.id) return;
            const d = drag;
            drag = null;
            board.classList.remove('mb-dragging');
            temp.setAttribute('d', '');
            leftItems.concat(rightItems).forEach(it => it.classList.remove('hover'));
            if (e.type === 'pointercancel') { draw(); return; }
            if (!d.moved) { tap(d.side, d.key); return; }
            const over = targetAt(e.clientX, e.clientY);
            if (over && over.dataset.side !== d.side) {
                const k = Number(over.dataset.key);
                link(d.side === 'l' ? d.key : k, d.side === 'r' ? d.key : k);
            } else if (!over && isLinked(d.side, d.key)) {
                unlink(d.side, d.key);   // Lâché dans le vide : le lien est retiré
                changed();
            } else draw();
        }
        // Clavier : Entrée / Espace sur une étiquette = toucher
        function onClick(e) {
            if (e.detail !== 0) return;   // les clics souris / doigt passent par pointerdown / pointerup
            const item = e.target.closest('.mb-item');
            if (item) tap(item.dataset.side, Number(item.dataset.key));
        }

        if (interactive) {
            board.addEventListener('pointerdown', onDown);
            board.addEventListener('pointermove', onMove);
            board.addEventListener('pointerup', onUp);
            board.addEventListener('pointercancel', onUp);
            board.addEventListener('click', onClick);
        }

        const ro = window.ResizeObserver ? new ResizeObserver(() => draw()) : null;
        if (ro) ro.observe(board);
        else window.addEventListener('resize', draw);
        // Les polices et la mise en page ne sont pas toujours prêtes au premier dessin
        requestAnimationFrame(draw);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (board.isConnected) draw(); });
        draw();
        // Une fois les traits dessinés, on n'anime plus (un redimensionnement redessine sans rejouer)
        if (opts.animate) setTimeout(() => board.classList.remove('mb-animate'), 900 + linkList().length * 180);

        return {
            el: board,
            getValue: () => value.slice(),
            setValue(v) { value = left.map((_, k) => (v && v[k] != null) ? v[k] : null); selected = null; draw(); },
            clear() { value = left.map(() => null); selected = null; changed(); },
            redraw: draw,
            destroy() { if (ro) ro.disconnect(); else window.removeEventListener('resize', draw); board.remove(); }
        };
    }

    window.MatchBoard = { create, COLORS };
})();
