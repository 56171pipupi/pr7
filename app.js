'use strict';

/* =========================================================================
   app.js — логіка станів екрана, перемикання розділів і теми.
   Видимість змінюється ЛИШЕ через classList (клас .is-hidden),
   без element.style. Дані користувача виводяться ЛИШЕ через textContent.
   ========================================================================= */

/* ---------- Дані (імітація відповіді сервера) ---------- */

const INITIAL_GAMES = Object.freeze([
  { id: 1, title: 'Hades', genre: 'action', year: 2020, rating: 9.3 },
  { id: 2, title: 'Disco Elysium', genre: 'rpg', year: 2019, rating: 9.1 },
  { id: 3, title: 'Stardew Valley', genre: 'indie', year: 2016, rating: 8.9 },
  { id: 4, title: 'Into the Breach', genre: 'strategy', year: 2018, rating: 8.7 },
  { id: 5, title: 'Hollow Knight', genre: 'action', year: 2017, rating: 9.0 },
  { id: 6, title: "Baldur's Gate 3", genre: 'rpg', year: 2023, rating: 9.6 },
]);

const GENRE_LABELS = Object.freeze({
  action: 'Екшн',
  rpg: 'Рольова',
  indie: 'Інді',
  strategy: 'Стратегія',
});

const STATES = Object.freeze(['loading', 'content', 'empty', 'error']);

const STATE_MESSAGES = Object.freeze({
  loading: 'Завантаження списку ігор.',
  content: 'Список ігор показано.',
  empty: 'Список порожній.',
  error: 'Не вдалося завантажити список.',
});

const EMPTY_VARIANTS = Object.freeze({
  'no-results': {
    title: 'Нічого не знайдено',
    text: (query) => `Ігор із назвою «${query}» на полиці немає. Перевірте написання або скиньте пошук.`,
    action: 'Скинути пошук',
  },
  'no-items': {
    title: 'Полиця порожня',
    text: () => 'Ви видалили всі ігри зі списку. Поверніть стартовий набір, щоб продовжити.',
    action: 'Відновити список',
  },
});

const LOADING_DELAY_MS = 1600;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX_LENGTH = 254;

/* =========================================================================
   ЧИСТІ ФУНКЦІЇ (бізнес-логіка)
   Не читають і не змінюють DOM чи глобальний стан: результат залежить
   лише від аргументів. Саме їх перевіряє js/tests.js.
   ========================================================================= */

/** Чи є рядок відомою назвою стану екрана. */
function isValidState(state) {
  return typeof state === 'string' && STATES.includes(state);
}

/** Нормалізує пошуковий запит: обрізає пробіли, нижній регістр. Не рядок → ''. */
function normalizeQuery(query) {
  return typeof query === 'string' ? query.trim().toLowerCase() : '';
}

/** Повертає НОВИЙ масив ігор, назва яких містить запит. Вхідний масив не змінюється. */
function filterGames(games, query) {
  if (!Array.isArray(games)) {
    return [];
  }
  const normalized = normalizeQuery(query);
  if (normalized === '') {
    return games.slice();
  }
  return games.filter((game) => normalizeQuery(game.title).includes(normalized));
}

/** Причина порожнього стану: 'no-items', 'no-results' або null, якщо показувати дані. */
function getEmptyReason(totalCount, visibleCount) {
  if (totalCount === 0) {
    return 'no-items';
  }
  if (visibleCount === 0) {
    return 'no-results';
  }
  return null;
}

/** Перевіряє адресу пошти. Повертає { isValid, message }. */
function validateEmail(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return { isValid: false, message: 'Введіть адресу електронної пошти.' };
  }
  const email = value.trim();
  if (email.length > EMAIL_MAX_LENGTH) {
    return { isValid: false, message: `Адреса не може бути довшою за ${EMAIL_MAX_LENGTH} символи.` };
  }
  if (!EMAIL_PATTERN.test(email)) {
    return { isValid: false, message: 'Адреса має містити «@» і домен, наприклад name@mail.com.' };
  }
  return { isValid: true, message: '' };
}

