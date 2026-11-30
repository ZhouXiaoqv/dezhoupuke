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

  button.addEventListener('click', async () => {
    if (!authToken || button.disabled) return;
    button.disabled = true;
    try {
      const response = await fetch(session, { method: 'POST', headers: { Authorization: `Bearer ${authToken}` } });
      if (!response.ok) throw new Error((await response.json()).error);
      location.assign(entry);
    } catch (error) {
      showError(error.message || '暂时无法打开游戏');
    } finally {
      button.disabled = false;
    }
  });

  window.addEventListener('lobby:session-cleared', () => {
    fetch(session, { method: 'DELETE', keepalive: true }).catch(() => {});
  });
})();
