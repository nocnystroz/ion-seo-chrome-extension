/*
 * Ion SEO — encje heurystycznie (F-CNT-06, v1.4.0, D-140). Czysta logika.
 *
 * Bez modeli ML i bez sieci: łączy trzy lokalne źródła w jedną listę encji:
 *  - text   — nazwy własne z widocznej treści (IonSEO.TextStats.properNouns:
 *             ciągi słów z wielkiej litery i skrótowce, D-10/F-PCK-05);
 *  - schema — węzły JSON-LD / Microdata / RDFa z `name` (typ, `sameAs`, `@id`);
 *  - link   — linki do Wikipedii (tytuł artykułu z adresu) i Wikidata (Q-id).
 * Dopasowanie po nazwie znormalizowanej (małe litery, pojedyncze spacje,
 * bez cudzysłowów i interpunkcji na brzegach). To podpowiedź do pracy nad
 * treścią i danymi strukturalnymi, nie rozpoznawanie encji w sensie NLP.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { entities: 200, sameAs: 10, nodes: 500, depth: 12 };
  // Typy, dla których Google zaleca `sameAs` (profile, Wikipedia, Wikidata).
  const SAMEAS_TYPES = /^(Organization|LocalBusiness|Corporation|Person|Brand|Store|Restaurant|EducationalOrganization|GovernmentOrganization|NGO)$/;
  const ENTITY_TYPES = /^(Organization|LocalBusiness|Corporation|Person|Place|Brand|Product|Event|Thing|CreativeWork|Book|Movie|MusicGroup|SportsTeam|EducationalOrganization|GovernmentOrganization|NGO|Store|Restaurant|City|Country|Service|SoftwareApplication|WebSite)$/;

  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[“”„"«»‚‘’']/g, '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s.,:;!?()[\]-]+|[\s.,:;!?()[\]-]+$/g, '')
      .trim();

  const first = (v) => (Array.isArray(v) ? v[0] : v);
  const str = (v, max = 200) => {
    const x = first(v);
    if (x && typeof x === 'object') return str(x['@value'] || x.name || '', max);
    return typeof x === 'string' || typeof x === 'number' ? String(x).replace(/\s+/g, ' ').trim().slice(0, max) : '';
  };
  const list = (v) => [].concat(v === undefined || v === null ? [] : v);
  const shortType = (t) => String(t || '').replace(/^https?:\/\/schema\.org\//i, '');

  // Adres Wikipedii / Wikidata → { kind, title, lang } albo null.
  function wikiOf(href) {
    let u;
    try {
      u = new URL(href);
    } catch {
      return null;
    }
    const host = u.hostname.toLowerCase();
    let m = host.match(/^([a-z-]{2,12})\.(?:m\.)?wikipedia\.org$/);
    if (m && /^\/wiki\/./.test(u.pathname)) {
      let title = u.pathname.slice(6);
      try {
        title = decodeURIComponent(title);
      } catch {
        /* zostaje zakodowany */
      }
      title = title.replace(/_/g, ' ').replace(/#.*$/, '');
      if (/^(Special|Specjalna|File|Plik|Category|Kategoria|Help|Pomoc|Wikipedia|Portal|Template|Szablon|Talk|Dyskusja):/i.test(title)) return null;
      return { kind: 'wikipedia', title: title.slice(0, 200), lang: m[1], url: u.href.slice(0, 500) };
    }
    if (/^(www\.)?wikidata\.org$/.test(host)) {
      m = u.pathname.match(/^\/(?:wiki|entity)\/(Q\d{1,12})$/);
      if (m) return { kind: 'wikidata', title: m[1], lang: null, url: u.href.slice(0, 500) };
    }
    return null;
  }

  // Węzły z nazwą z JSON-LD (zagnieżdżone, @graph) i z Microdata/RDFa.
  function schemaNodes(schema) {
    const out = [];
    const visit = (v, depth, source) => {
      if (out.length >= LIMITS.nodes || depth > LIMITS.depth || v === null || typeof v !== 'object') return;
      if (Array.isArray(v)) return v.forEach((x) => visit(x, depth + 1, source));
      const types = list(v['@type'] || v.type).map(shortType).filter(Boolean);
      const name = str(v.name) || str(v.legalName) || str(v.alternateName);
      if (types.length && name) {
        out.push({
          name,
          types,
          id: typeof v['@id'] === 'string' ? v['@id'].slice(0, 300) : null,
          sameAs: list(v.sameAs).map((x) => str(x, 500)).filter((x) => /^https?:\/\//i.test(x)).slice(0, LIMITS.sameAs),
          source,
        });
      }
      for (const [k, x] of Object.entries(v)) if (k !== '@context' && x && typeof x === 'object') visit(x, depth + 1, source);
    };
    for (const b of (schema && schema.jsonld) || []) if (b && b.data) visit(b.data, 0, 'JSON-LD');
    const toObj = IonSEO.Schema && IonSEO.Schema.itemToObject;
    for (const it of (schema && schema.microdata) || []) visit(toObj ? toObj(it) : it, 0, 'Microdata');
    for (const it of (schema && schema.rdfa) || []) visit(toObj ? toObj(it) : it, 0, 'RDFa');
    return out;
  }

  /*
   * build({ nouns:[{name,count}], schema, links:[{abs,text,id}] })
   * → { entities:[{ name, key, sources:[text|schema|link], count, types, sameAs, wiki:[], linkIds:[] }], findings, stats }
   */
  function build({ nouns = [], schema = null, links = [] } = {}) {
    const by = new Map();
    const get = (name) => {
      const key = norm(name);
      if (!key || key.length < 2) return null;
      let e = by.get(key);
      if (!e) by.set(key, (e = { name: String(name).trim().slice(0, 200), key, sources: [], count: 0, types: [], sameAs: [], wiki: [], linkIds: [], schemaSources: [] }));
      return e;
    };
    const addSource = (e, s) => {
      if (!e.sources.includes(s)) e.sources.push(s);
    };
    for (const n of nouns) {
      const e = get(n.name);
      if (!e) continue;
      e.count += n.count || 1;
      addSource(e, 'text');
    }
    const nodes = schemaNodes(schema);
    for (const n of nodes) {
      const e = get(n.name);
      if (!e) continue;
      if (!e.sources.includes('text')) e.name = n.name;
      addSource(e, 'schema');
      for (const t of n.types) if (!e.types.includes(t)) e.types.push(t);
      for (const s of n.sameAs) if (!e.sameAs.includes(s) && e.sameAs.length < LIMITS.sameAs) e.sameAs.push(s);
      if (!e.schemaSources.includes(n.source)) e.schemaSources.push(n.source);
    }
    for (const l of links) {
      const w = l && l.abs ? wikiOf(l.abs) : null;
      if (!w) continue;
      const label = w.kind === 'wikipedia' ? w.title : String(l.text || '').trim() || w.title;
      const e = get(label);
      if (!e) continue;
      addSource(e, 'link');
      if (!e.wiki.some((x) => x.url === w.url)) e.wiki.push(w);
      if (l.id && e.linkIds.length < 20) e.linkIds.push(l.id);
    }
    // Wikipedia / Wikidata w sameAs też jest „linkiem do bazy wiedzy”.
    for (const e of by.values()) for (const s of e.sameAs) {
      const w = wikiOf(s);
      if (w && !e.wiki.some((x) => x.url === w.url)) e.wiki.push(Object.assign({ viaSameAs: true }, w));
    }
    const entities = [...by.values()]
      .sort((a, b) => b.sources.length - a.sources.length || b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, LIMITS.entities);

    const findings = [];
    const finding = (id, severity, msgKey, params) => findings.push({ id, severity, msgKey, params: params || [] });
    const main = entities.filter((e) => e.sources.includes('schema') && e.types.some((t) => SAMEAS_TYPES.test(t)));
    for (const e of main.slice(0, 5)) {
      if (!e.sameAs.length) finding('entity-no-sameas', 'info', 'findEntityNoSameAs', [e.name, e.types.join(', ')]);
    }
    const notInText = entities.filter((e) => e.sources.includes('schema') && !e.sources.includes('text') && e.types.some((t) => ENTITY_TYPES.test(t)));
    if (notInText.length) finding('entity-schema-not-in-text', 'info', 'findEntitySchemaNotInText', [notInText.length, notInText.slice(0, 3).map((e) => e.name).join(', ')]);
    const stats = {
      total: entities.length,
      text: entities.filter((e) => e.sources.includes('text')).length,
      schema: entities.filter((e) => e.sources.includes('schema')).length,
      link: entities.filter((e) => e.sources.includes('link')).length,
      confirmed: entities.filter((e) => e.sources.length > 1).length,
    };
    return { entities, findings, stats };
  }

  IonSEO.Entities = { LIMITS, norm, wikiOf, schemaNodes, build };
})(typeof window !== 'undefined' ? window : self);
