/*
 * Ion SEO — prośba o ocenę w Chrome Web Store. Pasek pojawia się po udanej akcji
 * (pobranie pliku, kopiowanie), gdy od pierwszego użycia minęło 7 dni i było
 * 5 różnych dni użycia. „✕” i „Zgłoś błąd” odkładają go o 30 dni; „Oceń”
 * (w pasku lub w stopce) wyłącza na stałe. Licznik tylko w storage.local.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const KEY = 'ionseo_rating';
  const DAY = 86400000;
  const MIN_AGE = 7 * DAY;
  const MIN_DAYS = 5;
  const SNOOZE = 30 * DAY;

  // Jedna kolejka odczyt-zmiana-zapis, żeby równoległe zdarzenia się nie nadpisały.
  let chain = Promise.resolve();
  function update(fn) {
    chain = chain.catch(() => {}).then(async () => {
      const next = fn(Object.assign({ since: 0, days: 0, lastDay: '', rated: false, dismissedAt: 0 }, await IonSEO.Storage.get(KEY, null)));
      await IonSEO.Storage.set(KEY, next);
      return next;
    });
    return chain;
  }

  function touch(now = Date.now()) {
    const day = new Date(now).toDateString();
    return update((s) => (s.lastDay === day ? s : Object.assign(s, { since: s.since || now, days: s.days + 1, lastDay: day })));
  }

  const due = (s, now = Date.now()) => !s.rated && s.days >= MIN_DAYS && now - s.since >= MIN_AGE && now - s.dismissedAt >= SNOOZE;

  const rated = () => update((s) => Object.assign(s, { rated: true }));
  const dismiss = (now = Date.now()) => update((s) => Object.assign(s, { dismissedAt: now }));

  function show() {
    const footer = document.querySelector('.ion-page > .ion-footer');
    if (!footer || document.querySelector('.ion-rating')) return;
    const t = IonSEO.t;
    const bar = document.createElement('aside');
    bar.className = 'ion-rating';
    bar.setAttribute('aria-label', t('ratingText'));
    const text = document.createElement('span');
    text.textContent = t('ratingText');
    const link = (href, label, cls, onClick) => {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = cls;
      a.textContent = label;
      a.addEventListener('click', () => {
        onClick();
        bar.remove();
      });
      return a;
    };
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ion-rating-close';
    close.textContent = '✕';
    close.setAttribute('aria-label', t('ratingClose'));
    close.addEventListener('click', () => {
      dismiss();
      bar.remove();
    });
    bar.append(text, link(global.IonLayout.LINKS.reviews, t('ratingRate'), 'ion-rating-rate', rated), link(global.IonLayout.bugUrl(), t('footerBug'), 'ion-rating-bug', () => dismiss()), close);
    footer.before(bar);
  }

  async function success() {
    if (typeof document === 'undefined') return;
    if (due(await touch())) show();
  }

  IonSEO.Rating = { KEY, touch, due, rated, dismiss, success };
})(typeof window !== 'undefined' ? window : self);
