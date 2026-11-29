/**
 * Test room lifecycle: grace period, disconnect handling, reconnection
 */
const WebSocket = require('ws');

const URL = process.env.POKER_TEST_URL.replace('http:', 'ws:');
let passed = 0, failed = 0;
const RUN_ID = Date.now().toString(36);

function assert(cond, msg) {
  if (cond) { console.log(`  PASS ${msg}`); passed++; }
  else { console.log(`  FAIL ${msg}`); failed++; }
}

function createClient(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    const messages = [];
    const username = `${name}${RUN_ID}`.slice(0, 12);
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'user:register', data: { username, password: 'test123' } }));
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      messages.push(msg);
      if (msg.type === 'user:registered') {
        resolve({ ws, playerId: msg.data.playerId, name, messages, send(type, data = {}) {
          ws.send(JSON.stringify({ type, data }));
        }});
      }
    });
    ws.on('error', reject);
  });
}

function waitForMessage(client, type, timeout = 3000, matches = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${type}`)), timeout);
    const check = () => {
      const idx = client.messages.findIndex(m => m.type === type && matches(m.data));
      if (idx >= 0) {
        clearTimeout(timer);
        resolve(client.messages.splice(idx, 1)[0]);
      } else {
        setTimeout(check, 50);
      }
    };
    check();
  });
}

function drainMessages(client) {
  const msgs = [...client.messages];
  client.messages.length = 0;
  return msgs;
}

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function run() {
  console.log('\n=== Room Lifecycle Test ===\n');

  // Test 1: Room survives after host disconnects
  console.log('1. Host creates room, then disconnects...');
  const host = await createClient('Host');
  host.send('room:create', { name: 'Host' });
  const created = await waitForMessage(host, 'room:created');
  const code = created.data.code;
  assert(code, `Room created: ${code}`);
  assert(created.data.tableStyle === 'classic', 'Older clients create the classic table by default');

  // Check room exists in list
  host.send('room:list');
  await sleep(300);
  let listMsg = host.messages.find(m => m.type === 'room:list');
  if (!listMsg) { drainMessages(host); host.send('room:list'); await sleep(300); listMsg = host.messages.find(m => m.type === 'room:list'); }
  assert(listMsg && listMsg.data.rooms.some(r => r.code === code), 'Room appears in public list');
  drainMessages(host);

  // Host disconnects
  console.log('   Host disconnects...');
  host.ws.close();
  await sleep(500);

  // Test 2: Room should still exist (grace period)
  console.log('\n2. Room should survive grace period (checking room list)...');
  const checker = await createClient('Checker');
  checker.send('room:list');
  await sleep(500);
  const list2 = checker.messages.find(m => m.type === 'room:list');
  const roomStillExists = list2 && list2.data.rooms.some(r => r.code === code);
  assert(roomStillExists, `Room ${code} still in list after host disconnect`);
  drainMessages(checker);

  // Test 3: New player can join the surviving room
  console.log('\n3. New player joins surviving room...');
  const p2 = await createClient('Player2');
  p2.send('room:join', { code, name: 'Player2' });
  await sleep(500);
  const joined = p2.messages.find(m => m.type === 'room:joined');
  assert(joined && joined.data.code === code, 'Player2 joined the surviving room');
  drainMessages(p2);

  // Test 4: When Player2 leaves, room enters grace period again
  console.log('\n4. Player2 explicitly leaves...');
  p2.send('room:leave');
  await sleep(300);
  const leftMsg = p2.messages.find(m => m.type === 'room:left');
  assert(!!leftMsg, 'Player2 received room:left confirmation');
  drainMessages(p2);

  // Room should still be in list (grace period)
  checker.send('room:list');
  await sleep(500);
  const list3 = checker.messages.find(m => m.type === 'room:list');
  const roomAfterLeave = list3 && list3.data.rooms.some(r => r.code === code);
  assert(roomAfterLeave, `Room ${code} still exists after last player leaves (grace period)`);
  drainMessages(checker);

  // Test 5: Another player joins during grace period
  console.log('\n5. New player joins during grace period...');
  const p3 = await createClient('Player3');
  p3.send('room:join', { code, name: 'Player3' });
  await sleep(500);
  const joined3 = p3.messages.find(m => m.type === 'room:joined');
  assert(joined3 && joined3.data.code === code, 'Player3 joined during grace period');
  drainMessages(p3);

  // Test 6: Multiple players - one disconnects, room survives
  console.log('\n6. Add Player4, then Player3 disconnects...');
  const p4 = await createClient('Player4');
  p4.send('room:join', { code, name: 'Player4' });
  await sleep(500);
  const joined4 = p4.messages.find(m => m.type === 'room:joined');
  assert(!!joined4, 'Player4 joined');
  drainMessages(p3);
  drainMessages(p4);

  // Player3 disconnects (not explicit leave)
  p3.ws.close();
  await sleep(500);

  // Room should still exist (Player4 is still there)
  checker.send('room:list');
  await sleep(500);
  const list5 = checker.messages.find(m => m.type === 'room:list');
  const roomAfterDisconnect = list5 && list5.data.rooms.some(r => r.code === code);
  assert(roomAfterDisconnect, 'Room survives with remaining player');

  checker.send('room:list');
  await sleep(500);
  const listAfterDisconnect = checker.messages.find(m => m.type === 'room:list');
  assert(
    listAfterDisconnect && listAfterDisconnect.data.rooms.some(r => r.code === code),
    'Room remains discoverable during Player3 reconnect grace period',
  );
  drainMessages(p4);
  drainMessages(checker);

  // Cleanup
  p4.send('room:leave');
  await sleep(200);
  p4.ws.close();
  p2.ws.close();

  console.log('\n7. Mechanical room style is shared by all clients...');
  checker.send('room:create', { tableStyle: 'mechanical' });
  const mechanical = (await waitForMessage(checker, 'room:created')).data;
  assert(mechanical.tableStyle === 'mechanical', 'Host receives the selected room style');
  checker.send('room:list');
  const mechanicalList = (await waitForMessage(checker, 'room:list')).data.rooms;
  assert(mechanicalList.some(r => r.code === mechanical.code && r.tableStyle === 'mechanical'), 'Lobby advertises the selected room style');

  const guest = await createClient('MechGuest');
  guest.send('room:join', { code: mechanical.code });
  const mechanicalJoin = await waitForMessage(guest, 'room:joined');
  assert(mechanicalJoin.data.tableStyle === 'mechanical' && mechanicalJoin.data.isSpectator, 'Mechanical entry starts in spectator mode');
  const waitingView = (await waitForMessage(guest, 'game:state')).data;
  assert(waitingView.phase === 'idle' && !waitingView.myChips, 'Spectator can view the idle cabinet without receiving chips');
  checker.send('room:list');
  const previewed = (await waitForMessage(checker, 'room:list')).data.rooms.find(r => r.code === mechanical.code);
  assert(previewed.playerCount === 1 && previewed.spectatorCount === 1, 'Spectating does not consume a seat');
  guest.send('room:interact', { targetId: checker.playerId, emotionId: 'laugh' });
  const blocked = await waitForMessage(guest, 'room:error');
  assert(blocked.data.message.includes('表情'), 'Server disables emotions in mechanical rooms');

  guest.send('room:sit');
  const seated = (await waitForMessage(guest, 'room:joined')).data;
  assert(!seated.isSpectator, 'Clicking an empty seat promotes the spectator to a player');
  const seatedView = (await waitForMessage(guest, 'game:state')).data;
  assert(seatedView.myChips?.length === 6, 'A seated player receives their private chip reserve');
  checker.send('room:start');
  const views = await Promise.all([waitForMessage(checker, 'game:state'), waitForMessage(guest, 'game:state')]);
  assert(views.every(view => view.data.tableStyle === 'mechanical'), 'Style survives into the live game snapshots');
  for (const [index, client] of [checker, guest].entries()) {
    const players = views[index].data.players;
    assert(players.find(p => p.id === client.playerId).hand.every(Boolean), 'Player receives their own cards');
    assert(players.find(p => p.id !== client.playerId).hand.every(card => card === null), 'Opponent cards stay private before showdown');
  }
  const lateGuest = await createClient('LateView');
  lateGuest.send('room:join', { code: mechanical.code });
  const liveView = (await waitForMessage(lateGuest, 'game:state')).data;
  assert(liveView.isSpectatorView && !liveView.myChips &&
    liveView.players.every(p => p.hand.length === 2 && p.hand.every(card => card === null)),
    'A spectator joining a live hand receives neither dealt faces nor private chip counts');
  const joinNotice = await waitForMessage(checker, 'room:spectatorJoined', 3000, d => d.playerId === lateGuest.playerId);
  assert(joinNotice.data.name && joinNotice.data.code === mechanical.code, 'Seated players receive the named spectator notice');

  const observer = await createClient('LateWatch');
  observer.send('room:join', { code: mechanical.code });
  await waitForMessage(observer, 'game:state');
  lateGuest.send('room:sit');
  await waitForMessage(lateGuest, 'room:joined');
  const lateSeatView = (await waitForMessage(lateGuest, 'game:state')).data;
  assert(lateSeatView.myChips?.length === 6 && !lateSeatView.players.some(p => p.id === lateGuest.playerId),
    'Seating mid-hand reserves a seat without changing the live hand');
  const seatNotice = await waitForMessage(checker, 'room:playerJoined', 3000, d => d.playerId === lateGuest.playerId);
  assert(seatNotice.data.name === joinNotice.data.name, 'Seated players receive the named seating notice');
  const waitingRoster = (await waitForMessage(checker, 'room:players', 3000,
    d => d.players.some(p => p.id === lateGuest.playerId))).data;
  assert(waitingRoster.players.find(p => p.id === lateGuest.playerId).joinsFromHand === liveView.handNum + 1 &&
    waitingRoster.spectators.some(p => p.id === observer.playerId), 'The shared roster distinguishes a reserved seat from a spectator');

  for (const client of [checker, guest]) client.send('game:cardsReady', { id: liveView.cardGate.id });
  const actor = [checker, guest].find(client => client.playerId === liveView.players[liveView.currentIdx].id);
  await waitForMessage(actor, 'game:yourTurn');
  actor.send('game:action', { action: 'fold' });
  const { receiptId } = (await waitForMessage(checker, 'game:handEnd')).data;
  checker.send('game:receiptReady', { receiptId });
  checker.send('game:nextHand', { receiptId });
  const nextSeatView = (await waitForMessage(lateGuest, 'game:state', 3000, d => d.handNum > liveView.handNum)).data;
  const nextObserverView = (await waitForMessage(observer, 'game:state', 3000, d => d.handNum > liveView.handNum)).data;
  assert(nextSeatView.players.find(p => p.id === lateGuest.playerId)?.hand.every(Boolean), 'The reserved player receives cards on the next hand');
  assert(nextObserverView.isSpectatorView && !nextObserverView.players.some(p => p.id === observer.playerId),
    'The spectator remains unseated after the next hand starts');
  observer.ws.close();
  lateGuest.ws.close();
  guest.ws.close();
  checker.ws.close();
  await sleep(500);

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(err => {
  console.error('Test error:', err.message);
  process.exit(1);
});
