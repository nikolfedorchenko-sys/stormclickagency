// Тема до першого малювання – окремим файлом, щоб політика безпеки сторінки не дозволяла вбудованих скриптів.
(function () {
  try {
    var t = localStorage.getItem('theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) {
    /* приватний режим */
  }
})();
