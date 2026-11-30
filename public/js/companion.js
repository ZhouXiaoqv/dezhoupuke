(async () => {
  let game;
  try {
    const response = await fetch('/api/companion', { cache: 'no-store' });
    if (!response.ok) return;
    game = await response.json();
  } catch {
    return;
  }
  const entry = new URL(game.path, location.origin);
  if (entry.origin !== location.origin || !entry.pathname.endsWith('/')) return;
  const session = new URL('_session', entry);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lobby-top-btn';
  button.textContent = game.name;
  document.getElementById('lobbyTopBar').append(button);

  const coverButton = document.getElementById('lobbyCompanionCover');
  const buttons = [button, coverButton];
  document.getElementById('lobbyCompanionName').textContent = game.name;
  document.getElementById('lobbyOtherGames').hidden = false;

  async function openGame() {
    if (!authToken || button.disabled) return;
    buttons.forEach(entryButton => { entryButton.disabled = true; });
    try {
      const response = await fetch(session, { method: 'POST', headers: { Authorization: `Bearer ${authToken}` } });
      if (!response.ok) throw new Error((await response.json()).error);
      location.assign(entry);
    } catch (error) {
      showError(error.message || '暂时无法打开游戏');
    } finally {
      buttons.forEach(entryButton => { entryButton.disabled = false; });
    }
  }
  buttons.forEach(entryButton => entryButton.addEventListener('click', openGame));

  window.addEventListener('lobby:session-cleared', () => {
    fetch(session, { method: 'DELETE', keepalive: true }).catch(() => {});
  });
})();
