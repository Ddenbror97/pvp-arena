// Loading check 2026-12-01 (perf lab on the owner's laptop): for the build after #450, the
// island's model files and its picture files come from the repository at that commit (they are
// not on the live site until it is deployed); everything else from the page's own site.
(() => {
  const RAW = "https://raw.githubusercontent.com/Ddenbror97/pvp-arena/e65bbcf4ed6028ab1a89bca0c1aee7870698cb37/public";
  const own = window.fetch.bind(window);
  window.__labRedirected = 0;
  window.fetch = (input, init) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(href, location.href);
    if (u.origin === location.origin && /^\/fps\/br\/(models\/[^/]+\.glb|textures\/)/.test(u.pathname)) {
      window.__labRedirected++;
      // (No cache mode from the game: GitHub's copy is a different URL anyway.)
      const { cache, ...rest } = init ?? {};
      return own(RAW + u.pathname, rest);
    }
    return own(input, init);
  };
})();