/** Оцінка у форматі uk-UA з одним знаком після коми: 9 → «9,0». */
function formatRating(rating) {
  return rating.toLocaleString('uk-UA', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/* ---------- Посилання на DOM ---------- */

const dom = {
  root: document.documentElement,
  navTabs: document.querySelectorAll('[data-view]'),
  views: document.querySelectorAll('[data-view-panel]'),
  themeToggle: document.getElementById('theme-toggle'),
  search: document.getElementById('search'),
  refreshBtn: document.getElementById('refresh-btn'),
  retryBtn: document.getElementById('retry-btn'),
  switchButtons: document.querySelectorAll('[data-switch]'),
  stateBlocks: document.querySelectorAll('[data-state]'),
  announcer: document.getElementById('state-announcer'),
  listTitle: document.getElementById('list-title'),
  list: document.getElementById('game-list'),
  resultsCount: document.getElementById('results-count'),
  cardTemplate: document.getElementById('game-card-template'),
  emptyTitle: document.getElementById('empty-title'),
  emptyText: document.getElementById('empty-text'),
  emptyAction: document.getElementById('empty-action'),
  validationForm: document.getElementById('validation-form'),
  emailInput: document.getElementById('email'),
  emailError: document.getElementById('email-error'),
  emailSuccess: document.getElementById('email-success'),
};

/* ---------- Стан додатку ---------- */

const store = {
  games: [],
  query: '',
  currentState: 'loading',
  loadingTimerId: null,
};

function copyInitialGames() {
  return INITIAL_GAMES.map((game) => ({ ...game }));
}

/* =========================================================================
   renderState(stateName) — показує цільовий стан, ховає решту.
   ========================================================================= */

function renderState(stateName) {
  if (!isValidState(stateName)) {
    return;
  }

  dom.stateBlocks.forEach((block) => {
    block.classList.toggle('is-hidden', block.dataset.state !== stateName);
  });

  dom.switchButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.switch === stateName));
  });

  store.currentState = stateName;
  dom.announcer.textContent = STATE_MESSAGES[stateName];
}

/* ---------- Рендер списку (content / empty) ---------- */

/** Створює відокремлений (не вставлений у сторінку) елемент картки. */
function createCard(game) {
  const card = dom.cardTemplate.content.firstElementChild.cloneNode(true);

  card.dataset.id = String(game.id);
  if (Object.hasOwn(GENRE_LABELS, game.genre)) {
    card.querySelector('.card__cover').classList.add(`card__cover--${game.genre}`);
  }
  card.querySelector('.card__initial').textContent = game.title.charAt(0);
  card.querySelector('.card__title').textContent = game.title;
  card.querySelector('.badge').textContent = GENRE_LABELS[game.genre] ?? 'Інше';
  card.querySelector('.card__year').textContent = String(game.year);
  card.querySelector('.card__rating-value').textContent = formatRating(game.rating);
  card.querySelector('[data-action="delete"]').setAttribute('aria-label', `Видалити ${game.title}`);

  return card;
}

function showEmpty(reason) {
  const variant = EMPTY_VARIANTS[reason];

  dom.emptyTitle.textContent = variant.title;
  dom.emptyText.textContent = variant.text(store.query.trim());
  dom.emptyAction.textContent = variant.action;
  dom.list.replaceChildren();

  renderState('empty');
}

function renderCatalog() {
  const visibleGames = filterGames(store.games, store.query);
  const emptyReason = getEmptyReason(store.games.length, visibleGames.length);

  if (emptyReason !== null) {
    showEmpty(emptyReason);
    return;
  }

  const fragment = document.createDocumentFragment();
  visibleGames.forEach((game) => fragment.append(createCard(game)));
  dom.list.replaceChildren(fragment);
  dom.resultsCount.textContent = `Показано: ${visibleGames.length} з ${store.games.length}`;

  renderState('content');
}

function resetCatalog() {
  store.games = copyInitialGames();
  store.query = '';
  dom.search.value = '';
  renderCatalog();
}

/* ---------- Керування фокусом (ПР7, дефект D-02) ---------- */

function isFocusLost() {
  const active = document.activeElement;
  return active === null || active === document.body || active.closest('.is-hidden') !== null;
}

/** Після зміни стану повертає фокус туди, де користувач продовжить роботу. */
function restoreFocus(trigger) {
  if (!isFocusLost()) {
    return;
  }
  if (trigger && !trigger.disabled && trigger.closest('.is-hidden') === null) {
    trigger.focus();
  } else if (store.currentState === 'empty') {
    dom.emptyAction.focus();
  } else if (store.currentState === 'content') {
    dom.listTitle.focus();
  }
}

/* ---------- Імітація асинхронного завантаження ---------- */

function setControlsBusy(isBusy) {
  dom.refreshBtn.disabled = isBusy;
  dom.retryBtn.disabled = isBusy;
}

