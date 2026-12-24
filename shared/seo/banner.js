/*
 * Ion SEO — ocena banera zgód (v1.3.0, F-GDPR-04): pierwsza warstwa,
 * równorzędność przycisków (rozmiar, kontrast, styl), kategorie zaznaczone
 * domyślnie, „zgoda przez dalsze korzystanie”, link do polityki, przycisk ×,
 * nakładka blokująca stronę („cookie wall”) i stały sposób zmiany decyzji.
 *
 * Czysta logika (panel). Dane mierzy content/privacyScan.js (bannerInfo /
 * reopenInfo) w przeglądarce: tekst przycisków, wymiary, kolory z
 * getComputedStyle, stan przełączników — BEZ klikania i bez sieci.
 *
 * To HEURYSTYKA z poziomem pewności (docs/05 §4): baner w ramce innej domeny,
 * w zamkniętym Shadow DOM albo pokazany z opóźnieniem nie zostanie oceniony;
 * pomiar dotyczy wyglądu w chwili odczytu. Język wpisów nie orzeka o
 * naruszeniu — „zwykle oceniane jako…”. Reguły: legalReview 'pending' (O-4).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const VERSION = 1;
  const DATE = '2026-12-21';
  // Progi (zachowawcze — zgłaszamy tylko wyraźne różnice).
  const T = { area: 1.5, font: 1.2, contrastLow: 3, contrastOk: 4.5, wall: 0.9 };

  // 'rgb(1, 2, 3)' / 'rgba(1, 2, 3, 0.5)' / '#abc' → {r, g, b, a} albo null.
  function parseColor(s) {
    s = String(s || '').trim().toLowerCase();
    let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(s);
    if (m) {
      let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      if (!Number.isFinite(a)) a = 1;
      return { r: +m[1], g: +m[2], b: +m[3], a };
    }
    m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s);
    if (m) {
      const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
    }
    if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    if (s === 'white') return { r: 255, g: 255, b: 255, a: 1 };
    if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };
    return null;
  }

  // Kolor z przezroczystością nałożony na tło (domyślnie białe).
  function blend(fg, bg) {
    const b = bg || { r: 255, g: 255, b: 255, a: 1 };
    const a = fg.a === undefined ? 1 : fg.a;
    return { r: fg.r * a + b.r * (1 - a), g: fg.g * a + b.g * (1 - a), b: fg.b * a + b.b * (1 - a), a: 1 };
  }

  function luminance(c) {
    const ch = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  }

  // Kontrast WCAG 2.x (1–21) tekstu na tle; null, gdy kolorów nie da się odczytać.
  function contrast(color, bg) {
    const fgc = parseColor(color);
    const bgc0 = parseColor(bg);
    if (!fgc || !bgc0) return null;
    const bgc = blend(bgc0);
    const f = blend(fgc, bgc);
    const l1 = luminance(f);
    const l2 = luminance(bgc);
    const r = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    return Math.round(r * 10) / 10;
  }

  const visibleBtn = (b) => b && b.w > 0 && b.h > 0 && b.visible !== false;
  const pick = (list, kind) => list.filter((b) => b.kind === kind && visibleBtn(b)).sort((a, b) => b.w * b.h - a.w * a.h)[0] || list.find((b) => b.kind === kind) || null;
  const round1 = (x) => Math.round(x * 10) / 10;

  /*
   * assess({banner, reopen, hasCmp, needConsent}) → { items:[…area 'banner'], measured:{accept, reject, ratios}, status }
   *  banner — scan.banner z content/privacyScan.js (albo null),
   *  reopen — scan.reopen (widżet / link do zmiany decyzji),
   *  hasCmp — wykryto CMP lub baner własny, needConsent — liczba usług „zwykle wymaga zgody”.
   */
  function assess(input) {
    input = input || {};
    const b = input.banner || null;
    const items = [];
    const add = (level, id, msgKey, params, extra) => items.push(Object.assign({ id, area: 'banner', level, msgKey, params: params || [], refs: REFS[id] || [] }, extra || {}));
    const out = { items, measured: null, status: 'none' };
    const ids = b && b.id ? [b.id] : [];
    if (!b || !b.found) {
      if (input.hasCmp || input.needConsent) add('hint', 'bnr-none', 'bnrNone', []);
      return out;
    }
    if (!b.visible) {
      out.status = 'hidden';
      add('fact', 'bnr-hidden', 'bnrHidden', [], { elementIds: ids });
      addReopen();
      return out;
    }
    out.status = 'visible';
    const buttons = b.buttons || [];
    const accept = pick(buttons, 'accept');
    const reject = pick(buttons, 'reject');
    const settings = pick(buttons, 'settings');
    if (!buttons.length) add('hint', 'bnr-no-buttons', 'bnrNoButtons', [], { elementIds: ids });
    // WL-03 (b): zasada zachowawcza — gdy baner ma przycisk, którego etykiety nie rozpoznano, „brak odrzucenia” to wskazówka, nie ryzyko.
    const unsure = (b.unclassified || []).filter(Boolean);
    if (accept && !reject && unsure.length) add('hint', 'bnr-no-reject', 'bnrRejectUnsure', [unsure.slice(0, 4).join(' · '), accept.text], { elementIds: ids });
    else if (accept && !reject) add('risk', 'bnr-no-reject', 'bnrNoReject', [[accept.text, settings ? settings.text : ''].filter(Boolean).join(' · ')], { elementIds: ids });
    else if (reject) add('fact', 'bnr-reject', 'bnrReject', [reject.text], { elementIds: ids });
    // Równorzędność „Akceptuj” vs „Odrzuć” (tylko gdy oba są i zostały zmierzone).
    if (accept && reject) {
      if (!visibleBtn(accept) || !visibleBtn(reject)) add('hint', 'bnr-measure', 'bnrMeasure', [], { elementIds: ids });
      else {
        const ra = accept.w * accept.h;
        const rr = reject.w * reject.h;
        // v1.6.3 (WL-29): próg porównujemy z wartością niezaokrągloną (1,49 nie staje się 1,5); do tekstu — zaokrąglona.
        const areaRaw = rr > 0 ? ra / rr : null;
        const area = areaRaw === null ? null : round1(areaRaw);
        const font = accept.fontSize && reject.fontSize ? round1(accept.fontSize / reject.fontSize) : null;
        const ca = contrast(accept.color, accept.bg);
        const cr = contrast(reject.color, reject.bg);
        out.measured = { accept: { text: accept.text, w: accept.w, h: accept.h, fontSize: accept.fontSize, contrast: ca, filled: !!accept.filled }, reject: { text: reject.text, w: reject.w, h: reject.h, fontSize: reject.fontSize, contrast: cr, filled: !!reject.filled }, area, font };
        const ev = [`${accept.text}: ${accept.w}×${accept.h} px, ${accept.fontSize || '?'} px, ${ca === null ? '?' : ca}:1${accept.filled ? ', filled' : ''}`, `${reject.text}: ${reject.w}×${reject.h} px, ${reject.fontSize || '?'} px, ${cr === null ? '?' : cr}:1${reject.filled ? ', filled' : ''}`];
        let unequal = false;
        if (areaRaw !== null && areaRaw >= T.area) {
          // Ta sama wysokość i czcionka (różnica < 10%) — przycisk jest szerszy tylko przez dłuższy napis: wskazówka, nie ryzyko.
          const sameShape = accept.h > 0 && reject.h > 0 && Math.abs(accept.h / reject.h - 1) < 0.1 && (!accept.fontSize || !reject.fontSize || Math.abs(accept.fontSize / reject.fontSize - 1) < 0.1);
          if (sameShape) add('hint', 'bnr-size', 'bnrSizeText', [accept.text, area, reject.text], { elementIds: ids, evidence: ev });
          else add('risk', 'bnr-size', 'bnrSize', [accept.text, area, reject.text], { elementIds: ids, evidence: ev });
          unequal = true;
        } else if (font !== null && font >= T.font) {
          add('hint', 'bnr-font', 'bnrFont', [accept.text, accept.fontSize, reject.text, reject.fontSize], { elementIds: ids, evidence: ev });
          unequal = true;
        }
        if (cr !== null && ca !== null && cr < T.contrastLow && ca >= T.contrastOk) {
          add('risk', 'bnr-contrast', 'bnrContrast', [reject.text, cr, accept.text, ca], { elementIds: ids, evidence: ev });
          unequal = true;
        }
        if (accept.filled && !reject.filled && !reject.border) {
          add('risk', 'bnr-style', 'bnrStyle', [accept.text, reject.text], { elementIds: ids, evidence: ev });
          unequal = true;
        }
        if (!unequal) add('fact', 'bnr-equal', 'bnrEqual', [], { evidence: ev });
      }
    }
    // Kategorie zaznaczone domyślnie (poza „niezbędnymi”).
    const toggles = (b.toggles || []).filter((x) => !x.necessary);
    const pre = toggles.filter((x) => x.checked);
    if (pre.length) add('risk', 'bnr-prechecked', 'bnrPrechecked', [pre.slice(0, 6).map((x) => x.label || '?').join(', ')], { elementIds: ids });
    else if (toggles.length) add('fact', 'bnr-toggles-ok', 'bnrTogglesOk', [toggles.length]);
    if (b.implied) add('risk', 'bnr-implied', 'bnrImplied', [], { elementIds: ids });
    if (b.policyLink) add('fact', 'bnr-policy', 'bnrPolicy', []);
    else add('hint', 'bnr-no-policy', 'bnrNoPolicy', [], { elementIds: ids });
    if (b.close) add('hint', 'bnr-close', 'bnrClose', [], { elementIds: ids });
    // Nakładka / „cookie wall”: baner zasłania ≥ 90% ekranu, nakładka nad stroną albo zablokowane przewijanie.
    const cover = typeof b.coverage === 'number' ? Math.round(b.coverage * 100) : null;
    const blocking = (cover !== null && cover >= T.wall * 100) || !!b.overlay;
    const how = [blocking && cover !== null && cover >= T.wall * 100 ? `${cover}%` : '', b.overlay ? 'overlay' : '', b.scrollLock ? 'scroll' : ''].filter(Boolean);
    if (blocking || b.scrollLock) {
      if (!reject) add('risk', 'bnr-wall', 'bnrWall', [how.join(', ')], { elementIds: ids, tokList: [0] });
      else add('fact', 'bnr-modal', 'bnrModal', [how.join(', ')], { elementIds: ids, tokList: [0] });
    }
    addReopen();
    return out;

    function addReopen() {
      const r = input.reopen || null;
      if (r && r.found) add('fact', 'bnr-reopen', 'bnrReopen', [r.text || r.how || ''], { elementIds: r.id ? [r.id] : [] });
      else if (input.hasCmp || b) add('hint', 'bnr-no-reopen', 'bnrNoReopen', []);
    }
  }

  // Odwołania (nazwy; shared/seo/privacy.js REFS) — DO WERYFIKACJI PRAWNEJ.
  const REFS = {
    'bnr-no-reject': ['edpbBanner', 'edpbConsent'],
    'bnr-size': ['edpbBanner', 'edpbDeceptive'],
    'bnr-contrast': ['edpbBanner', 'edpbDeceptive'],
    'bnr-style': ['edpbBanner', 'edpbDeceptive'],
    'bnr-font': ['edpbDeceptive'],
    'bnr-prechecked': ['planet49', 'edpbBanner'],
    'bnr-implied': ['edpbConsent', 'edpbBanner'],
    'bnr-wall': ['edpbConsent'],
    'bnr-no-reopen': ['gdpr', 'edpbBanner'],
    'bnr-no-policy': ['gdpr'],
  };

  IonSEO.Banner = { VERSION, DATE, THRESHOLDS: T, REFS, parseColor, contrast, assess };
})(typeof window !== 'undefined' ? window : self);
