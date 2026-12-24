/*
 * Ion SEO — walidacja danych strukturalnych pod wyniki rozszerzone Google
 * (F-SCH-02). Wersja podstawowa w v0.5.0 (D-68), pełna w v0.6.0 (S12).
 * Lokalnie, bez wysyłania strony:
 *  - reguły wymaganych i zalecanych pól dla 21 rodzin typów (+ profil
 *    „Merchant listing” dla Product z Offer) i 3 typów wycofanych przez
 *    Google (HowTo, ClaimReview, SpecialAnnouncement — tylko informacja);
 *  - źródła: JSON-LD (także @graph), Microdata i RDFa (vocab / prefix / CURIE
 *    `schema:`), z identyfikatorem elementu do podświetlenia na stronie;
 *  - typy wartości: liczby (cena, ocena), waluta ISO 4217, enumeracje
 *    (availability, itemCondition, eventStatus…), daty i czasy ISO 8601,
 *    pełne URL-e; ze słownikiem schema.org także `rangeIncludes` każdej
 *    właściwości i członkowie wszystkich enumeracji;
 *  - powiązania @id: odwołania {"@id": …} rozwiązywane przy sprawdzaniu
 *    zagnieżdżeń, ten sam @id z różnymi typami (konflikt);
 *  - spójność z WIDOCZNĄ treścią (opts.visible: bloki tekstu z
 *    content/pageScan.js scanText, nagłówki, linki): nazwa i cena produktu,
 *    pytania i odpowiedzi FAQ/QA, okruszki, nagłówek artykułu vs H1.
 *
 * Waga: „error” = brak wymaganego pola albo zły typ / wartość WYMAGANEGO
 * pola (Google odrzuci wynik rozszerzony); „warning” = zalecane pola, format,
 * typ wartości pola niewymaganego, dane niewidoczne na stronie; „info” =
 * podpowiedzi (np. tekst zamiast obiektu, nagłówek ≠ H1).
 *
 * Reguły odzwierciedlają dokumentację Google Search Central — przegląd
 * 2026-12-22 (v1.4.1, D-157) według dziennika zmian
 * https://developers.google.com/search/updates i wpisu „Simplifying the search
 * results page” (2025-06-12, uzupełnienie 2025-09-08): FAQ usunięte z wyników
 * 7 maja 2026 r., ClaimReview / SpecialAnnouncement / Course info / Estimated
 * salary / Learning video / Vehicle listing wycofane w 2025 r., Practice
 * problem w 2026 r., Dataset tylko w Dataset Search. Reguły pól pozostałych
 * typów nie były przy tym przeglądzie zmieniane [W — weryfikacja przy każdym
 * wydaniu; RULES_DATE, data per typ, UI ostrzega po RULES_STALE_MONTHS].
 * v1.6.0 (D-203): przegląd pól 2026-12-22 na stronach typów (stan stron
 * 2026-09-08 / 2026-09-24) i w dzienniku zmian: Product snippet — zalecane tylko
 * aggregateRating / offers / review, Offer z priceValidUntil (bez url);
 * AggregateRating + worstRating; Merchant listing — Offer z priceValidUntil,
 * pola shippingDetails i hasMerchantReturnPolicy; Event — bez wydarzeń online
 * (usunięte 2025-06-05), location = Place z address; VideoObject + creator.
 * Google zmienia wymagania, więc pokazujemy datę i link do dokumentacji typu,
 * a ostateczne sprawdzenie to Rich Results Test (wyjątek na kliknięcie).
 * Spełnienie reguł NIE gwarantuje wyświetlenia wyniku rozszerzonego.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const RULES_DATE = '2026-12';
  const RULES_REVIEWED = '2026-12-24'; // pełna data przeglądu (v1.4.1; v1.6.0 — Product / Merchant listing / Event / VideoObject / Review; v1.6.2 — AggregateOffer, Course, Software App, JobPosting, oceny własne)
  const RULES_SOURCE = 'https://developers.google.com/search/updates';
  const RULES_STALE_MONTHS = 9; // po tylu miesiącach UI: „reguły mogą być nieaktualne”
  // Czy przegląd reguł jest starszy niż RULES_STALE_MONTHS (ostrzeżenie w UI)?
  function isStale(now) {
    const d = new Date(`${RULES_REVIEWED}T00:00:00Z`);
    const n = new Date(now || Date.now());
    return (n.getUTCFullYear() - d.getUTCFullYear()) * 12 + (n.getUTCMonth() - d.getUTCMonth()) >= RULES_STALE_MONTHS;
  }
  const RULES_VERSION = 5; // v0.5.0 = 1 (12 typów), v0.6.0 = 2 (S12), v1.4.1 = 3 (FAQ wycofane), v1.6.0 = 4 (pola zalecane 2025–2026), v1.6.2 = 5 (AggregateOffer, Course, VideoGame, jobLocationType, oceny)
  const DOCS = 'https://developers.google.com/search/docs/appearance/structured-data/';
  const MAX_NODES = 200;

  const AGG = { type: 'AggregateRating', required: ['ratingValue', 'ratingCount|reviewCount'], recommended: ['bestRating', 'worstRating'] };
  const RATING = { type: 'Rating', required: ['ratingValue'], recommended: ['bestRating', 'worstRating'] };
  const PERSON_OR_ORG = { required: ['name'], recommended: ['url'] };
  // v1.6.0 (D-203): fragment produktu — Offer bez `url`, z `priceValidUntil` (Google, product-snippet, 2026-09-08); lowPrice = AggregateOffer.
  const OFFER = { type: 'Offer', required: ['price|lowPrice|priceSpecification.price'], recommended: ['priceCurrency|priceSpecification.priceCurrency', 'availability', 'priceValidUntil'], dates: ['priceValidUntil'] };
  // v1.6.2 (WL-23, D-221): AggregateOffer wg Google (product-snippet, stan na 2026-12-24) — wymagane lowPrice i priceCurrency, zalecane highPrice i offerCount.
  const AGG_OFFER = { type: 'AggregateOffer', required: ['lowPrice', 'priceCurrency'], recommended: ['highPrice', 'offerCount'] };
  const ADDRESS = { type: 'PostalAddress', recommended: ['streetAddress', 'addressLocality', 'postalCode', 'addressCountry'] };
  const ANSWER = { type: 'Answer', required: ['text'], recommended: ['upvoteCount', 'url', 'datePublished', 'author'], dates: ['datePublished'] };

  /*
   * „a|b” = wystarczy jedna z właściwości; „a.b” = ścieżka (odwołania @id
   * rozwiązywane). oneOf: [[…]] = co najmniej jedna z grupy. date = stan
   * dokumentacji Google, z której pochodzą reguły typu. visible = pola, które
   * muszą być widoczne na stronie (spójność z treścią). appliesIf = reguły
   * tylko, gdy węzeł ma którąś z właściwości (np. licencja obrazu).
   * standaloneOnly = rodzina sprawdzana tylko, gdy węzeł nie jest wskazany
   * przez inny węzeł (Review w @graph wskazana z Product to recenzja produktu).
   * deprecated = Google wycofał wynik rozszerzony — bez reguł, tylko uwaga.
   */
  const TYPES = {
    Article: {
      aliases: ['NewsArticle', 'BlogPosting', 'TechArticle', 'Report', 'ScholarlyArticle', 'LiveBlogPosting', 'SatiricalArticle', 'AnalysisNewsArticle', 'OpinionNewsArticle', 'ReportageNewsArticle', 'ReviewNewsArticle', 'BackgroundNewsArticle', 'AskPublicNewsArticle'],
      doc: 'article', required: [], recommended: ['headline', 'image', 'datePublished', 'dateModified', 'author'],
      nested: { author: PERSON_OR_ORG }, dates: ['datePublished', 'dateModified'], urls: ['image'], headline: true,
    },
    Product: {
      aliases: ['ProductGroup', 'IndividualProduct', 'ProductModel', 'Vehicle', 'Car'],
      doc: 'product-snippet', date: '2026-09', required: ['name'], oneOf: [['offers', 'review', 'aggregateRating']],
      recommended: ['aggregateRating', 'offers', 'review'],
      nested: { offers: Object.assign({ byType: { AggregateOffer: AGG_OFFER } }, OFFER), aggregateRating: AGG, review: { type: 'Review', required: ['author', 'reviewRating'], nested: { reviewRating: RATING, author: PERSON_OR_ORG } } },
      urls: ['image'], visible: ['name'], price: true, merchant: true,
    },
    BreadcrumbList: {
      doc: 'breadcrumb', required: ['itemListElement'], minItems: { itemListElement: 2 },
      nested: { itemListElement: { type: 'ListItem', required: ['position', 'name|item.name'], requiredExceptLast: ['item'] } },
      crumbs: true,
    },
    Organization: {
      aliases: ['Corporation', 'NGO', 'OnlineBusiness', 'OnlineStore', 'EducationalOrganization', 'GovernmentOrganization', 'NewsMediaOrganization'],
      doc: 'organization', required: [], recommended: ['name', 'url', 'logo', 'sameAs', 'address|contactPoint|telephone'],
      nested: { address: ADDRESS }, urls: ['url', 'logo'],
    },
    LocalBusiness: {
      // Pozostałe podtypy (np. Dentist, Bakery) rozpoznaje słownik schema.org.
      aliases: ['Restaurant', 'Store', 'AutoRepair', 'Dentist', 'MedicalBusiness', 'HealthAndBeautyBusiness', 'LegalService', 'FinancialService', 'RealEstateAgent', 'HomeAndConstructionBusiness', 'LodgingBusiness', 'Hotel', 'FoodEstablishment', 'CafeOrCoffeeShop', 'BarOrPub', 'Bakery', 'AutomotiveBusiness', 'ProfessionalService', 'SportsActivityLocation', 'EntertainmentBusiness', 'TravelAgency', 'ChildCare', 'Library', 'EmploymentAgency'],
      doc: 'local-business', required: ['name', 'address'], recommended: ['telephone', 'url', 'geo', 'openingHoursSpecification|openingHours', 'priceRange', 'image'], // v1.6.2 (WL-12): bez aggregateRating — oceny własnej firmy Google wyklucza z gwiazdek
      nested: { address: ADDRESS, geo: { type: 'GeoCoordinates', required: ['latitude', 'longitude'] }, aggregateRating: AGG }, urls: ['url', 'image'],
    },
    Review: {
      aliases: ['CriticReview', 'EmployerReview', 'UserReview'],
      doc: 'review-snippet', date: '2026-09', required: ['author', 'reviewRating', 'itemReviewed'], recommended: ['datePublished'],
      nested: { reviewRating: RATING, author: PERSON_OR_ORG, itemReviewed: { required: ['name'] } }, dates: ['datePublished'], standaloneOnly: true,
    },
    Event: {
      aliases: ['MusicEvent', 'SportsEvent', 'TheaterEvent', 'BusinessEvent', 'EducationEvent', 'Festival', 'ComedyEvent', 'DanceEvent', 'ExhibitionEvent', 'FoodEvent', 'LiteraryEvent', 'SaleEvent', 'ScreeningEvent', 'SocialEvent', 'ChildrensEvent', 'CourseInstance'],
      // v1.6.0 (D-203): wydarzenia online usunięte przez Google 2025-06-05 — location = Place z address (bez VirtualLocation / url, bez eventAttendanceMode).
      doc: 'event', date: '2026-09', required: ['name', 'startDate', 'location'], recommended: ['description', 'endDate', 'eventStatus', 'image', 'offers', 'organizer', 'performer'],
      nested: { location: { type: 'Place', required: ['address'], recommended: ['name'] }, offers: { recommended: ['price', 'priceCurrency', 'availability', 'url', 'validFrom'], dates: ['validFrom'] }, organizer: PERSON_OR_ORG, performer: { recommended: ['name'] } },
      dates: ['startDate', 'endDate'], urls: ['image'], visible: ['name'],
    },
    JobPosting: {
      doc: 'job-posting', required: ['title', 'description', 'datePosted', 'hiringOrganization', 'jobLocation|applicantLocationRequirements'],
      recommended: ['validThrough', 'employmentType', 'baseSalary', 'identifier', 'directApply', 'jobLocationType'],
      nested: { hiringOrganization: { required: ['name'], recommended: ['sameAs', 'logo'] }, jobLocation: { type: 'Place', required: ['address'], nested: { address: ADDRESS } } },
      dates: ['datePosted', 'validThrough'], visible: ['title'],
    },
    Recipe: {
      doc: 'recipe', required: ['name', 'image'],
      recommended: ['author', 'datePublished', 'description', 'prepTime', 'cookTime', 'totalTime', 'recipeYield', 'recipeCategory', 'recipeCuisine', 'recipeIngredient', 'recipeInstructions', 'nutrition', 'aggregateRating', 'keywords'],
      nested: { aggregateRating: AGG, author: PERSON_OR_ORG }, dates: ['datePublished'], durations: ['prepTime', 'cookTime', 'totalTime'], urls: ['image'], visible: ['name'],
    },
    VideoObject: {
      // v1.6.0 (D-203): creator (lub author) — zalecane od 2026-09-24.
      doc: 'video', date: '2026-09', required: ['name', 'thumbnailUrl', 'uploadDate'], recommended: ['description', 'contentUrl|embedUrl', 'duration', 'expires', 'interactionStatistic', 'creator|author'],
      dates: ['uploadDate', 'expires'], durations: ['duration'], urls: ['thumbnailUrl', 'contentUrl', 'embedUrl'],
    },
    Course: {
      doc: 'course', required: ['name', 'description'], recommended: ['provider'], note: 'richCourseChanged', // v1.6.2 (WL-23): offers / hasCourseInstance pochodziły z wycofanego Course info
      nested: { provider: { recommended: ['name', 'sameAs'] } }, visible: ['name'],
    },
    // ---------- v0.6.0 (S12) ----------
    SoftwareApplication: {
      aliases: ['MobileApplication', 'WebApplication'], // VideoGame sam nie daje wyniku Software App (Google, 2026-12-24) — patrz validate
      doc: 'software-app', required: ['name', 'offers.price', 'aggregateRating|review'], recommended: ['applicationCategory', 'operatingSystem'],
      nested: { offers: { required: ['price'], recommended: ['priceCurrency'] }, aggregateRating: AGG, review: { required: ['author', 'reviewRating'], nested: { reviewRating: RATING } } },
      visible: ['name'],
    },
    Dataset: {
      doc: 'dataset', note: 'richDatasetSearchOnly', required: ['name', 'description'], recommended: ['url', 'sameAs', 'license', 'creator', 'keywords', 'temporalCoverage', 'spatialCoverage', 'distribution'],
      lengths: { description: [50, 5000] }, urls: ['url', 'sameAs'], visible: ['name'],
    },
    QAPage: {
      doc: 'qapage', required: ['mainEntity'],
      nested: { mainEntity: { type: 'Question', required: ['name', 'answerCount', 'acceptedAnswer|suggestedAnswer'], recommended: ['text', 'upvoteCount', 'datePublished', 'author'], dates: ['datePublished'], nested: { acceptedAnswer: ANSWER, suggestedAnswer: ANSWER, author: PERSON_OR_ORG } } },
      qa: 'mainEntity',
    },
    ProfilePage: {
      doc: 'profile-page', required: ['mainEntity'], recommended: ['dateCreated', 'dateModified'], dates: ['dateCreated', 'dateModified'],
      nested: { mainEntity: { required: ['name'], recommended: ['alternateName', 'identifier', 'image', 'sameAs', 'description'] } },
    },
    DiscussionForumPosting: {
      aliases: ['SocialMediaPosting'],
      doc: 'discussion-forum', required: ['author', 'datePublished', 'text|image|video'], recommended: ['headline', 'url', 'dateModified', 'comment', 'interactionStatistic'],
      nested: { author: PERSON_OR_ORG }, dates: ['datePublished', 'dateModified'], urls: ['url'],
    },
    ImageObject: {
      doc: 'image-license-metadata', appliesIf: ['license', 'acquireLicensePage', 'creditText', 'copyrightNotice', 'creator'],
      required: ['contentUrl'], oneOf: [['creator', 'creditText', 'copyrightNotice', 'license']], recommended: ['license', 'acquireLicensePage'],
      urls: ['contentUrl', 'license', 'acquireLicensePage'],
    },
    EmployerAggregateRating: {
      doc: 'employer-rating', required: ['itemReviewed', 'ratingValue', 'ratingCount|reviewCount'], recommended: ['bestRating', 'worstRating'],
      nested: { itemReviewed: { required: ['name'], recommended: ['sameAs'] } },
    },
    VacationRental: {
      doc: 'vacation-rental', required: ['containsPlace', 'identifier', 'image', 'latitude', 'longitude', 'name'],
      recommended: ['address', 'aggregateRating', 'brand', 'checkinTime', 'checkoutTime', 'description', 'knowsLanguage', 'review'],
      nested: { containsPlace: { type: 'Accommodation', required: ['occupancy'], recommended: ['numberOfBedrooms', 'numberOfBathroomsTotal', 'floorSize', 'amenityFeature', 'bed'] }, aggregateRating: AGG, address: ADDRESS },
      urls: ['image'], visible: ['name'],
    },
    Movie: {
      doc: 'movie', required: ['name', 'image'], recommended: ['aggregateRating', 'dateCreated', 'director', 'review'],
      nested: { aggregateRating: AGG, director: { required: ['name'] } }, dates: ['dateCreated'], urls: ['image'], visible: ['name'],
    },
    // Wycofane przez Google — bez reguł (dane mogą zostać, ale wyniku nie będzie).
    HowTo: { doc: 'how-to', deprecated: 'richDeprecatedHowTo', date: '2023-09' },
    // v1.4.1: Google nie pokazuje wyników FAQ od 2026-05-07, dokumentację usunięto w 2026-06.
    // Bez reguł pól; zostaje tylko zgodność pytań i odpowiedzi z widoczną treścią
    // (ogólne wytyczne danych strukturalnych: znaczniki muszą opisywać to, co widać).
    FAQPage: { doc: 'faqpage', deprecated: 'richDeprecatedFaq', date: '2026-05', qa: 'mainEntity' },
    ClaimReview: { doc: 'factcheck', deprecated: 'richDeprecated2025', date: '2025-06' },
    SpecialAnnouncement: { doc: 'special-announcements', deprecated: 'richDeprecated2025', date: '2025-06' },
  };

  // Profil dodatkowy: Product z ofertą = także „Merchant listing” (Google).
  const MERCHANT = {
    // v1.6.0 (D-203): Google, merchant-listing (2026-09-08). Pola wariantów i kategorii (color, size, material, pattern,
    // audience, category, isVariantOf, inProductGroupWithID, hasCertification, hasAdultConsideration, subjectOf) są
    // zalecane zależnie od rodzaju produktu — nie zgłaszamy ich braku. shippingDetails / hasMerchantReturnPolicy nie są
    // wymagane, ale jeśli są, Google wymaga w nich podanych niżej pól — tu jako zalecane (ostrzeżenie, nie błąd wyniku).
    doc: 'merchant-listing', date: '2026-09', required: ['name', 'image', 'offers'], recommended: ['description', 'brand', 'gtin|gtin8|gtin12|gtin13|gtin14|isbn|mpn|sku', 'aggregateRating', 'review'],
    nested: {
      offers: {
        type: 'Offer', required: ['price|priceSpecification.price', 'priceCurrency|priceSpecification.priceCurrency'],
        recommended: ['availability', 'itemCondition', 'shippingDetails', 'hasMerchantReturnPolicy', 'url', 'priceValidUntil'], dates: ['priceValidUntil', 'validFrom', 'validThrough'],
        nested: {
          shippingDetails: { type: 'OfferShippingDetails', recommended: ['shippingDestination', 'shippingRate', 'deliveryTime'], nested: { shippingDestination: { recommended: ['addressCountry'] }, shippingRate: { recommended: ['currency', 'value|maxValue'] } } },
          hasMerchantReturnPolicy: { type: 'MerchantReturnPolicy', recommended: ['applicableCountry', 'returnPolicyCategory', 'merchantReturnDays', 'returnFees', 'returnMethod'] },
        },
      },
    },
    urls: ['image'],
  };

  // Typy wartości znane bez słownika (dla ważnych pól Google). Ze słownikiem
  // zakres bierzemy z rangeIncludes, a te wpisy go uzupełniają (waluta).
  const TYPED = {
    // ratingValue celowo pominięte: Google przyjmuje też „60%” i „6 / 10” [W].
    price: ['Number'], lowPrice: ['Number'], highPrice: ['Number'],
    ratingCount: ['Integer'], reviewCount: ['Integer'], answerCount: ['Integer'], upvoteCount: ['Integer'], position: ['Integer'],
    latitude: ['Number'], longitude: ['Number'], priceCurrency: ['Currency'], currency: ['Currency'],
    availability: ['ItemAvailability'], itemCondition: ['OfferItemCondition'], eventStatus: ['EventStatusType'], eventAttendanceMode: ['EventAttendanceModeEnumeration'],
    isAccessibleForFree: ['Boolean'], directApply: ['Boolean'],
  };
  // Członkowie najważniejszych enumeracji (schema.org 30.1) — bez słownika.
  const ENUMS = {
    ItemAvailability: ['BackOrder', 'Discontinued', 'InStock', 'InStoreOnly', 'LimitedAvailability', 'MadeToOrder', 'OnlineOnly', 'OutOfStock', 'PreOrder', 'PreSale', 'Reserved', 'SoldOut'],
    OfferItemCondition: ['DamagedCondition', 'NewCondition', 'RefurbishedCondition', 'UsedCondition'],
    EventStatusType: ['EventCancelled', 'EventMovedOnline', 'EventPostponed', 'EventRescheduled', 'EventScheduled'],
    EventAttendanceModeEnumeration: ['MixedEventAttendanceMode', 'OfflineEventAttendanceMode', 'OnlineEventAttendanceMode'],
  };
  const STRINGY = ['Text', 'URL', 'CssSelectorType', 'XPathType', 'PronounceableText'];
  const NUMBERS = ['Number', 'Integer', 'Float'];

  const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
  const ISO_TIME = /^\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
  const ISO_DURATION = /^P(?!$)(\d+(\.\d+)?Y)?(\d+(\.\d+)?M)?(\d+(\.\d+)?W)?(\d+(\.\d+)?D)?(T(?=\d)(\d+(\.\d+)?H)?(\d+(\.\d+)?M)?(\d+(\.\d+)?S)?)?$/;
  const NUMERIC = /^-?\d+(\.\d+)?$/;
  const SCHEMA_URL = /^https?:\/\/(www\.)?schema\.org\//i;

  const shortType = (t) => String(t || '').replace(SCHEMA_URL, '').replace(/^schema:/i, '');
  const typesOf = (node) => [].concat(node && node['@type'] !== undefined ? node['@type'] : []).map(shortType).filter(Boolean);
  const filled = (v) => v !== undefined && v !== null && !(typeof v === 'string' && !v.trim()) && !(Array.isArray(v) && !v.length);
  const clip = (v, n) => String(v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v).slice(0, n);

  // ---------- odwołania @id ----------
  // Węzeł {"@id": "#x"} (bez innych pól poza @type) → pełny węzeł z indeksu.
  function deref(v, ctx) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || typeof v['@id'] !== 'string' || !ctx || !ctx.index) return v;
    const keys = Object.keys(v).filter((k) => k !== '@id' && k !== '@type' && k !== '@context');
    if (keys.length) return v;
    return ctx.index.get(v['@id']) || v;
  }

  function get(node, path, ctx) {
    let cur = node;
    for (const k of path.split('.')) {
      if (cur === null || cur === undefined) return undefined;
      if (Array.isArray(cur)) cur = cur[0];
      cur = deref(cur, ctx);
      cur = cur && typeof cur === 'object' ? cur[k] : undefined;
    }
    return cur;
  }
  const hasAny = (node, alt, ctx) => alt.split('|').some((p) => filled(get(node, p, ctx)));

  // Odczyt ze słownika po kluczu pochodzącym ze strony (@type, nazwa właściwości):
  // tylko własne pola — „constructor”, „toString”, „__proto__” nie trafiają w Object.prototype.
  const own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

  // Rodzina reguł dla typu: dokładnie, alias albo (ze słownikiem) podtyp.
  function familyOf(types, vocab) {
    for (const t of types) {
      if (own(TYPES, t)) return t;
      for (const [fam, def] of Object.entries(TYPES)) if ((def.aliases || []).includes(t)) return fam;
    }
    if (vocab) {
      for (const t of types) {
        const anc = ancestors(vocab, t);
        // LocalBusiness przed Organization (jest jej podtypem).
        for (const fam of ['LocalBusiness', 'Product', 'Article', 'Event', 'Review', 'SoftwareApplication', 'Dataset', 'Movie', 'Organization', 'Course']) if (anc.has(fam)) return fam;
      }
    }
    return null;
  }

  // v1.6.2 (WL-11): wszystkie rodziny węzła (kolejność @type), LocalBusiness przed Organization.
  function familiesOf(types, vocab) {
    const out = [];
    for (const t of types) {
      const f = familyOf([t], vocab);
      if (f && !out.includes(f)) out.push(f);
    }
    const lb = out.indexOf('LocalBusiness');
    const org = out.indexOf('Organization');
    if (lb > org && org >= 0) {
      out.splice(lb, 1);
      out.splice(org, 0, 'LocalBusiness');
    }
    return out;
  }

  function issue(severity, code, prop, params, extra) {
    return Object.assign({ severity, code, prop: prop || '', params: params || [] }, extra || {});
  }

  // ---------- typy wartości ----------
  function enumMembers(name, vocab) {
    if (vocab && own(vocab.enums, name)) return own(vocab.enums, name);
    return own(ENUMS, name) || null;
  }

  function isEnumType(name, vocab) {
    if (own(ENUMS, name)) return true;
    return !!(vocab && own(vocab.types, name) && ancestors(vocab, name).has('Enumeration'));
  }

  // Zakres wartości właściwości: wbudowane TYPED (wymagania Google są
  // ostrzejsze niż schema.org, np. price: schema.org Number|Text, Google —
  // liczba bez waluty), potem słownik (rangeIncludes; brak wpisu = Text).
  function rangesOf(prop, vocab) {
    if (own(TYPED, prop)) return own(TYPED, prop);
    if (vocab && own(vocab.props, prop)) return own(vocab.ranges, prop) || ['Text'];
    return null;
  }

  /*
   * checkValue(v, ranges, vocab, ctx) → null (OK) albo {code, params, soft}.
   * code: number | integer | currency | enum | date | boolean | range |
   * text-for-object (soft: tylko podpowiedź).
   */
  function checkValue(v, ranges, vocab, ctx) {
    if (!ranges || !ranges.length || v === null || v === undefined) return null;
    const R = new Set(ranges);
    if (R.has('Currency')) return typeof v === 'string' && /^[A-Z]{3}$/.test(v.trim()) ? null : { code: 'currency', params: [clip(v, 40)] };
    const enums = ranges.filter((r) => isEnumType(r, vocab));
    const stringy = ranges.some((r) => STRINGY.includes(r));
    const numeric = ranges.some((r) => NUMBERS.includes(r));
    const dates = ranges.filter((r) => r === 'Date' || r === 'DateTime' || r === 'Time');
    const objectTypes = ranges.filter((r) => !STRINGY.includes(r) && !NUMBERS.includes(r) && r !== 'Boolean' && r !== 'Date' && r !== 'DateTime' && r !== 'Time' && r !== 'DataType' && !enums.includes(r));
    const val = deref(v, ctx);
    if (val && typeof val === 'object') {
      const ts = typesOf(val);
      if (!ts.length) return null;
      if (enums.length) {
        // Enumeracja jako obiekt {"@type": "ItemAvailability"} — rzadkie, akceptujemy.
        if (ts.some((t) => enums.includes(t))) return null;
      }
      if (!vocab) return null;
      const known = ts.filter((t) => own(vocab.types, t));
      if (!known.length) return null; // nieznany typ zgłasza vocab-type
      if (known.some((t) => [...ancestors(vocab, t)].some((a) => R.has(a)))) return null;
      return { code: 'range', params: [known.join(', '), ranges.join(' | ')] };
    }
    if (typeof v === 'boolean') return R.has('Boolean') || stringy ? null : { code: 'range', params: [String(v), ranges.join(' | ')] };
    if (typeof v === 'number') {
      if (numeric) return R.has('Integer') && !R.has('Number') && !R.has('Float') && !Number.isInteger(v) ? { code: 'integer', params: [String(v)] } : null;
      return stringy ? null : { code: 'range', params: [String(v), ranges.join(' | ')] };
    }
    const s = String(v).trim();
    if (enums.length) {
      const short = shortType(s);
      if (enums.some((e) => (enumMembers(e, vocab) || []).includes(short))) return null;
      if (!stringy) return { code: 'enum', params: [clip(s, 60), enums.join(' | ')] };
    }
    if (stringy) return null;
    if (numeric) {
      if (NUMERIC.test(s)) return R.has('Integer') && !R.has('Number') && !R.has('Float') && !/^-?\d+$/.test(s) ? { code: 'integer', params: [clip(s, 40)] } : null;
      if (!dates.length) return { code: 'number', params: [clip(s, 40)] };
    }
    if (dates.length) {
      if ((R.has('Date') || R.has('DateTime')) && ISO_DATE.test(s)) return null;
      if (R.has('Time') && ISO_TIME.test(s)) return null;
      return { code: 'date', params: [clip(s, 40)] };
    }
    if (R.has('Boolean')) return /^(true|false)$/i.test(shortType(s)) ? null : { code: 'boolean', params: [clip(s, 20)] };
    if (objectTypes.length) return { code: 'text-for-object', params: [clip(s, 40), objectTypes.slice(0, 4).join(' | ')], soft: true };
    return null;
  }

  // Wartości właściwości obiektu (bez zagnieżdżeń — te sprawdza checkNode).
  function valueIssues(obj, path, required, vocab, ctx, out) {
    const at = (p) => (path ? `${path}.${p}` : p);
    for (const [key, raw] of Object.entries(obj)) {
      if (key.startsWith('@')) continue;
      const prop = shortType(key);
      const ranges = rangesOf(prop, vocab);
      if (!ranges) continue;
      const list = [].concat(raw);
      for (const v of list) {
        const r = checkValue(v, ranges, vocab, ctx);
        if (!r) continue;
        const isReq = required.has(prop);
        const severity = r.soft ? 'info' : isReq ? 'error' : 'warning';
        out.push(issue(severity, r.code, at(prop), r.params, isReq && !r.soft ? { requiredType: true } : null));
        break;
      }
    }
  }

  function requiredSet(def) {
    const s = new Set();
    for (const r of def.required || []) for (const alt of r.split('|')) s.add(alt.split('.')[0]);
    for (const g of def.oneOf || []) for (const p of g) s.add(p);
    return s;
  }

  function checkNode(node, def, path, out, depth, ctx) {
    if (depth > 4 || !node || typeof node !== 'object') return;
    const at = (p) => (path ? `${path}.${p}` : p);
    for (const req of def.required || []) if (!hasAny(node, req, ctx)) out.push(issue('error', 'required', at(req)));
    for (const group of def.oneOf || []) if (!group.some((p) => filled(node[p]))) out.push(issue('error', 'one-of', at(group.join('|'))));
    for (const rec of def.recommended || []) if (!hasAny(node, rec, ctx)) out.push(issue('warning', 'recommended', at(rec)));
    for (const [prop, min] of Object.entries(def.minItems || {})) {
      const n = [].concat(node[prop] || []).length;
      // Informacyjnie: Google nie odrzuca okruszków z jednym elementem [W].
      if (filled(node[prop]) && n < min) out.push(issue('info', 'min-items', at(prop), [n, min]));
    }
    for (const [prop, [min, max]] of Object.entries(def.lengths || {})) {
      const v = node[prop];
      if (typeof v === 'string' && v.trim() && (v.trim().length < min || v.trim().length > max)) out.push(issue('info', 'length', at(prop), [v.trim().length, min, max]));
    }
    for (const d of def.dates || []) {
      const v = node[d];
      if (filled(v) && typeof v === 'string' && !ISO_DATE.test(v.trim())) out.push(issue('warning', 'date', at(d), [v.slice(0, 40)]));
    }
    for (const d of def.durations || []) {
      const v = node[d];
      if (filled(v) && typeof v === 'string' && !ISO_DURATION.test(v.trim())) out.push(issue('warning', 'duration', at(d), [v.slice(0, 40)]));
    }
    for (const u of def.urls || []) {
      for (const v of [].concat(node[u] || [])) {
        const s = typeof v === 'string' ? v : v && typeof v === 'object' ? v.url || v.contentUrl || v['@id'] || '' : '';
        if (s && typeof s === 'string' && !/^https?:\/\//i.test(s.trim())) out.push(issue('warning', 'url', at(u), [String(s).slice(0, 80)]));
      }
    }
    valueIssues(node, path, requiredSet(def), ctx.vocab, ctx, out);
    for (const [prop, sub] of Object.entries(def.nested || {})) {
      const vals = [].concat(node[prop] === undefined ? [] : node[prop]).map((v) => deref(v, ctx));
      vals.forEach((v, i) => {
        if (!v || typeof v !== 'object') {
          if (sub.required && sub.required.length && filled(v)) out.push(issue('warning', 'not-object', at(prop), [String(v).slice(0, 40)]));
          return;
        }
        if (typeof v['@id'] === 'string' && Object.keys(v).every((k) => k === '@id' || k === '@type')) {
          out.push(issue('info', 'id-unresolved', at(prop), [v['@id'].slice(0, 80)]));
          return;
        }
        const p = vals.length > 1 ? `${at(prop)}[${i + 1}]` : at(prop);
        const byType = sub.byType ? typesOf(v).map((tp) => own(sub.byType, tp)).find(Boolean) : null;
        checkNode(v, byType || sub, p, out, depth + 1, ctx);
        if (sub.requiredExceptLast && i < vals.length - 1) for (const req of sub.requiredExceptLast) if (!hasAny(v, req, ctx)) out.push(issue('error', 'required', `${p}.${req}`));
      });
    }
  }

  // ---------- RDFa → obiekt schema.org ----------
  function parsePrefixes(str) {
    const map = { schema: 'https://schema.org/' };
    const parts = String(str || '').trim().split(/\s+/);
    for (let i = 0; i + 1 < parts.length; i += 2) if (/:$/.test(parts[i])) map[parts[i].slice(0, -1).toLowerCase()] = parts[i + 1];
    return map;
  }

  // Termin RDFa → krótka nazwa schema.org albo null (inny słownik: og:, foaf:…).
  function rdfaTerm(term, vocab, prefixes) {
    const s = String(term || '').trim();
    if (!s) return null;
    if (SCHEMA_URL.test(s)) return shortType(s);
    const m = /^([a-z][\w-]*):(.+)$/i.exec(s);
    if (m) {
      const base = prefixes[m[1].toLowerCase()];
      return base && SCHEMA_URL.test(base) ? m[2] : null;
    }
    return vocab && SCHEMA_URL.test(vocab) ? s : null;
  }

  function rdfaToObject(item, prefixes, depth = 0) {
    if (!item || typeof item !== 'object' || depth > 12) return null;
    const p = item.prefix ? parsePrefixes(item.prefix) : prefixes || parsePrefixes('');
    const types = String(item.type || '').split(/\s+/).map((x) => rdfaTerm(x, item.vocab, p)).filter(Boolean);
    const o = {};
    if (types.length) o['@type'] = types.length === 1 ? types[0] : types;
    if (item.id) o['@id'] = item.id;
    for (const [k, vals] of Object.entries(item.props || {})) {
      const name = rdfaTerm(k, item.vocab, p);
      if (!name) continue;
      const mapped = vals.map((v) => (v && typeof v === 'object' ? rdfaToObject(v, p, depth + 1) : v)).filter((v) => v !== null);
      if (mapped.length) IonSEO.Schema.ownSet(o, name, mapped.length === 1 ? mapped[0] : mapped); // nazwa ze strony (np. „__proto__”)
    }
    return types.length || depth ? o : null;
  }

  // Microdata: typ jako pełny URL schema.org (inne słowniki pomijamy).
  function microToObject(item) {
    const o = IonSEO.Schema.itemToObject(item);
    const types = String(o['@type'] || '').split(/\s+/).filter((t) => SCHEMA_URL.test(t) || (t && !/[:/]/.test(t)));
    if (!types.length) return null;
    o['@type'] = types.length === 1 ? types[0] : types;
    return o;
  }

  // Węzły z JSON-LD (z @graph i zagnieżdżone, które mają @type), Microdata i RDFa.
  function collectNodes(schema) {
    const nodes = [];
    const visit = (v, source, block, top, el) => {
      if (nodes.length >= MAX_NODES || !v || typeof v !== 'object') return;
      if (Array.isArray(v)) return v.forEach((x) => visit(x, source, block, top, el));
      if (Array.isArray(v['@graph'])) v['@graph'].forEach((x) => visit(x, source, block, true, el));
      if (v['@type'] !== undefined) nodes.push({ data: v, source, block, top: !!top, types: typesOf(v), el: el || null });
      for (const [k, x] of Object.entries(v)) if (k !== '@graph' && x && typeof x === 'object') visit(x, source, block, false, null);
    };
    for (const b of (schema && schema.jsonld) || []) if (b.data) visit(b.data, 'JSON-LD', b.index, true, b.id || null);
    ((schema && schema.microdata) || []).forEach((it, i) => {
      const o = microToObject(it);
      if (o) visit(o, 'Microdata', i + 1, true, it.el || null);
    });
    ((schema && schema.rdfa) || []).forEach((it, i) => {
      const o = rdfaToObject(it);
      if (o && o['@type']) visit(o, 'RDFa', i + 1, true, it.el || null);
    });
    return nodes;
  }

  // Indeks @id → najpełniejszy węzeł; konflikty (ten sam @id, różne typy).
  function buildIndex(nodes, schema) {
    const index = new Map();
    const typesById = new Map();
    const add = (v) => {
      if (!v || typeof v !== 'object') return;
      if (Array.isArray(v)) return v.forEach(add);
      if (typeof v['@id'] === 'string') {
        const extra = Object.keys(v).filter((k) => !['@id', '@type', '@context'].includes(k)).length;
        const cur = index.get(v['@id']);
        if (extra && (!cur || Object.keys(cur).length < Object.keys(v).length)) index.set(v['@id'], v);
        if (extra && v['@type'] !== undefined) {
          const set = typesById.get(v['@id']) || new Set();
          set.add(typesOf(v).sort().join('+'));
          typesById.set(v['@id'], set);
        }
      }
      for (const [k, x] of Object.entries(v)) if (x && typeof x === 'object' && k !== '@context') add(x);
    };
    for (const b of (schema && schema.jsonld) || []) if (b.data) add(b.data);
    for (const n of nodes) if (n.source !== 'JSON-LD') add(n.data);
    const conflicts = [...typesById].filter(([, s]) => s.size > 1).map(([id, s]) => ({ id, types: [...s] }));
    // @id wskazywane przez inne węzły (do standaloneOnly).
    const referenced = new Set();
    const refs = (v, parentId) => {
      if (!v || typeof v !== 'object') return;
      if (Array.isArray(v)) return v.forEach((x) => refs(x, parentId));
      for (const [k, x] of Object.entries(v)) {
        if (k === '@graph' || k === '@context') continue;
        for (const y of [].concat(x)) {
          if (y && typeof y === 'object' && typeof y['@id'] === 'string' && y['@id'] !== parentId) referenced.add(y['@id']);
          refs(y, y && y['@id']);
        }
      }
    };
    for (const b of (schema && schema.jsonld) || []) if (b.data) (Array.isArray(b.data['@graph']) ? b.data['@graph'] : [].concat(b.data)).forEach((x) => refs(x, x && x['@id']));
    return { index, conflicts, referenced };
  }

  // ---------- słownik schema.org (opcjonalnie, leniwie) ----------
  const ancestorCache = new WeakMap();
  function ancestors(vocab, type) {
    let cache = ancestorCache.get(vocab);
    if (!cache) ancestorCache.set(vocab, (cache = new Map()));
    if (cache.has(type)) return cache.get(type);
    const out = new Set();
    const stack = [type];
    while (stack.length) {
      const t = stack.pop();
      if (out.has(t)) continue;
      out.add(t);
      for (const p of own(vocab.types, t) || []) stack.push(p);
    }
    cache.set(type, out);
    return out;
  }

  function vocabIssues(node, vocab) {
    const out = [];
    const known = node.types.filter((t) => own(vocab.types, t));
    for (const t of node.types) if (!own(vocab.types, t)) out.push(issue('warning', 'vocab-type', '@type', [t]));
    if (!known.length) return out;
    const anc = new Set();
    for (const t of known) ancestors(vocab, t).forEach((x) => anc.add(x));
    for (const key of Object.keys(node.data)) {
      if (key.startsWith('@')) continue;
      const prop = shortType(key);
      const domains = own(vocab.props, prop);
      if (!domains) out.push(issue('warning', 'vocab-prop', prop));
      else if (!domains.some((d) => anc.has(d))) out.push(issue('info', 'vocab-domain', prop, [known.join(', ')]));
    }
    return out;
  }

  // ---------- spójność z widoczną treścią ----------
  const ENTITIES = { amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>' };
  function normText(s) {
    return String(s || '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&(amp|nbsp|quot|apos|lt|gt);/g, (_, e) => ENTITIES[e])
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\u00a0]+/g, ' ')
      .trim();
  }

  // Liczby z tekstu: „1 299,00 zł”, „1,299.00”, „399.-” → 1299 / 399.
  function numbersIn(text) {
    const out = [];
    for (const m of String(text || '').matchAll(/\d[\d\s\u00a0.,']*/g)) {
      let s = m[0].replace(/[\s\u00a0']/g, '').replace(/[.,]$/, '');
      const lastSep = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
      const frac = s.length - lastSep - 1;
      if (lastSep >= 0 && (frac === 1 || frac === 2)) s = s.slice(0, lastSep).replace(/[.,]/g, '') + '.' + s.slice(lastSep + 1);
      else s = s.replace(/[.,]/g, '');
      const n = parseFloat(s);
      if (Number.isFinite(n)) out.push(n);
    }
    return out;
  }

  function visibleIndex(visible) {
    const blocks = ((visible && visible.blocks) || []).filter((b) => b && b.text && !b.hidden).map((b) => ({ id: b.id, norm: normText(b.text), raw: b.text }));
    const links = ((visible && visible.links) || []).map((l) => ({ id: l.id, norm: normText(l.text || l.ariaLabel || '') })).filter((l) => l.norm);
    const h1 = ((visible && visible.headings) || []).filter((h) => h.level === 1 && !h.hidden).map((h) => ({ id: h.id, norm: normText(h.text) }));
    return { blocks, links, h1 };
  }

  // Bloki zawierające tekst (dla długich wartości wystarczy początek).
  function findText(vi, value) {
    let n = normText(value);
    if (n.length < 2) return null;
    if (n.length > 80) n = n.slice(0, 80).replace(/\s\S*$/, '');
    return vi.blocks.filter((b) => b.norm.includes(n)).map((b) => b.id);
  }

  function findPrice(vi, price) {
    const p = parseFloat(String(price).replace(',', '.'));
    if (!Number.isFinite(p)) return null;
    return vi.blocks.filter((b) => numbersIn(b.raw).some((x) => Math.abs(x - p) < 0.005)).map((b) => b.id);
  }

  function firstOffer(node, ctx) {
    const o = deref([].concat(node.offers || [])[0], ctx);
    return o && typeof o === 'object' ? o : null;
  }

  // → {issues, ids} — ids = bloki, w których dane SĄ widoczne (podświetlenie).
  function consistency(node, def, vi, ctx) {
    const issues = [];
    const ids = new Set();
    const need = (prop, value, sev = 'warning') => {
      if (!filled(value) || typeof value === 'object') return;
      const found = findText(vi, value);
      if (found === null) return;
      if (found.length) found.forEach((x) => ids.add(x));
      else issues.push(issue(sev, 'not-visible', prop, [clip(normText(value), 60)]));
    };
    for (const prop of def.visible || []) need(prop, node[prop]);
    if (def.price) {
      const o = firstOffer(node, ctx);
      const price = o ? (filled(o.price) ? o.price : filled(o.lowPrice) ? o.lowPrice : get(o, 'priceSpecification.price', ctx)) : undefined;
      if (filled(price) && (typeof price === 'string' || typeof price === 'number')) {
        const found = findPrice(vi, price);
        if (found && found.length) found.forEach((x) => ids.add(x));
        else if (found) issues.push(issue('warning', 'price-not-visible', 'offers.price', [clip(price, 20)]));
      }
    }
    if (def.qa) {
      const qs = [].concat(node[def.qa] || []).map((q) => deref(q, ctx)).filter((q) => q && typeof q === 'object');
      qs.slice(0, 50).forEach((q, i) => {
        const p = qs.length > 1 ? `${def.qa}[${i + 1}]` : def.qa;
        need(`${p}.name`, q.name);
        const ans = deref([].concat(q.acceptedAnswer || q.suggestedAnswer || [])[0], ctx);
        if (ans && typeof ans === 'object') need(`${p}.acceptedAnswer.text`, ans.text);
      });
    }
    if (def.crumbs) {
      const items = [].concat(node.itemListElement || []).map((x) => deref(x, ctx)).filter((x) => x && typeof x === 'object');
      items.forEach((it, i) => {
        const name = filled(it.name) ? it.name : get(it, 'item.name', ctx);
        if (!filled(name) || typeof name === 'object') return;
        const n = normText(name);
        const hits = vi.links.filter((l) => l.norm === n || l.norm.includes(n)).map((l) => l.id);
        const inText = hits.length ? hits : findText(vi, name) || [];
        if (inText.length) inText.forEach((x) => ids.add(x));
        // Ostatni element (bieżąca strona) bywa tylko tytułem — łagodniej.
        else issues.push(issue(i === items.length - 1 ? 'info' : 'warning', 'not-visible', `itemListElement[${i + 1}].name`, [clip(n, 60)]));
      });
    }
    if (def.headline && filled(node.headline) && typeof node.headline === 'string' && vi.h1.length) {
      const h = normText(node.headline);
      const match = vi.h1.find((x) => x.norm === h || x.norm.includes(h) || h.includes(x.norm));
      if (match) ids.add(match.id);
      else issues.push(issue('info', 'headline-h1', 'headline', [clip(h, 60), clip(vi.h1[0].norm, 60)]));
    }
    return { issues, ids: [...ids] };
  }

  // Duplikaty ścieżki: zostaje najpoważniejsza (np. „image” zalecane w
  // Product snippet i wymagane w Merchant listing).
  const SEV_RANK = { error: 0, warning: 1, info: 2 };
  function dedupe(list) {
    const best = new Map();
    for (const i of list) {
      const key = ['required', 'recommended', 'one-of'].includes(i.code) ? `presence|${i.prop}` : `${i.code}|${i.prop}`;
      const cur = best.get(key);
      if (!cur || SEV_RANK[i.severity] < SEV_RANK[cur.severity]) best.set(key, i);
    }
    return list.filter((i) => best.get(['required', 'recommended', 'one-of'].includes(i.code) ? `presence|${i.prop}` : `${i.code}|${i.prop}`) === i);
  }

  // v1.6.2 (WL-22): oceny w każdej rodzinie — wartość poza skalą = błąd, licznik niecałkowity = ostrzeżenie
  // (formaty „60%” / „6/10” przyjmuje Google — nie są liczbą, więc zakresu nie sprawdzamy).
  function ratingIssues(node, out, ctx) {
    const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && NUMERIC.test(v.trim()) ? parseFloat(v) : null);
    const check = (raw, path) => {
      const obj = deref(raw, ctx);
      if (!obj || typeof obj !== 'object') return;
      const rv = num(obj.ratingValue);
      if (rv !== null) {
        const best = num(obj.bestRating);
        const worst = num(obj.worstRating);
        const hi = best === null ? 5 : best;
        const lo = worst === null ? 1 : worst;
        if (rv < lo || rv > hi) out.push(issue('error', 'rating-range', `${path}.ratingValue`, [clip(obj.ratingValue, 20), lo, hi], { requiredType: true }));
      }
      for (const k of ['ratingCount', 'reviewCount']) {
        const v = obj[k];
        if (!filled(v) || typeof v === 'object') continue;
        const ok = typeof v === 'number' ? Number.isInteger(v) : /^\d+$/.test(String(v).trim());
        if (!ok && !out.some((i) => i.prop === `${path}.${k}` && TYPE_CODES.includes(i.code))) out.push(issue('warning', 'rating-count', `${path}.${k}`, [clip(v, 20)]));
      }
    };
    [].concat(node.aggregateRating === undefined ? [] : node.aggregateRating).slice(0, 5).forEach((r) => check(r, 'aggregateRating'));
    [].concat(node.review === undefined ? [] : node.review).slice(0, 20).forEach((r) => {
      const rev = deref(r, ctx);
      if (rev && typeof rev === 'object') [].concat(rev.reviewRating === undefined ? [] : rev.reviewRating).forEach((x) => check(x, 'review.reviewRating'));
    });
    [].concat(node.reviewRating === undefined ? [] : node.reviewRating).forEach((x) => check(x, 'reviewRating'));
  }

  const FORMAT_CODES = ['date', 'duration', 'url', 'not-object', 'length'];
  const TYPE_CODES = ['number', 'integer', 'currency', 'enum', 'boolean', 'range'];
  const VISIBLE_CODES = ['not-visible', 'price-not-visible'];

  /*
   * validate(schema, vocab?, opts?) → { rulesDate, rulesVersion, vocabVersion,
   *   visibleChecked, nodes:[{family, types, source, block, top, el, docUrl,
   *   rulesDate, note, deprecated, profiles:[{rule, docUrl}], visibleIds, data,
   *   issues:[{severity, code, prop, params, rule}]}], idConflicts, findings,
   *   counts:{error, warning, info} }
   * opts.visible = { blocks:[{id,text,hidden}], headings, links } — bez niego
   * spójność z treścią nie jest sprawdzana (visibleChecked:false).
   * Walidujemy węzły z rodziną z TYPES (pozostałe — tylko słownikiem).
   */
  function validate(schema, vocab, opts) {
    const o = opts || {};
    const collected = collectNodes(schema);
    const { index, conflicts, referenced } = buildIndex(collected, schema);
    const ctx = { index, vocab: vocab || null };
    const vi = o.visible && o.visible.blocks ? visibleIndex(o.visible) : null;
    const nodes = [];
    for (const n of collected) {
      // Reguły tylko dla węzłów najwyższego poziomu (i z @graph): zagnieżdżone
      // (np. Review w Product) sprawdzają reguły rodzica — inaczej fałszywe
      // „brak itemReviewed”.
      // v1.6.2 (WL-11): wszystkie rodziny węzła; wycofane (HowTo…) nie wyłączają walidacji pozostałych.
      let fams = n.top ? familiesOf(n.types, vocab) : [];
      fams = fams.filter((f) => {
        const d = TYPES[f];
        if (d.standaloneOnly && typeof n.data['@id'] === 'string' && referenced.has(n.data['@id'])) return false;
        if (d.appliesIf && !d.appliesIf.some((p) => filled(n.data[p]))) return false;
        return true;
      });
      const active = fams.filter((f) => !TYPES[f].deprecated);
      const family = active[0] || fams[0] || null;
      let issues = [];
      const profiles = [];
      let visibleIds = [];
      if (active.length) {
        for (const fam of active) {
          const d = TYPES[fam];
          const own = [];
          checkNode(n.data, d, '', own, 0, ctx);
          issues.push(...own.map((i) => Object.assign(i, { rule: fam })));
          const offer = d.merchant ? firstOffer(n.data, ctx) : null;
          // Merchant listing: tylko Offer (AggregateOffer = product snippet).
          if (offer && !typesOf(offer).includes('AggregateOffer')) {
            const m = [];
            checkNode(n.data, MERCHANT, '', m, 0, ctx);
            issues.push(...m.map((i) => Object.assign(i, { rule: 'MerchantListing' })));
            profiles.push({ rule: 'MerchantListing', docUrl: DOCS + MERCHANT.doc });
          }
          if (vi && n.source === 'JSON-LD') {
            const c = consistency(n.data, d, vi, ctx);
            issues.push(...c.issues.map((i) => Object.assign(i, { rule: fam })));
            visibleIds = visibleIds.concat(c.ids);
          }
        }
        for (const fam of fams.filter((f) => TYPES[f].deprecated)) issues.push(issue('info', 'deprecated-type', '@type', [fam], { rule: fam }));
        ratingIssues(n.data, issues, ctx);
        if (active.some((f) => f === 'LocalBusiness' || f === 'Organization')) {
          const prop = filled(n.data.aggregateRating) ? 'aggregateRating' : filled(n.data.review) ? 'review' : null;
          if (prop) issues.push(issue('info', 'self-serving-review', prop, [DOCS + 'review-snippet'], { rule: family }));
        }
      } else {
        if (family && TYPES[family].qa && vi && n.source === 'JSON-LD') {
          const c = consistency(n.data, { qa: TYPES[family].qa }, vi, ctx);
          issues.push(...c.issues.map((i) => Object.assign(i, { rule: family })));
          visibleIds = c.ids;
        }
        // Bez reguł Google: typy wartości wg rangeIncludes.
        if (vocab && n.top) valueIssues(n.data, '', new Set(), vocab, ctx, issues);
        // v1.6.2 (WL-23): sam VideoGame nie daje wyniku Software App (Google, 2026-12-24).
        if (!family && n.top && n.types.includes('VideoGame')) issues.push(issue('info', 'videogame-only', '@type', []));
      }
      if (vocab) issues.push(...vocabIssues(n, vocab));
      issues = dedupe(issues);
      if (!family && !issues.length) continue;
      if (!family && !n.top) continue; // zagnieżdżone węzły bez reguł: tylko gdy mają problem ze słownikiem
      const fd = family ? TYPES[family] : null;
      nodes.push({
        family, families: fams, types: n.types, source: n.source, block: n.block, top: n.top, el: n.el,
        docUrl: fd ? DOCS + fd.doc : null, rulesDate: fd ? fd.date || RULES_DATE : null,
        note: fd ? fd.note || null : null, deprecated: fd && !active.length ? fd.deprecated || null : null,
        profiles, visibleIds, data: n.data, issues,
      });
    }
    const counts = { error: 0, warning: 0, info: 0 };
    for (const n of nodes) for (const i of n.issues) counts[i.severity]++;
    const findings = [];
    const fams = nodes.filter((n) => n.family);
    const sum = (pred) => fams.reduce((s, n) => s + n.issues.filter(pred).length, 0);
    if (counts.error) findings.push({ id: 'rich-required', severity: 'error', msgKey: 'findRichErrors', params: [counts.error, [...new Set(fams.filter((n) => n.issues.some((i) => i.severity === 'error')).map((n) => n.family))].join(', ')] });
    // Brak pól ZALECANYCH nie trafia do listy problemów strony (szum) —
    // widać go w karcie Schema i w audycie („ostrzeżenie”).
    const format = sum((i) => FORMAT_CODES.includes(i.code));
    if (format) findings.push({ id: 'rich-format', severity: 'warning', msgKey: 'findRichFormat', params: [format] });
    const typed = nodes.reduce((s, n) => s + n.issues.filter((i) => TYPE_CODES.includes(i.code) && i.severity !== 'error').length, 0);
    if (typed) findings.push({ id: 'rich-types', severity: 'warning', msgKey: 'findRichTypes', params: [typed] });
    const vis = sum((i) => VISIBLE_CODES.includes(i.code) && i.severity === 'warning');
    if (vis) findings.push({ id: 'rich-visible', severity: 'warning', msgKey: 'findRichVisible', params: [vis] });
    if (conflicts.length) findings.push({ id: 'rich-id-conflict', severity: 'warning', msgKey: 'findRichIdConflict', params: [conflicts.length, conflicts.slice(0, 3).map((c) => `${c.id} (${c.types.join(' / ')})`).join(', ')] });
    const dep = fams.filter((n) => n.deprecated);
    if (dep.length) findings.push({ id: 'rich-deprecated', severity: 'info', msgKey: 'findRichDeprecated', params: [[...new Set(dep.map((n) => n.family))].join(', ')] });
    if (vocab) {
      const v = nodes.reduce((s, n) => s + n.issues.filter((i) => i.code === 'vocab-type' || i.code === 'vocab-prop').length, 0);
      if (v) findings.push({ id: 'rich-vocab', severity: 'warning', msgKey: 'findRichVocab', params: [v] });
    }
    return { rulesDate: RULES_DATE, rulesVersion: RULES_VERSION, vocabVersion: vocab ? vocab.version : null, visibleChecked: !!vi, nodes, idConflicts: conflicts, findings, counts };
  }

  IonSEO.RichResults = {
    RULES_DATE, RULES_REVIEWED, RULES_SOURCE, RULES_STALE_MONTHS, RULES_VERSION, DOCS, isStale, TYPES, MERCHANT, TYPED, ENUMS, ISO_DATE, ISO_DURATION,
    familyOf, familiesOf, collectNodes, ancestors, validate, shortType, checkValue, rdfaToObject, numbersIn, normText,
  };
})(typeof window !== 'undefined' ? window : self);
