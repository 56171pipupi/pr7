'use strict';

/* =========================================================================
   tests.js — модульні перевірки (Native Unit Assertions).
   Лише вбудований console.assert(), без сторонніх бібліотек.
   Тестується чиста бізнес-логіка з app.js та створення картки
   як відокремленого DOM-вузла (без вставки в сторінку).
   Тести не змінюють інтерфейс, стан додатку чи localStorage:
   це перевіряється в кінці runUnitTests().
   ========================================================================= */

function runUnitTests() {
  let total = 0;
  let failed = 0;

  /** Обгортка над console.assert, що рахує перевірки. */
  function check(condition, message) {
    total += 1;
    if (!condition) {
      failed += 1;
    }
    console.assert(condition, `[unit] ${message}`);
  }

  /* Знімок стану ДО тестів: для перевірки відсутності побічних ефектів */
  const snapshot = {
    theme: document.documentElement.dataset.theme,
    state: store.currentState,
    games: JSON.stringify(store.games),
    query: store.query,
    listHtml: dom.list.innerHTML,
    storageLength: window.localStorage.length,
  };

  const XSS_IMG = '<img src=x onerror=alert(1)>';
  const LONG_260 = 'A'.repeat(260);
  const games = INITIAL_GAMES.map((game) => ({ ...game }));

  /* ---------- isValidState ---------- */
  check(isValidState('content') === true, 'isValidState: «content» є валідним станом');
  check(isValidState('error') === true, 'isValidState: «error» є валідним станом');
  check(isValidState('') === false, 'isValidState: порожній рядок не є станом');
  check(isValidState('  content  ') === false, 'isValidState: рядок із пробілами навколо не є станом');
  check(isValidState('Content') === false, 'isValidState: назва стану чутлива до регістру');
  check(isValidState('success') === false, 'isValidState: невідома назва не є станом');
  check(isValidState(null) === false, 'isValidState: null не є станом');
  check(isValidState(42) === false, 'isValidState: число не є станом');
  check(isValidState(['content']) === false, 'isValidState: масив не є станом');

  /* ---------- normalizeQuery ---------- */
  check(normalizeQuery('  HaDeS ') === 'hades', 'normalizeQuery: обрізає пробіли й переводить у нижній регістр');
  check(normalizeQuery('     ') === '', 'normalizeQuery: рядок із пробілів стає порожнім');
  check(normalizeQuery(undefined) === '', 'normalizeQuery: undefined → порожній рядок');
  check(normalizeQuery(123) === '', 'normalizeQuery: число → порожній рядок');

  /* ---------- filterGames ---------- */
  const hollow = filterGames(games, 'hollow');
  check(hollow.length === 1 && hollow[0].id === 5, 'filterGames: знаходить гру за частиною назви');
  check(filterGames(games, 'HADES').length === 1, 'filterGames: пошук не залежить від регістру');
  check(filterGames(games, '').length === games.length, 'filterGames: порожній запит повертає всі ігри');
  check(filterGames(games, '    ').length === games.length, 'filterGames: запит із пробілів повертає всі ігри');
  check(filterGames(games, 'zzz').length === 0, 'filterGames: неіснуюча назва → порожній результат');
  check(filterGames(games, XSS_IMG).length === 0, 'filterGames: HTML-рядок обробляється як звичайний текст');
  check(filterGames(games, LONG_260).length === 0, 'filterGames: рядок 260 символів не ламає фільтр');
  check(Array.isArray(filterGames(null, 'a')) && filterGames(null, 'a').length === 0, 'filterGames: не масив → порожній масив');

  const lengthBefore = games.length;
  const allGames = filterGames(games, '');
  check(allGames !== games, 'filterGames: повертає новий масив, а не посилання на вхідний');
  check(games.length === lengthBefore, 'filterGames: не змінює вхідний масив');

  /* ---------- getEmptyReason ---------- */
  check(getEmptyReason(0, 0) === 'no-items', 'getEmptyReason: усе видалено → «no-items»');
  check(getEmptyReason(6, 0) === 'no-results', 'getEmptyReason: пошук без збігів → «no-results»');
  check(getEmptyReason(6, 3) === null, 'getEmptyReason: є дані → null');

  /* ---------- validateEmail ---------- */
  check(validateEmail('name@mail.com').isValid === true, 'validateEmail: коректна адреса проходить');
  check(validateEmail('  name@mail.com  ').isValid === true, 'validateEmail: пробіли навколо адреси ігноруються');
  check(validateEmail('').isValid === false, 'validateEmail: порожній рядок відхиляється');
  check(validateEmail('    ').isValid === false, 'validateEmail: рядок із пробілів відхиляється');
  check(validateEmail('name@mail').isValid === false, 'validateEmail: адреса без домену відхиляється');
  check(validateEmail('na me@mail.com').isValid === false, 'validateEmail: пробіл усередині адреси відхиляється');
  check(validateEmail(`${LONG_260}@mail.com`).isValid === false, 'validateEmail: адреса довша за 254 символи відхиляється');
  check(validateEmail(null).isValid === false, 'validateEmail: null відхиляється без винятку');
  check(validateEmail(12345).isValid === false, 'validateEmail: число відхиляється без винятку');
  check(validateEmail('').message !== '', 'validateEmail: для помилки повертається текст повідомлення');

  /* ---------- formatRating ---------- */
  check(formatRating(9) === '9,0', 'formatRating: ціле число показується з одним знаком після коми');
  check(formatRating(9.3) === '9,3', 'formatRating: використовується українська десяткова кома');

  /* ---------- createCard: DOM-взаємодія та захист від XSS ---------- */
  const xssCard = createCard({ id: 99, title: XSS_IMG, genre: 'rpg', year: 2026, rating: 7 });
  check(xssCard.isConnected === false, 'createCard: картка створюється поза документом');
  check(xssCard.querySelector('img') === null, 'createCard: HTML у назві не перетворюється на елемент <img>');
  check(xssCard.querySelector('.card__title').textContent === XSS_IMG, 'createCard: назва вставлена як текст (textContent)');
  check(xssCard.querySelector('[data-action="delete"]').getAttribute('aria-label') === `Видалити ${XSS_IMG}`,
    'createCard: кнопка видалення має доступну назву з назвою гри');

  const unknownGenreCard = createCard({ id: 100, title: 'Test', genre: 'puzzle', year: 2026, rating: 8 });
  check(unknownGenreCard.querySelector('.badge').textContent === 'Інше', 'createCard: невідомий жанр → бейдж «Інше»');
  check(unknownGenreCard.querySelector('.card__cover--puzzle') === null, 'createCard: невідомий жанр не створює зайвий клас');

  /* ---------- Відсутність побічних ефектів ---------- */
  check(document.documentElement.dataset.theme === snapshot.theme, 'Побічні ефекти: тема не змінилася');
  check(store.currentState === snapshot.state, 'Побічні ефекти: стан екрана не змінився');
  check(JSON.stringify(store.games) === snapshot.games && store.query === snapshot.query, 'Побічні ефекти: дані додатку не змінилися');
  check(dom.list.innerHTML === snapshot.listHtml, 'Побічні ефекти: список на сторінці не змінився');
  check(window.localStorage.length === snapshot.storageLength, 'Побічні ефекти: localStorage не змінився');

  const passed = total - failed;
  if (failed === 0) {
    console.info(`[unit] Усі перевірки пройдено: ${passed}/${total}`);
  } else {
    console.error(`[unit] Не пройдено перевірок: ${failed} з ${total}`);
  }

  return { total, passed, failed };
}

document.addEventListener('DOMContentLoaded', runUnitTests);
