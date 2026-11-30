(async () => {
  let games;
  try {
    const response = await fetch('/api/companions', { cache: 'no-store' });
    if (!response.ok) return;
    games = (await response.json()).games;
    if (!Array.isArray(games)) return;
  } catch {
    return;
  }

  const gallery = document.getElementById('lobbyGameGallery');
  const template = document.getElementById('lobbyGameTemplate');
  const sessions = [];

  for (const game of games) {
    const entry = new URL(game.path, location.origin);
    const image = new URL(game.cover, location.origin);
    if (entry.origin !== location.origin || !entry.pathname.endsWith('/') || image.origin !== location.origin) continue;
    const session = new URL('_session', entry);
    sessions.push(session);

    const shortcut = document.createElement('button');
    shortcut.type = 'button';
    shortcut.className = 'lobby-top-btn';
    shortcut.textContent = game.name;
    document.getElementById('lobbyTopBar').append(shortcut);

    const cover = template.content.firstElementChild.cloneNode(true);
    cover.querySelector('img').src = image;
    cover.querySelector('.lobby-game-cover-caption > span').textContent = game.name;
    gallery.append(cover);
    const buttons = [shortcut, cover];

    async function openGame() {
      if (!authToken || shortcut.disabled) return;
      buttons.forEach(button => { button.disabled = true; });
      try {
        const response = await fetch(session, { method: 'POST', headers: { Authorization: `Bearer ${authToken}` } });
        if (!response.ok) throw new Error((await response.json()).error);
        location.assign(entry);
      } catch (error) {
        showError(error.message || '暂时无法打开游戏');
      } finally {
        buttons.forEach(button => { button.disabled = false; });
      }
    }

    buttons.forEach(button => button.addEventListener('click', openGame));
  }

  document.getElementById('lobbyOtherGames').hidden = sessions.length === 0;
  window.addEventListener('lobby:session-cleared', () => {
    for (const session of sessions) fetch(session, { method: 'DELETE', keepalive: true }).catch(() => {});
  });
})();
