/*
 * Ion SEO — zakładka „Schema”: JSON-LD, Microdata, RDFa (F-SCH-01) jako
 * drzewa + surowy widok + błędy parsowania, oraz Open Graph / Twitter Cards
 * z podglądem karty (F-SOC-01). Obraz og:image panel wczytuje dopiero po
 * kliknięciu (D-23) — to jedyne żądanie sieciowe w tej zakładce.
 */
(function () {
  const P = window.IonPanel;
  const { els, t, state } = P;
  const IonSEO = window.IonSEO;

  const MAX_TREE_NODES = 3000;

  // Drzewo JSON przez <details>; wszystko przez textContent.
  function tree(value, budget = { n: MAX_TREE_NODES }) {
    if (--budget.n < 0) return P.el('span', 'ion-muted', '…');
    if (value === null || typeof value !== 'object') {
      return P.el('span', `ion-json-${value === null ? 'null' : typeof value}`, JSON.stringify(value));
    }
    const isArr = Array.isArray(value);
    const entries = isArr ? value.map((v, i) => [i, v]) : Object.entries(value);
    const details = P.el('details', 'ion-json');
    details.open = true;
    const type = !isArr && (value['@type'] || value.type);
    details.appendChild(P.el('summary', null, isArr ? `[${entries.length}]` : `{${type ? ` ${[].concat(type).join(', ')} ` : ''}}`));
    const ul = P.el('ul');
    for (const [k, v] of entries) {
      const li = P.el('li');
      li.appendChild(P.el('span', 'ion-json-key', `${k}: `));
      li.appendChild(tree(v, budget));
      ul.appendChild(li);
    }
    details.appendChild(ul);
    return details;
  }

  function block(title, badges, body) {
    const card = P.el('div', 'ion-schema-block');
    const head = P.el('div', 'ion-dup-head');
    head.appendChild(P.el('strong', null, title));
    for (const [text, cls] of badges) head.appendChild(P.el('span', `ion-badge ${cls || ''}`, text));
    card.append(head, body);
    return card;
  }

  function renderJsonLd(a) {
    const box = els.schemaJsonld;
    box.textContent = '';
    if (!a.schema.jsonld.length) {
      box.appendChild(P.el('p', 'ion-muted', t('schemaNoneJsonld')));
      return;
    }
    for (const b of a.schema.jsonld) {
      const body = P.el('div');
      if (b.error) {
        body.appendChild(P.el('p', 'ion-finding error', t('jsonldError', b.error.line, b.error.col, b.error.message)));
      } else {
        body.appendChild(tree(b.data));
      }
      const raw = P.el('details', 'ion-raw');
      raw.appendChild(P.el('summary', null, t('schemaRaw')));
      raw.appendChild(P.el('pre', null, b.raw));
      body.appendChild(raw);
      const actions = P.el('div', 'ion-actions');
      const copy = P.el('button', 'ion-btn secondary', t('btnCopy'));
      P.tip(copy, 'tipCopyBlock');
      copy.type = 'button';
      copy.addEventListener('click', () => P.copyText(b.raw, els.schemaStatus));
      actions.append(copy);
      body.appendChild(actions);
      // F-SCH-03: pochodzenie bloku (surowy HTML / dodany lub zmieniony przez JS).
      const ssr = P.ssrItem(b.id);
      if (ssr) {
        const origin = P.el('p', `ion-finding ${ssr.origin === 'ssr' ? 'info' : 'warning'}`);
        origin.append(P.ssrBadge(b.id), document.createTextNode(` ${t('schemaOrigin', P.originLabel(ssr.origin))}${ssr.reason === 'gtm' ? ` — ${t('reasonGtm')}` : ''}`));
        body.insertBefore(origin, body.firstChild);
      }
      // v0.3.0 F-SCH-03: które żądanie / który skrypt dodał blok (mapa AJAX).
      const net = P.netSourceText && P.netSourceText(b.id);
      if (net) body.insertBefore(P.el('p', 'ion-finding info ion-wrap-anywhere', net), body.firstChild);
      const badges = b.types.map((x) => [x, '']);
      if (b.error) badges.push([t('badgeError'), 'err']);
      if (b.truncated) badges.push([t('badgeTruncated'), 'warn']);
      box.appendChild(block(`JSON-LD #${b.index}`, badges, body));
    }
  }

  function renderItems(container, items, label, emptyKey) {
    container.textContent = '';
    if (!items.length) {
      container.appendChild(P.el('p', 'ion-muted', t(emptyKey)));
      return;
    }
    items.forEach((it, i) => {
      const obj = IonSEO.Schema.itemToObject(it);
      container.appendChild(block(`${label} #${i + 1}`, [[IonSEO.Schema.shortType(it.type || '—'), '']], tree(obj)));
    });
  }

  function tagTable(container, list) {
    container.textContent = '';
    if (!list.length) {
      container.appendChild(P.el('p', 'ion-muted', t('valueMissing')));
      return;
    }
    const tbl = P.el('table', 'ion-table');
    for (const e of list) {
      const tr = P.el('tr');
      tr.append(P.el('td', 'ion-json-key', e.key), P.el('td', 'ion-col-url', e.value));
      tbl.appendChild(tr);
    }
    container.appendChild(tbl);
  }

  function renderCard(so) {
    const c = so.card;
    els.socialCard.textContent = '';
    const imgBox = P.el('div', 'ion-social-img');
    imgBox.appendChild(P.el('span', 'ion-muted', c.image ? t('ogImageNotLoaded') : t('ogImageMissing')));
    els.socialCard.appendChild(imgBox);
    els.socialCard.appendChild(P.el('div', 'ion-social-domain', c.domain.toUpperCase()));
    els.socialCard.appendChild(P.el('div', 'ion-social-title', c.title || t('valueMissing')));
    els.socialCard.appendChild(P.el('div', 'ion-social-desc', c.description));
    P.show(els.btnOgImage, !!c.image);
    els.ogImageInfo.textContent = c.declaredWidth || c.declaredHeight ? t('ogImageDeclared', c.declaredWidth || '?', c.declaredHeight || '?') : '';
  }

  // D-23: obraz z danych strony (og:image, v1.0.1 także obrazy z danych
  // strukturalnych — popup/modules/schemaViews.js) = żądanie do serwera obrazu,
  // wyłącznie po kliknięciu, bez referera. Jedyne miejsce `new Image()` w panelu.
  P.loadImageOnClick = function loadImageOnClick(url, onLoad, onError) {
    if (!/^https?:\/\//i.test(String(url || ''))) return null;
    const img = new Image();
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('load', () => onLoad(img));
    img.addEventListener('error', () => onError && onError(img));
    img.src = url;
    return img;
  };

  function loadOgImage() {
    const so = state.analysis && state.analysis.social;
    if (!so || !so.card.image) return;
    P.loadImageOnClick(
      so.card.image,
      (img) => {
        const box = els.socialCard.querySelector('.ion-social-img');
        box.textContent = '';
        box.appendChild(img);
        const small = img.naturalWidth < 1200 || img.naturalHeight < 630;
        els.ogImageInfo.textContent = t('ogImageLoaded', img.naturalWidth, img.naturalHeight) + (small ? ` ${t('ogImageSmall')}` : '');
      },
      () => {
        els.ogImageInfo.textContent = t('ogImageError');
      }
    );
  }

  P.views.schema = {
    render(a) {
      P.show(els.schemaPlaceholder, false);
      P.show(els.schemaResults, true);
      els.schemaTypes.textContent = '';
      // v1.4.1 (F-15): najpierw typy najwyższego poziomu ze schema.org, zagnieżdżone i obce słowniki w jednym chipie.
      const main = new Set(a.schema.mainTypes || a.schema.types.map((x) => x.type));
      for (const ty of a.schema.types.filter((x) => main.has(x.type))) els.schemaTypes.appendChild(P.el('span', 'ion-chip', `${ty.type} ×${ty.count} (${ty.sources.join(', ')})`));
      const rest = a.schema.types.filter((x) => !main.has(x.type));
      if (rest.length) {
        const chip = P.el('span', 'ion-chip zero ion-schema-rest', t('schOtherTypes', rest.length));
        chip.title = rest.map((x) => `${x.type} ×${x.count}`).join(', ');
        els.schemaTypes.appendChild(chip);
      }
      if (!a.schema.types.length) els.schemaTypes.appendChild(P.el('span', 'ion-muted', t('findSchemaNone')));
      P.renderFindings(els.schemaFindings, a.schema.findings, { related: (a.rich && a.rich.findings) || [], scopeKey: 'findingsNoneSchemaSyntax', elsewhere: !!(a.rich && a.rich.counts && a.rich.counts.warning + a.rich.counts.error > 0) });
      renderJsonLd(a);
      renderItems(els.schemaMicrodata, a.schema.microdata, 'Microdata', 'schemaNoneMicrodata');
      renderItems(els.schemaRdfa, a.schema.rdfa, 'RDFa', 'schemaNoneRdfa');
      P.renderFindings(els.socialFindings, a.social.findings);
      tagTable(els.socialOg, a.social.og);
      tagTable(els.socialTwitter, a.social.twitter);
      renderCard(a.social);
      P.renderRich(a); // v0.5.0: F-SCH-02 (popup/modules/richResults.js)
      P.renderSchemaViews(a); // v1.0.1: F-SCH-04…07 (popup/modules/schemaViews.js)
      els.schemaStatus.textContent = '';
    },
    clear() {
      P.show(els.schemaPlaceholder, true);
      P.show(els.schemaResults, false);
    },
  };

  P.bindSchemaEvents = function bindSchemaEvents() {
    els.btnOgImage.addEventListener('click', loadOgImage);
    P.bindSchemaViewEvents(); // v1.0.1: przełącznik Karty · Drzewo · Kod (zapamiętany stan)
  };
})();
