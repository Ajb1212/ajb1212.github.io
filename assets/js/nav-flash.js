/*
 * "You are here" flash: after an in-page link scrolls to a section,
 * briefly highlight that section's heading so the eye lands on it.
 * The flash waits until scrolling stops, and replays on repeat clicks.
 */
(() => {
  const CLASS = 'is-arrived';
  const DURATION = 1600; // keep in sync with the CSS animation

  function titleOf(id) {
    const section = id && document.getElementById(id);
    return section ? section.querySelector(':scope > .section-title') : null;
  }

  function flash(title) {
    title.classList.remove(CLASS);
    void title.offsetWidth;            // restart the animation if it is running
    title.classList.add(CLASS);
    clearTimeout(title._flashTimer);
    title._flashTimer = setTimeout(() => title.classList.remove(CLASS), DURATION);
  }

  // Run cb once scrolling has settled (or right away if no scroll happens).
  function afterScroll(cb) {
    let timer, done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(cap);
      removeEventListener('scroll', onScroll);
      cb();
    };
    const onScroll = () => { clearTimeout(timer); timer = setTimeout(finish, 120); };
    addEventListener('scroll', onScroll, { passive: true });
    timer = setTimeout(finish, 150);   // already in place: no scroll events
    const cap = setTimeout(finish, 2500);
  }

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;
    const title = titleOf(decodeURIComponent(link.getAttribute('href').slice(1)));
    if (title) afterScroll(() => flash(title));
  });

  // Arriving from a shared link such as /#projects
  if (location.hash) {
    const title = titleOf(decodeURIComponent(location.hash.slice(1)));
    if (title) addEventListener('load', () => afterScroll(() => flash(title)), { once: true });
  }
})();
