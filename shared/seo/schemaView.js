/*
 * Ion SEO — dane strukturalne „po ludzku” (v1.0.1, F-SCH-04…07). Czysta logika
 * bez DOM (panel: popup/modules/schemaViews.js):
 *  - entities(schema, rich) → encje najwyższego poziomu (JSON-LD z @graph,
 *    Microdata, RDFa) połączone z wynikiem walidatora (RichResults.validate);
 *  - card(entity, index) → model czytelnej karty wg typu (F-SCH-04) i makiety
 *    „jak może wyglądać w Google” (F-SCH-05);
 *  - status(richNode) → ok | warn | error | deprecated | none;
 *  - graph(schema) → graf @id (F-SCH-06): węzły, krawędzie, osierocone, pętle,
 *    nierozwiązane odwołania, encja główna, przycięcie;
 *  - compliance(entity, rich) → zgodność z widoczną treścią prostym językiem (F-SCH-07);
 *  - summary(list, rich) → liczby do podsumowania na górze zakładki.
 * Wartości z danych to NIEZAUFANY tekst — panel wstawia je wyłącznie przez textContent.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MAX_GRAPH = 60;
  const MAX_ITEMS = 30;
  const CLIP = 300;
  const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

  const short = (t) => String(t || '').replace(/^https?:\/\/schema\.org\//i, '').replace(/^schema:/, '');
  const typesOf = (v) => [].concat((v && v['@type']) || []).map(short).filter(Boolean);
  const clip = (s, n = CLIP) => {
    s = String(s);
    return s.length > n ? s.slice(0, n) + '…' : s;
  };

  // Indeks @id → najpełniejszy węzeł (odwołania {"@id"} bez innych pól).
  function buildIndex(schema) {
    const index = new Map();
    const add = (v, depth = 0) => {
      if (!v || typeof v !== 'object' || depth > 40) return;
      if (Array.isArray(v)) return v.forEach((x) => add(x, depth + 1));
      if (typeof v['@id'] === 'string' && Object.keys(v).some((k) => k !== '@id' && k !== '@context')) {
        const cur = index.get(v['@id']);
        if (!cur || Object.keys(cur).length < Object.keys(v).length) index.set(v['@id'], v);
      }
      for (const k of Object.keys(v)) if (k !== '@context' && v[k] && typeof v[k] === 'object') add(v[k], depth + 1);
    };
    for (const b of (schema && schema.jsonld) || []) if (b.data) add(b.data);
    return index;
  }

  function deref(v, index) {
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof v['@id'] === 'string' && Object.keys(v).every((k) => k === '@id' || k === '@type') && index && index.get(v['@id'])) return index.get(v['@id']);
    return v;
  }

  // Wartość → krótki tekst (obiekt: name / text / @value / url; tablica: pierwsze).
  function text(v, index, depth = 0) {
    if (v === null || v === undefined || depth > 4) return '';
    if (Array.isArray(v)) return v.length ? text(v[0], index, depth + 1) : '';
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return clip(String(v).replace(/\s+/g, ' ').trim());
    if (typeof v === 'object') {
      const o = deref(v, index);
      for (const k of ['name', 'text', '@value', 'headline', 'url', 'contentUrl', '@id']) if (own(o, k) && typeof o[k] !== 'object') return text(o[k], index, depth + 1);
    }
    return '';
  }
  // Pola, w których Google dopuszcza HTML (odpowiedź FAQ, krok) — znaczniki
  // usuwamy do wyświetlenia; w pozostałych polach zostają jako zwykły tekst.
  const htmlText = (v, index) => text(v, index).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const texts = (v, index) => [].concat(v || []).map((x) => text(x, index)).filter(Boolean);
  const pick = (o, keys, index) => {
    for (const k of keys) {
      const parts = k.split('.');
      let cur = o;
      for (const p of parts) {
        cur = deref(Array.isArray(cur) ? cur[0] : cur, index);
        cur = own(cur, p) ? cur[p] : undefined;
      }
      const s = text(cur, index);
      if (s) return s;
    }
    return '';
  };

  // Adres obrazu (tylko http/https) — panel wczytuje go dopiero po kliknięciu.
  function imageUrl(v, index) {
    for (const x of [].concat(v || [])) {
      const o = deref(x, index);
      const u = typeof o === 'string' ? o : o && typeof o === 'object' ? o.url || o.contentUrl || o.thumbnailUrl : '';
      if (typeof u === 'string' && /^https?:\/\//i.test(u.trim())) return u.trim();
    }
    return '';
  }

  // ISO 8601 czas trwania → { h, m, s } (do napisu w panelu) albo null.
  function duration(v) {
    const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(String(v || '').trim());
    if (!m || !m.slice(1).some(Boolean)) return null;
    return { h: (parseInt(m[1] || '0', 10) * 24) + parseInt(m[2] || '0', 10), m: parseInt(m[3] || '0', 10), s: Math.round(parseFloat(m[4] || '0')) };
  }

  const AVAIL = { InStock: 'schAvailInStock', OutOfStock: 'schAvailOutOfStock', PreOrder: 'schAvailPreOrder', BackOrder: 'schAvailBackOrder', Discontinued: 'schAvailDiscontinued', LimitedAvailability: 'schAvailLimited', OnlineOnly: 'schAvailOnlineOnly', SoldOut: 'schAvailSoldOut', InStoreOnly: 'schAvailInStoreOnly' };

  // Ocena → { value, best, count, stars 0–5 (połówki) } albo null.
  function rating(v, index) {
    const r = deref([].concat(v || [])[0], index);
    if (!r || typeof r !== 'object') return null;
    const value = parseFloat(String(r.ratingValue === undefined ? '' : r.ratingValue).replace(',', '.'));
    if (!Number.isFinite(value)) return null;
    const best = parseFloat(String(r.bestRating === undefined ? '5' : r.bestRating).replace(',', '.')) || 5;
    const worst = parseFloat(String(r.worstRating === undefined ? '1' : r.worstRating).replace(',', '.'));
    const lo = Number.isFinite(worst) && worst < best ? Math.min(worst, 0) : 0;
    const stars = Math.max(0, Math.min(5, Math.round(((value - lo) / (best - lo)) * 10) / 2));
    const count = text(r.ratingCount !== undefined ? r.ratingCount : r.reviewCount, index);
    return { value: String(value), best: String(best), count, stars };
  }

  function address(v, index) {
    const a = deref([].concat(v || [])[0], index);
    if (typeof a === 'string') return clip(a);
    if (!a || typeof a !== 'object') return '';
    return ['streetAddress', 'postalCode', 'addressLocality', 'addressRegion', 'addressCountry'].map((k) => text(a[k], index)).filter(Boolean).join(', ');
  }

  function hours(v) {
    const out = [];
    for (const x of [].concat(v || []).slice(0, 14)) {
      if (typeof x === 'string') out.push(clip(x, 80));
      else if (x && typeof x === 'object') {
        const days = [].concat(x.dayOfWeek || []).map((d) => short(typeof d === 'object' ? d['@id'] || d.name : d)).join(', ');
        const span = [x.opens, x.closes].filter((s) => typeof s === 'string').join('–');
        if (days || span) out.push(clip(`${days} ${span}`.trim(), 80));
      }
    }
    return out;
  }

  function sameAs(v) {
    return [].concat(v || []).filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim())).slice(0, 20).map((u) => {
      let host = '';
      try {
        host = new URL(u.trim()).hostname.replace(/^www\./, '');
      } catch {
        host = '';
      }
      return { url: u.trim(), host };
    }).filter((x) => x.host);
  }

  function offerOf(o, index) {
    const off = deref([].concat(o.offers || [])[0], index);
    return off && typeof off === 'object' ? off : null;
  }

  // Rodzaj karty z typów encji (pierwsze dopasowanie).
  const KINDS = [
    ['product', ['Product', 'ProductGroup', 'IndividualProduct', 'ProductModel', 'Car', 'Vehicle']],
    ['article', ['Article', 'NewsArticle', 'BlogPosting', 'TechArticle', 'ScholarlyArticle', 'Report', 'SocialMediaPosting', 'DiscussionForumPosting', 'LiveBlogPosting']],
    ['faq', ['FAQPage']],
    ['howto', ['HowTo']],
    ['breadcrumb', ['BreadcrumbList']],
    ['localbusiness', ['LocalBusiness', 'Store', 'Restaurant', 'FoodEstablishment', 'Dentist', 'MedicalBusiness', 'AutomotiveBusiness', 'HealthAndBeautyBusiness', 'LodgingBusiness', 'ProfessionalService', 'HomeAndConstructionBusiness', 'LegalService', 'FinancialService', 'SportsActivityLocation', 'EntertainmentBusiness']],
    ['organization', ['Organization', 'Corporation', 'NGO', 'EducationalOrganization', 'OnlineStore', 'NewsMediaOrganization', 'GovernmentOrganization']],
    ['event', ['Event', 'MusicEvent', 'SportsEvent', 'BusinessEvent', 'EducationEvent', 'Festival', 'TheaterEvent', 'ExhibitionEvent', 'SocialEvent']],
    ['recipe', ['Recipe']],
    ['job', ['JobPosting']],
    ['video', ['VideoObject']],
    ['review', ['Review', 'CriticReview', 'AggregateRating', 'EmployerAggregateRating']],
    ['website', ['WebSite']],
    ['person', ['Person']],
  ];
  function kindOf(types, family) {
    for (const [kind, list] of KINDS) if (types.some((t) => list.includes(t))) return kind;
    if (family === 'LocalBusiness') return 'localbusiness';
    return 'generic';
  }

  // Etykiety właściwości w widoku generycznym (klucze strings.js).
  const LABELS = {
    name: 'schFName', description: 'schFDescription', url: 'schFUrl', image: 'schFImage', telephone: 'schFPhone', email: 'schFEmail',
    address: 'schFAddress', author: 'schFAuthor', datePublished: 'schFPublished', dateModified: 'schFModified', price: 'schFPrice',
    brand: 'schFBrand', sku: 'schFSku', startDate: 'schFStart', endDate: 'schFEnd', location: 'schFLocation', headline: 'schFTitle',
    publisher: 'schFPublisher', jobTitle: 'schFJobTitle', worksFor: 'schFWorksFor', uploadDate: 'schFUploaded', duration: 'schFDuration',
    priceRange: 'schFPriceRange', openingHours: 'schFHours', areaServed: 'schFArea', founder: 'schFFounder', logo: 'schFLogo',
    sameAs: 'schFSameAs', inLanguage: 'schFLanguage', keywords: 'schFKeywords', category: 'schFCategory',
  };

  const f = (labelKey, value) => (value ? { labelKey, value } : null);
  const fieldsOf = (list) => list.filter(Boolean);

  /*
   * card(entity, index) → { kind, types, title, subtitle, image, fields:[{labelKey, value, params?}],
   *   list:{kind:'faq'|'steps'|'crumbs'|'ingredients', items:[{title, text}]}|null,
   *   rating, sameAs:[{url, host}], target (SearchAction), mock|null }
   * mock: { kind, title, url, lines:[{key, params}], rating, faq:[q], crumbs:[...] }
   */
  function card(entity, index) {
    const o = entity.data;
    const types = entity.types;
    const kind = kindOf(types, entity.family);
    const name = pick(o, ['name', 'headline', 'title'], index);
    const out = { kind, types, title: name, subtitle: '', image: imageUrl(o.image || o.logo || o.thumbnailUrl, index), fields: [], list: null, rating: rating(o.aggregateRating || (kind === 'review' ? (types.includes('AggregateRating') || types.includes('EmployerAggregateRating') ? o : o.reviewRating) : null), index), sameAs: sameAs(o.sameAs), target: '', mock: null };
    const url = typeof o.url === 'string' ? o.url : '';
    if (kind === 'product') {
      const off = offerOf(o, index);
      const price = off ? pick(off, ['price', 'lowPrice', 'priceSpecification.price'], index) : '';
      const currency = off ? pick(off, ['priceCurrency', 'priceSpecification.priceCurrency'], index) : '';
      const availRaw = off ? short(text(off.availability, index)) : '';
      const avail = AVAIL[availRaw] || null;
      out.fields = fieldsOf([
        f('schFPrice', [price, currency].filter(Boolean).join(' ')),
        avail ? { labelKey: 'schFAvailability', valueKey: avail } : f('schFAvailability', availRaw),
        f('schFBrand', pick(o, ['brand'], index)),
        f('schFSku', pick(o, ['sku'], index)),
        f('schFGtin', pick(o, ['gtin', 'gtin13', 'gtin14', 'gtin12', 'gtin8', 'mpn'], index)),
        f('schFDescription', pick(o, ['description'], index)),
      ]);
      out.mock = { kind: 'product', title: name, url, price: [price, currency].filter(Boolean).join(' '), availKey: avail, rating: out.rating };
    } else if (kind === 'article') {
      const authors = texts(o.author, index).join(', ');
      out.subtitle = authors;
      out.fields = fieldsOf([f('schFAuthor', authors), f('schFPublished', pick(o, ['datePublished'], index)), f('schFModified', pick(o, ['dateModified'], index)), f('schFPublisher', pick(o, ['publisher'], index)), f('schFDescription', pick(o, ['description'], index))]);
      out.mock = { kind: 'article', title: name, url, date: pick(o, ['datePublished'], index), author: authors };
    } else if (kind === 'faq') {
      const qs = [].concat(o.mainEntity || []).map((q) => deref(q, index)).filter((q) => q && typeof q === 'object').slice(0, MAX_ITEMS);
      out.list = { kind: 'faq', items: qs.map((q) => ({ title: text(q.name, index), text: htmlText(deref([].concat(q.acceptedAnswer || q.suggestedAnswer || [])[0], index), index) })) };
      // v1.4.1 (D-157): bez makiety „jak może wyglądać w Google” — Google nie
      // pokazuje wyników FAQ od 7 maja 2026 r. (Search Central, dziennik zmian).
      out.mock = null;
    } else if (kind === 'howto') {
      out.fields = fieldsOf([f('schFTotalTime', durationText(o.totalTime)), f('schFDescription', pick(o, ['description'], index))]);
      out.list = { kind: 'steps', items: steps(o.step, index) };
    } else if (kind === 'breadcrumb') {
      const items = [].concat(o.itemListElement || []).map((x) => deref(x, index)).filter((x) => x && typeof x === 'object');
      items.sort((a, b) => (parseInt(a.position, 10) || 0) - (parseInt(b.position, 10) || 0));
      out.list = { kind: 'crumbs', items: items.slice(0, MAX_ITEMS).map((it) => ({ title: pick(it, ['name', 'item.name'], index) || text(it.item, index), text: typeof it.item === 'string' ? it.item : pick(it, ['item.@id', 'item.url'], index) })) };
      out.mock = { kind: 'breadcrumb', title: name, url, crumbs: out.list.items.map((x) => x.title) };
    } else if (kind === 'organization' || kind === 'localbusiness') {
      out.image = imageUrl(o.logo || o.image, index);
      out.fields = fieldsOf([f('schFPhone', pick(o, ['telephone', 'contactPoint.telephone'], index)), f('schFEmail', pick(o, ['email', 'contactPoint.email'], index)), f('schFAddress', address(o.address, index)), f('schFPriceRange', pick(o, ['priceRange'], index)), f('schFUrl', url)]);
      const h = hours(o.openingHoursSpecification || o.openingHours);
      if (h.length) out.list = { kind: 'hours', items: h.map((x) => ({ title: x, text: '' })) };
    } else if (kind === 'event') {
      const loc = deref([].concat(o.location || [])[0], index);
      const locText = [text(loc, index), loc && typeof loc === 'object' ? address(loc.address, index) : ''].filter(Boolean).join(' — ');
      const off = offerOf(o, index);
      out.fields = fieldsOf([f('schFStart', pick(o, ['startDate'], index)), f('schFEnd', pick(o, ['endDate'], index)), f('schFLocation', locText), f('schFPrice', off ? [pick(off, ['price', 'lowPrice'], index), pick(off, ['priceCurrency'], index)].filter(Boolean).join(' ') : ''), f('schFStatus', short(text(o.eventStatus, index)))]);
      out.mock = { kind: 'event', title: name, url, date: pick(o, ['startDate'], index), place: locText };
    } else if (kind === 'recipe') {
      out.fields = fieldsOf([f('schFAuthor', texts(o.author, index).join(', ')), f('schFTotalTime', durationText(o.totalTime || o.cookTime)), f('schFYield', pick(o, ['recipeYield'], index)), f('schFCalories', pick(o, ['nutrition.calories'], index))]);
      const ing = [].concat(o.recipeIngredient || o.ingredients || []).filter((x) => typeof x === 'string').slice(0, MAX_ITEMS);
      out.list = ing.length ? { kind: 'ingredients', items: ing.map((x) => ({ title: clip(x, 120), text: '' })) } : { kind: 'steps', items: steps(o.recipeInstructions, index) };
      out.mock = { kind: 'recipe', title: name, url, rating: out.rating, time: durationText(o.totalTime || o.cookTime) };
    } else if (kind === 'job') {
      const loc = deref([].concat(o.jobLocation || [])[0], index);
      const salary = deref([].concat(o.baseSalary || [])[0], index);
      const salText = salary && typeof salary === 'object' ? [pick(salary, ['value.value', 'value.minValue'], index), pick(salary, ['value.maxValue'], index)].filter(Boolean).join('–') + (salary.currency ? ` ${text(salary.currency, index)}` : '') : text(salary, index);
      out.title = pick(o, ['title', 'name'], index);
      out.fields = fieldsOf([f('schFHiringOrg', pick(o, ['hiringOrganization'], index)), f('schFLocation', loc && typeof loc === 'object' ? address(loc.address, index) || text(loc, index) : ''), f('schFSalary', salText.trim()), f('schFEmployment', texts(o.employmentType, index).join(', ')), f('schFPublished', pick(o, ['datePosted'], index)), f('schFValidThrough', pick(o, ['validThrough'], index))]);
      out.mock = { kind: 'job', title: out.title, url, org: pick(o, ['hiringOrganization'], index), place: out.fields.find((x) => x.labelKey === 'schFLocation') ? out.fields.find((x) => x.labelKey === 'schFLocation').value : '' };
    } else if (kind === 'video') {
      out.image = imageUrl(o.thumbnailUrl || o.thumbnail || o.image, index);
      out.fields = fieldsOf([f('schFDuration', durationText(o.duration)), f('schFUploaded', pick(o, ['uploadDate'], index)), f('schFDescription', pick(o, ['description'], index))]);
    } else if (kind === 'review') {
      out.title = name || pick(o, ['itemReviewed'], index);
      out.fields = fieldsOf([f('schFAuthor', texts(o.author, index).join(', ')), f('schFItemReviewed', pick(o, ['itemReviewed'], index)), f('schFReviewBody', pick(o, ['reviewBody'], index))]);
    } else if (kind === 'website') {
      const act = deref([].concat(o.potentialAction || [])[0], index);
      const tgt = act && typeof act === 'object' ? (typeof act.target === 'string' ? act.target : pick(act, ['target.urlTemplate'], index)) : '';
      out.target = tgt;
      out.fields = fieldsOf([f('schFUrl', url), f('schFSearch', tgt)]);
    } else if (kind === 'person') {
      out.fields = fieldsOf([f('schFJobTitle', pick(o, ['jobTitle'], index)), f('schFWorksFor', pick(o, ['worksFor'], index)), f('schFEmail', pick(o, ['email'], index)), f('schFUrl', url)]);
    } else {
      out.fields = generic(o, index);
    }
    return out;
  }

  function durationText(v) {
    const d = duration(text(v));
    if (!d) return '';
    if (d.h) return { key: 'schDurHM', params: [d.h, d.m] };
    if (d.m) return { key: 'schDurMS', params: [d.m, d.s] };
    return { key: 'schDurS', params: [d.s] };
  }

  function steps(v, index) {
    const out = [];
    const walk = (x, depth) => {
      if (out.length >= MAX_ITEMS || depth > 3 || !x) return;
      if (Array.isArray(x)) return x.forEach((y) => walk(y, depth + 1));
      const o = deref(x, index);
      if (typeof o === 'string') return out.push({ title: clip(o, 200), text: '' });
      if (!o || typeof o !== 'object') return;
      if (typesOf(o).includes('HowToSection') && o.itemListElement) return walk(o.itemListElement, depth + 1);
      out.push({ title: text(o.name, index) || htmlText(o.text, index), text: o.name ? htmlText(o.text, index) : '' });
    };
    walk(v, 0);
    return out;
  }

  // Typ nieznany: „właściwość: wartość” (bez kluczy technicznych @…).
  function generic(o, index) {
    const out = [];
    for (const k of Object.keys(o)) {
      if (k.startsWith('@') || out.length >= 25) continue;
      const v = k === 'address' ? address(o[k], index) : texts(o[k], index).slice(0, 5).join(', ');
      if (!v) continue;
      out.push(LABELS[k] ? { labelKey: LABELS[k], value: v } : { label: k, value: v });
    }
    return out;
  }

  /*
   * entities(schema, rich) → [{key, data, types, source, block, el, family, rich (węzeł walidatora|null)}]
   * Encje najwyższego poziomu: korzeń bloku / element @graph / element Microdata/RDFa.
   */
  function entities(schema, rich) {
    const R = IonSEO.RichResults;
    const all = R ? R.collectNodes(schema) : [];
    const byData = new Map(((rich && rich.nodes) || []).map((n) => [n.data, n]));
    const out = [];
    for (const n of all) {
      if (!n.top) continue;
      const r = byData.get(n.data) || null;
      out.push({ key: `${n.source}-${n.block}-${out.length}`, data: n.data, types: n.types.map(short), source: n.source, block: n.block, el: n.el, family: r ? r.family : null, rich: r });
    }
    return out;
  }

  // Status kwalifikacji z walidatora (F-SCH-05).
  function status(r) {
    if (!r || !r.family) return 'none';
    if (r.deprecated) return 'deprecated';
    if (r.issues.some((i) => i.severity === 'error')) return 'error';
    if (r.issues.some((i) => i.severity === 'warning' && (i.code === 'recommended' || i.code === 'one-of'))) return 'warn';
    return 'ok';
  }

  /*
   * compliance(entity, rich) → [{status: ok|mismatch|missing|unchecked|dom, msgKey, params, elementIds}]
   * Prosty język (bez „JSON-LD”, „węzeł” itp.).
   */
  function compliance(entity, rich) {
    const r = entity.rich;
    if (entity.source !== 'JSON-LD') return [{ status: 'dom', msgKey: 'schCmpDom', params: [], elementIds: entity.el ? [entity.el] : [] }];
    if (!rich || !rich.visibleChecked) return [{ status: 'unchecked', msgKey: 'schCmpUnchecked', params: [], elementIds: [] }];
    if (!r || !r.family) return [{ status: 'unchecked', msgKey: 'schCmpNoRules', params: [], elementIds: [] }];
    const out = [];
    for (const i of r.issues) {
      const v = i.params[0] === undefined ? '' : String(i.params[0]);
      if (i.code === 'price-not-visible') out.push({ status: 'mismatch', msgKey: 'schCmpPrice', params: [v], elementIds: [] });
      else if (i.code === 'headline-h1') out.push({ status: 'mismatch', msgKey: 'schCmpHeadline', params: [v, i.params[1] === undefined ? '' : String(i.params[1])], elementIds: [] });
      else if (i.code === 'not-visible') {
        const p = i.prop;
        const key = /acceptedAnswer/.test(p) ? 'schCmpAnswer' : /^mainEntity/.test(p) ? 'schCmpQuestion' : /^itemListElement/.test(p) ? 'schCmpCrumb' : p === 'name' ? 'schCmpName' : 'schCmpGeneric';
        out.push({ status: 'missing', msgKey: key, params: key === 'schCmpGeneric' ? [p, v] : [v], elementIds: [] });
      }
    }
    if (!out.length) out.push({ status: 'ok', msgKey: 'schCmpOk', params: [], elementIds: r.visibleIds || [] });
    else if ((r.visibleIds || []).length) out.unshift({ status: 'ok', msgKey: 'schCmpPartly', params: [], elementIds: r.visibleIds });
    return out;
  }

  // Podsumowanie: [encje, kwalifikujące się, błędy, ostrzeżenia].
  function summary(list, rich) {
    const eligible = list.filter((e) => ['ok', 'warn'].includes(status(e.rich))).length;
    const c = (rich && rich.counts) || { error: 0, warning: 0 };
    return { entities: list.length, eligible, errors: c.error || 0, warnings: c.warning || 0 };
  }

  /*
   * graph(schema) → { nodes:[{id, label, types, main, noId, orphan, level}], edges:[{from, to, prop}],
   *   unresolved:[{from, id, prop}], cycles:[[id…]], main, truncated, noIdCount }
   * Węzeł = obiekt JSON-LD z @id i treścią albo element najwyższego poziomu (bez @id).
   */
  function graph(schema) {
    const index = buildIndex(schema);
    const nodes = new Map();
    const edges = [];
    const unresolved = [];
    let truncated = false;
    let anon = 0;
    const tops = [];
    const nodeFor = (v, top) => {
      const hasId = typeof v['@id'] === 'string';
      const id = hasId ? v['@id'] : `_:${++anon}`;
      if (nodes.has(id)) return id;
      if (nodes.size >= MAX_GRAPH) {
        truncated = true;
        return null;
      }
      nodes.set(id, { id, label: text(v.name, index) || text(v.headline, index) || (hasId ? id.replace(/^https?:\/\/[^/]+/, '') || id : ''), types: typesOf(v), main: false, noId: !hasId, orphan: false, level: 0, top: !!top });
      return id;
    };
    const visit = (v, parent, prop, top, depth) => {
      if (!v || typeof v !== 'object' || depth > 30) return;
      if (Array.isArray(v)) return v.forEach((x) => visit(x, parent, prop, top, depth + 1));
      if (Array.isArray(v['@graph'])) {
        v['@graph'].forEach((x) => visit(x, null, null, true, depth + 1));
        if (Object.keys(v).every((k) => k === '@graph' || k === '@context')) return;
      }
      const isRef = typeof v['@id'] === 'string' && Object.keys(v).every((k) => k === '@id' || k === '@type');
      if (isRef) {
        if (!parent) return;
        if (index.has(v['@id'])) {
          if (!nodes.has(v['@id'])) nodeFor(index.get(v['@id']), false);
          if (nodes.has(v['@id'])) edges.push({ from: parent, to: v['@id'], prop });
        } else unresolved.push({ from: parent, id: v['@id'], prop });
        return;
      }
      let me = parent;
      if (top || typeof v['@id'] === 'string') {
        me = nodeFor(v, top);
        if (me === null) return;
        if (top) tops.push(me);
        if (parent && me !== parent) edges.push({ from: parent, to: me, prop });
      }
      for (const k of Object.keys(v)) if (k !== '@context' && k !== '@graph' && v[k] && typeof v[k] === 'object') visit(v[k], me, k, false, depth + 1);
    };
    for (const b of (schema && schema.jsonld) || []) if (b.data) visit(b.data, null, null, true, 0);
    // Krawędzie unikalne (ten sam węzeł bywa zagnieżdżony i wskazany przez @id).
    const seen = new Set();
    const uniq = edges.filter((e) => {
      const k = `${e.from}|${e.to}|${e.prop}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    // Encja główna: WebPage.mainEntity / mainEntity / about, inaczej pierwsza nie-WebSite/WebPage.
    const list = [...nodes.values()];
    const isPage = (n) => n.types.some((t) => /^(WebSite|WebPage|CollectionPage|ItemPage|AboutPage|ContactPage|ProfilePage|SearchResultsPage|FAQPage|QAPage|CheckoutPage|MedicalWebPage|RealEstateListing)$/.test(t) && t !== 'FAQPage' && t !== 'QAPage' && t !== 'ProfilePage');
    let main = (uniq.find((e) => (e.prop === 'mainEntity' || e.prop === 'about') && nodes.get(e.from) && isPage(nodes.get(e.from))) || uniq.find((e) => e.prop === 'mainEntity') || {}).to || null;
    if (!main) main = (list.find((n) => n.top && !isPage(n)) || list[0] || {}).id || null;
    if (main && nodes.get(main)) nodes.get(main).main = true;
    // Osierocone: z @id, nikt nie wskazuje, nie wskazuje nikogo, nie główna — przy > 1 węźle
    // (encje bez @id to osobna uwaga noIdCount — oddzielne bloki są częste i poprawne).
    const incoming = new Set(uniq.map((e) => e.to));
    const outgoing = new Set(uniq.map((e) => e.from));
    if (list.length > 1) for (const n of list) n.orphan = !n.noId && !n.main && !incoming.has(n.id) && !outgoing.has(n.id);
    // Pętle (DFS po krawędziach skierowanych).
    const adj = new Map();
    for (const e of uniq) adj.set(e.from, (adj.get(e.from) || []).concat(e.to));
    const cycles = [];
    const color = new Map();
    const stack = [];
    const dfs = (u) => {
      color.set(u, 1);
      stack.push(u);
      for (const w of adj.get(u) || []) {
        if (color.get(w) === 1) {
          if (cycles.length < 10) cycles.push(stack.slice(stack.indexOf(w)).concat(w));
        } else if (!color.get(w)) dfs(w);
      }
      stack.pop();
      color.set(u, 2);
    };
    for (const n of list) if (!color.get(n.id)) dfs(n.id);
    // Poziomy: BFS bez kierunku od encji głównej; niepołączone na końcu.
    const und = new Map();
    for (const e of uniq) {
      und.set(e.from, (und.get(e.from) || []).concat(e.to));
      und.set(e.to, (und.get(e.to) || []).concat(e.from));
    }
    const level = new Map();
    const q = main ? [main] : [];
    if (main) level.set(main, 0);
    while (q.length) {
      const u = q.shift();
      for (const w of und.get(u) || []) if (!level.has(w)) {
        level.set(w, level.get(u) + 1);
        q.push(w);
      }
    }
    const maxLevel = Math.max(0, ...level.values());
    for (const n of list) n.level = level.has(n.id) ? level.get(n.id) : maxLevel + 1;
    return { nodes: list, edges: uniq, unresolved, cycles, main, truncated, noIdCount: list.filter((n) => n.noId).length };
  }

  IonSEO.SchemaView = { MAX_GRAPH, KINDS, LABELS, AVAIL, entities, card, status, compliance, summary, graph, duration, buildIndex, kindOf };
})(typeof window !== 'undefined' ? window : self);