function cancelPendingLoad() {
  if (store.loadingTimerId !== null) {
    window.clearTimeout(store.loadingTimerId);
    store.loadingTimerId = null;
  }
  setControlsBusy(false);
}

/** trigger — кнопка, що запустила завантаження (null під час першого відкриття). */
function simulateFetch(trigger = null) {
  cancelPendingLoad();
  renderState('loading');
  setControlsBusy(true);

  store.loadingTimerId = window.setTimeout(() => {
    store.loadingTimerId = null;
    setControlsBusy(false);
    store.games = copyInitialGames();
    renderCatalog();
    if (trigger !== null) {
      restoreFocus(trigger);
    }
  }, LOADING_DELAY_MS);
}

/* ---------- Панель тестування станів ---------- */

function handleStateSwitch(stateName) {
  cancelPendingLoad();

  switch (stateName) {
    case 'content':
      if (filterGames(store.games, store.query).length === 0) {
        resetCatalog();
      } else {
        renderCatalog();
      }
      break;
    case 'empty':
      showEmpty(normalizeQuery(store.query) === '' ? 'no-items' : 'no-results');
      break;
    default:
      renderState(stateName);
  }
}

/* ---------- Видалення картки ---------- */

function focusAfterDelete(removedIndex) {
  if (store.currentState === 'empty') {
    dom.emptyAction.focus();
    return;
  }

  const deleteButtons = dom.list.querySelectorAll('[data-action="delete"]');
  const target = deleteButtons[Math.min(removedIndex, deleteButtons.length - 1)];
  if (target) {
    target.focus();
  }
}

function handleListClick(event) {
  const button = event.target.closest('[data-action="delete"]');
  if (!button) {
    return;
  }

  const card = button.closest('.card');
  const removedIndex = Array.from(dom.list.children).indexOf(card);
  const id = Number(card.dataset.id);

  store.games = store.games.filter((game) => game.id !== id);
  renderCatalog();
  focusAfterDelete(removedIndex);
}

/* ---------- Розділи (Каталог / UI-Kit) ---------- */

function showView(viewName) {
  dom.views.forEach((view) => {
    view.classList.toggle('is-hidden', view.dataset.viewPanel !== viewName);
  });

  dom.navTabs.forEach((tab) => {
    const isActive = tab.dataset.view === viewName;
    tab.classList.toggle('is-active', isActive);
    if (isActive) {
      tab.setAttribute('aria-current', 'page');
    } else {
      tab.removeAttribute('aria-current');
    }
  });
}

/* ---------- Тема: змінюється лише атрибут, токени роблять решту ---------- */

function applyTheme(theme) {
  dom.root.dataset.theme = theme;
  dom.themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
}

function toggleTheme() {
  applyTheme(dom.root.dataset.theme === 'dark' ? 'light' : 'dark');
}

/* ---------- Валідація поля в UI-Kit (DOM-обгортка над validateEmail) ---------- */

function handleEmailSubmit(event) {
  event.preventDefault();

  const { isValid, message } = validateEmail(dom.emailInput.value);

  dom.emailInput.setAttribute('aria-invalid', String(!isValid));
  dom.emailError.textContent = message;
  dom.emailError.classList.toggle('is-hidden', isValid);
  dom.emailSuccess.classList.toggle('is-hidden', !isValid);

  if (!isValid) {
    dom.emailInput.focus();
  }
}

/* ---------- Ініціалізація ---------- */

function bindEvents() {
  dom.navTabs.forEach((tab) => {
    tab.addEventListener('click', () => showView(tab.dataset.view));
  });

  dom.themeToggle.addEventListener('click', toggleTheme);

  dom.switchButtons.forEach((button) => {
    button.addEventListener('click', () => handleStateSwitch(button.dataset.switch));
  });

  dom.refreshBtn.addEventListener('click', () => simulateFetch(dom.refreshBtn));
  dom.retryBtn.addEventListener('click', () => simulateFetch(dom.retryBtn));

  dom.emptyAction.addEventListener('click', () => {
    resetCatalog();
    dom.search.focus();
  });

  dom.search.addEventListener('input', (event) => {
    store.query = event.target.value;
    if (store.currentState === 'loading' || store.currentState === 'error') {
      return;
    }
    renderCatalog();
  });

  dom.list.addEventListener('click', handleListClick);
  dom.validationForm.addEventListener('submit', handleEmailSubmit);
}

function init() {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(prefersDark ? 'dark' : 'light');
  bindEvents();
  simulateFetch();
}

init();
