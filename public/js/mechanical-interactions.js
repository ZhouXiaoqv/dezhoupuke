function createMechanicalInteractions({ table, stage, layer, arm, stageBox, point, ready, wake, showAction }) {
  const menu = $("mechanicalInteractionMenu");
  const guide = menu.querySelector(".mechanical-interaction-guide");
  const wing = guide.firstElementChild;
  const rails = menu.querySelector(".mechanical-interaction-rails");
  const rods = [...rails.querySelectorAll("g")];
  const title = $("mechanicalInteractionTarget");
  const balance = wing.querySelector(".mechanical-interaction-balance b");
  const options = menu.querySelector(".mechanical-interaction-options");
  const progress = menu.querySelector("progress");
  const status = progress.nextElementSibling;
  const archiveHandle = $("receiptVisitorHandle");
  const archiveDrawer = $("receiptVisitorPreview");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const { advance, jawReach } = MechanicalArmMotion;
  const icons = {
    avatar: '<rect x="4" y="3" width="16" height="13" rx="3"/><path d="M8 8h1m6 0h1m-7 4h6M8 20h8"/>',
    laser: '<path d="M3 12h16m-8-6 4 6-4 6m7-10 3-3m-3 15 3 3"/>',
    knock: '<path d="M3 16h18M7 4h10v5H7zM12 9v4M6 20h2m3 1h2m3-1h2"/>',
  };
  const actionMessages = {
    avatar: (sender, target) => `${sender} 丢飞了 ${target} 的头像`,
    laser: (sender, target) => `${sender} 对 ${target} 发射了激光`,
    knock: (sender, target) => `${sender} 敲桌催促 ${target}`,
    shakeCards: (sender, target) => `${sender} 抖了 ${target} 的手牌`,
    sprayWater: (sender, target) => `${sender} 向 ${target} 喷水`,
    sendGift: (sender, target) => `${sender} 给 ${target} 送了礼物`,
  };
  const cleanup = new Set();
  const railSpacing = 9;
  let interactionRoom, availableAt = 0, targetId, liftedId, timer, requestPending = false;
  let panelMotion, railMotion, placement, unlimited = false;

  function canInteract() {
    return !!interactionRoom && interactionRoom === roomCode && !isSpectator && !!userProfile;
  }

  function seatOf(id) {
    return table.querySelector(`[data-mechanical-slot][data-player-id="${CSS.escape(id)}"]`);
  }

  function closeMenu(instant = false, restoreFocus = false) {
    const anchor = targetId && seatOf(targetId)?.querySelector(".seat-info");
    if (targetId) ReceiptVisitor.resetPreview();
    targetId = null;
    clearTimeout(timer);
    anchor?.setAttribute("aria-expanded", "false");
    if (restoreFocus && anchor) anchor.focus();
    menu.inert = true;
    if (instant || reduced.matches || !placement) {
      panelMotion?.cancel();
      railMotion?.cancel();
      menu.hidden = true;
      placement = null;
    } else if (!menu.hidden && anchor) {
      moveMenu(false);
    }
  }

  const viewportBox = element => element.getBoundingClientRect();

  function locateWing(seat, anchor, { primary, useVacantSpace }) {
    const felt = viewportBox(table);
    const exit = viewportBox($("gameExitBtn"));
    const tools = viewportBox(document.querySelector("#tableConsole .table-tools"));
    const cruise = viewportBox($("autoCallControl"));
    const edge = 7, gap = 9;
    const screen = menuSafeArea();
    const seatInfo = seat.querySelector(".seat-info");
    const seats = useVacantSpace ? ".seat[data-player-id] .seat-info" : ".seat-info";
    const otherAreas = [...table.querySelectorAll(`${seats},.my-hand,.seat-cards`)].filter(node => node !== seatInfo);
    const blockers = [felt, exit, tools, cruise,
      ...[...stage.querySelectorAll("#mechanicalActionDesk,#mechanicalStrength,#mechanicalBase,.mechanical-notice-plate")]
        .map(viewportBox),
      ...otherAreas.map(viewportBox)]
      .filter(box => box.width > 0 && box.height > 0);
    const obstacles = [...blockers, viewportBox(seatInfo)];
    const railBlockers = [...blockers, viewportBox(seat.querySelector(".mechanical-seat-avatar"))];
    const middleX = (anchor.left + anchor.right) / 2;
    const middleY = (anchor.top + anchor.bottom) / 2;
    const lateral = middleX < (felt.left + felt.right) / 2 ? "left" : "right";
    const vertical = middleY < (felt.top + felt.bottom) / 2 ? "top" : "bottom";
    const original = seat.dataset.mechanicalEdge;
    const directions = primary ? [original] : new Set([lateral, vertical].filter(direction => direction !== original));
    const width = wing.offsetWidth, height = wing.offsetHeight;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    for (const direction of directions) {
      const horizontal = direction === "left" || direction === "right";
      const near = direction === "left" || direction === "top";
      const start = horizontal ? "left" : "top", end = horizontal ? "right" : "bottom";
      const crossStart = horizontal ? "top" : "left", crossEnd = horizontal ? "bottom" : "right";
      const length = horizontal ? width : height, across = horizontal ? height : width;
      const span = anchor[crossEnd] - anchor[crossStart];
      const trackInset = Math.min(8, span * .2);
      const spacing = Math.min(railSpacing, span * .38);
      const outer = near ? anchor[start] - gap - length : anchor[end] + gap;
      const strokes = [outer, ...obstacles.map(box => near ? box[start] - edge - length : box[end] + edge)]
        .filter(value => value >= screen[start] && value + length <= screen[end] &&
          (near ? outer - value : value - outer) >= 0 && Math.abs(value - outer) <= 192)
        .sort((a, b) => Math.abs(a - outer) - Math.abs(b - outer));
      const min = screen[crossStart], max = screen[crossEnd] - across;
      if (min > max) continue;
      const ideal = (horizontal ? middleY : middleX) - across / 2;
      const candidates = [ideal, min, max, ...obstacles.flatMap(box =>
        [box[crossStart] - edge - across, box[crossEnd] + edge])]
        .map(value => clamp(value, min, max))
        .sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal));
      for (const stroke of strokes) {
        const fixed = near ? Math.floor(stroke) : Math.ceil(stroke);
        const socket = near ? anchor[start] + 3 : anchor[end] - 3;
        const joint = near ? fixed + length - 1 : fixed + 1;
        const crossings = railBlockers.filter(box =>
          box[start] < Math.max(socket, joint) && box[end] > Math.min(socket, joint));
        for (const cross of candidates) {
          const left = horizontal ? fixed : Math.round(cross);
          const top = horizontal ? Math.round(cross) : fixed;
          if (obstacles.some(box => left < box.right + edge && left + width > box.left - edge &&
            top < box.bottom + edge && top + height > box.top - edge)) continue;
          const minTrack = Math.max(cross + 7, anchor[crossStart] + trackInset);
          const maxTrack = Math.min(cross + across - 7, anchor[crossEnd] - trackInset);
          if (maxTrack - minTrack < spacing) continue;
          const inset = horizontal ? .3 : .23;
          const preferred = [anchor[crossStart] + span * inset, anchor[crossEnd] - span * inset];
          const tracks = findRailTracks(minTrack, maxTrack, preferred,
            crossings.map(box => [box[crossStart] - 3, box[crossEnd] + 3]), spacing);
          if (tracks) return { left, top, width, height, direction, horizontal, near, tracks, socket, joint };
        }
      }
    }
    return null;
  }

  function findRailTracks(min, max, preferred, blocked, spacing) {
    const middle = (min + max) / 2;
    const candidates = [min, max, middle - spacing / 2, middle + spacing / 2, ...preferred, ...blocked.flat()]
      .map(value => Math.max(min, Math.min(max, value)))
      .filter(value => !blocked.some(([from, to]) => value > from && value < to));
    let pair, error = Infinity;
    for (const first of candidates) {
      for (const second of candidates) {
        if (second - first < spacing) continue;
        const score = (first - preferred[0]) ** 2 + (second - preferred[1]) ** 2;
        if (score >= error) continue;
        pair = [first, second];
        error = score;
      }
    }
    return pair;
  }

  function menuSafeArea() {
    const viewport = viewportBox(table.closest("#table-container"));
    const mobile = document.documentElement.classList.contains("mobile-table-active");
    const edge = 7;
    return {
      left: Math.ceil((mobile ? viewportBox($("gameExitBtn")).left : viewport.left) + edge),
      right: Math.floor((mobile ? viewportBox(document.querySelector("#tableConsole .table-tools")).right : viewport.right) - edge),
      top: Math.ceil((mobile ? viewportBox($("gameExitBtn")).top : viewport.top) + edge),
      bottom: Math.floor((mobile ? viewportBox($("autoCallControl")).bottom : viewport.bottom) - edge),
    };
  }

  function placeArchive(wingBox) {
    if (archiveDrawer.inert) return;
    const screen = menuSafeArea();
    if (document.documentElement.classList.contains("mobile-table-active")) {
      screen.right = Math.floor(viewportBox(document.querySelector("#tableConsole .table-tools")).left) - 7;
    }
    const wingRight = wingBox.left + wingBox.width;
    const wingBottom = wingBox.top + wingBox.height;
    const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));
    const candidates = [2, 4].map(columns => {
      ReceiptVisitor.setShelfColumns(columns);
      const width = archiveDrawer.offsetWidth, height = archiveDrawer.offsetHeight;
      const left = clamp(wingBox.left + (wingBox.width - width) / 2, screen.left, screen.right - width);
      return { columns, width, height, left };
    }).filter(({ width, height }) => width <= screen.right - screen.left && height <= screen.bottom - screen.top);
    const below = wingBottom - 1;
    const above = wingBox.top + 1;
    const down = candidates.find(({ height }) => below + height <= screen.bottom);
    const up = candidates.find(({ height }) => above - height >= screen.top);
    const side = candidates.find(({ width }) => wingBox.left - 4 - width >= screen.left || wingRight + 4 + width <= screen.right);
    // The viewport can be shorter than the wing and rack stacked together.
    // Keep the entire rack visible beside the wing, or as close to it as the safe area allows.
    const selected = down ?? up ?? side ?? candidates.at(-1) ?? {
      columns: 4, width: archiveDrawer.offsetWidth, height: archiveDrawer.offsetHeight, left: screen.left,
    };
    let left = selected.left;
    let top = below;
    if (!down && up) top = above - selected.height;
    else if (!down) {
      if (side) left = wingBox.left - 4 - selected.width >= screen.left ? wingBox.left - 4 - selected.width : wingRight + 4;
      else left = wingBox.left + wingBox.width / 2 > (screen.right + screen.left) / 2 ? screen.left : screen.right - selected.width;
      left = clamp(left, screen.left, screen.right - selected.width);
      top = clamp(below, screen.top, screen.bottom - selected.height);
    }
    ReceiptVisitor.setShelfColumns(selected.columns);
    archiveDrawer.toggleAttribute("data-rise", !down && !!up);
    archiveDrawer.style.setProperty("--visitor-left", `${left}px`);
    archiveDrawer.style.setProperty("--visitor-top", `${top}px`);
  }

  function placeMenu() {
    if (!targetId) return false;
    const seat = seatOf(targetId);
    if (!seat || seat.classList.contains("disconnected")) {
      closeMenu(true);
      return false;
    }
    const plate = viewportBox(seat.querySelector(".mechanical-seat-plate"));
    let current;
    for (const primary of [true, false]) {
      for (const compact of [false, true]) {
        menu.toggleAttribute("data-compact", compact);
        current = locateWing(seat, plate, { primary, useVacantSpace: false });
        if (current) break;
      }
      if (current) break;
    }
    if (!current && document.documentElement.classList.contains("mobile-table-active")) {
      menu.setAttribute("data-compact", "");
      current = locateWing(seat, plate, { primary: true, useVacantSpace: true }) ??
        locateWing(seat, plate, { primary: false, useVacantSpace: true });
      if (!current) {
        const screen = menuSafeArea();
        const width = wing.offsetWidth, height = wing.offsetHeight;
        const near = plate.left < (screen.left + screen.right) / 2;
        const left = near ? screen.left : Math.floor(viewportBox(document.querySelector("#tableConsole .table-tools")).left) - width - 7;
        const top = Math.max(screen.top, Math.min(screen.bottom - height, Math.round(plate.top)));
        current = { left, top, width, height, direction: near ? "left" : "right", horizontal: true, near };
      }
    }
    if (!current) {
      closeMenu(true);
      return false;
    }
    placement = current;
    menu.dataset.direction = current.direction;
    guide.style.left = current.left + "px";
    guide.style.top = current.top + "px";
    placeArchive(current);
    rails.toggleAttribute("data-unanchored", !current.tracks);
    if (!current.tracks) return true;
    for (const [index, rod] of rods.entries()) {
      const axis = current.horizontal ? "x" : "y", cross = current.horizontal ? "y" : "x";
      for (const line of rod.querySelectorAll("line")) {
        line.setAttribute(axis + "1", current.socket);
        line.setAttribute(cross + "1", current.tracks[index]);
        line.setAttribute(axis + "2", current.joint);
        line.setAttribute(cross + "2", current.tracks[index]);
      }
      const socket = rod.lastElementChild;
      socket.setAttribute("c" + axis, current.socket);
      socket.setAttribute("c" + cross, current.tracks[index]);
    }
    return true;
  }

  function moveMenu(opening) {
    const { horizontal, near, width, height } = placement;
    const axis = horizontal ? "X" : "Y";
    const inside = (near ? 1 : -1) * ((horizontal ? width : height) + 10);
    const hidden = `translate${axis}(${inside}px)`;
    const from = opening ? hidden : getComputedStyle(wing).transform;
    const railFrom = opening ? "1" : getComputedStyle(rails).strokeDashoffset;
    panelMotion?.cancel();
    railMotion?.cancel();
    const frames = opening ? [
      { transform: hidden },
      { transform: `translate${axis}(${near ? -2 : 2}px)`, offset: .78 },
      { transform: "none" },
    ] : [{ transform: from }, { transform: hidden }];
    const timing = { duration: opening ? 180 : 150, easing: opening ? "cubic-bezier(.16,1,.3,1)" : "cubic-bezier(.4,0,.2,1)" };
    panelMotion = wing.animate(frames, timing);
    railMotion = rails.animate([{ strokeDashoffset: railFrom }, { strokeDashoffset: opening ? 0 : 1 }], timing);
    panelMotion.onfinish = () => {
      panelMotion?.cancel();
      panelMotion = undefined;
      if (!opening) {
        menu.hidden = true;
        placement = null;
      }
    };
    railMotion.onfinish = () => {
      railMotion?.cancel();
      railMotion = undefined;
    };
  }

  function updateControls() {
    clearTimeout(timer);
    if (!targetId || !canInteract()) return;
    const coins = userProfile.coins ?? 0;
    const remaining = Math.max(0, availableAt - performance.now());
    const seconds = Math.ceil(remaining / 1000);
    const cooldown = seconds ? `互动冷却 ${seconds}s` : "";
    balance.textContent = unlimited ? "∞" : coins.toLocaleString("zh-CN");
    menu.toggleAttribute("data-cooling", !!seconds);
    progress.value = remaining;
    if (status.textContent !== (seconds ? seconds + "s" : "")) status.textContent = seconds ? seconds + "s" : "";
    for (const button of options.children) {
      const count = userProfile.mechanicalInteractionInventory?.[button.dataset.interaction] ?? 0;
      const cost = Number(button.dataset.cost);
      const poor = !unlimited && count === 0 && coins < cost;
      const badge = button.querySelector("b");
      const amount = unlimited ? "试验" : count > 0 ? `${count} 个` : `${cost} 币`;
      if (badge.textContent !== amount) badge.textContent = amount;
      button.disabled = (!unlimited && !Net.connected) || requestPending || !!seconds || poor;
      button.title = poor ? "账号金币不足" : cooldown;
      button.toggleAttribute("data-insufficient", poor);
    }
    if (remaining) timer = setTimeout(updateControls, Math.min(100, remaining));
  }

  function syncSeats() {
    const enabled = canInteract();
    for (const seat of table.querySelectorAll("[data-mechanical-slot]")) {
      const info = seat.querySelector(".seat-info");
      const id = seat.dataset.playerId;
      const interactive = enabled && id && id !== Net.playerId &&
        !seat.classList.contains("disconnected");
      if (interactive) {
        info.tabIndex = 0;
        info.setAttribute("role", "button");
        info.setAttribute("aria-label", `与${info.querySelector(".seat-player-name").textContent}互动`);
        info.setAttribute("aria-controls", menu.id);
        info.setAttribute("aria-expanded", String(id === targetId));
      } else {
        info.removeAttribute("tabindex");
        info.removeAttribute("role");
        info.removeAttribute("aria-label");
        info.removeAttribute("aria-controls");
        info.removeAttribute("aria-expanded");
      }
      seat.toggleAttribute("data-avatar-lifted", !!id && id === liftedId);
    }
    placeMenu();
  }

  function openMenu(info, keyboard = false) {
    if (!info?.hasAttribute("tabindex")) return;
    const id = info.closest(".seat").dataset.playerId;
    if (targetId === id) { closeMenu(); return; }
    closeMenu(true);
    targetId = id;
    title.textContent = info.querySelector(".seat-player-name").textContent;
    menu.hidden = false;
    menu.inert = false;
    updateControls();
    if (!placeMenu()) return;
    ReceiptVisitor.select(id, title.textContent, placeMenu);
    info.setAttribute("aria-expanded", "true");
    if (!reduced.matches) moveMenu(true);
    if (keyboard) options.querySelector("button:enabled")?.focus();
    SFX.ratchet();
  }

  table.addEventListener("click", event => openMenu(event.target.closest('.seat-info[role="button"]')));
  table.addEventListener("keydown", event => {
    if (!["Enter", " "].includes(event.key) || !event.target.matches('.seat-info[role="button"]')) return;
    event.preventDefault();
    openMenu(event.target, true);
  });
  document.addEventListener("pointerdown", event => {
    if (!event.target.closest('.seat-info[role="button"]') && !menu.contains(event.target)) closeMenu();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && targetId && !$("receiptVisitorDialog").open && !ReceiptArchive.visitorCabinetOpen()) {
      event.preventDefault();
      closeMenu(false, true);
    }
  });
  Net.on("room:mechanicalInteractionState", data => {
    if (data.code !== roomCode) return;
    interactionRoom = data.code;
    unlimited = data.unlimited === true && !!window.MechanicalLab?.active;
    progress.max = data.cooldownMs || 1;
    availableAt = performance.now() + data.remainingMs;
    requestPending = false;
    options.replaceChildren(...data.actions.map(({ id, name, cost }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.cost = cost;
      button.dataset.interaction = id;
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[id] || ""}</svg><span></span><b></b>`;
      button.querySelector("span").textContent = name;
      button.addEventListener("click", () => {
        if (!targetId || requestPending || button.disabled) return;
        requestPending = true;
        Net.send("room:mechanicalInteract", { targetId, actionId: id });
        closeMenu();
      });
      return button;
    }));
    updateControls();
    syncSeats();
    if (data.message) toast(data.message, "warning");
  });
  Net.on("user:profileUpdated", () => queueMicrotask(updateControls));
  Net.on("disconnect", () => { requestPending = false; closeMenu(true); });

  function place(node, { x, y }) {
    node.style.left = x + "px";
    node.style.top = y + "px";
  }

  function effectAt(kind, at) {
    const node = document.createElement("span");
    node.className = "mechanical-interaction-effect " + kind;
    place(node, at);
    layer.append(node);
    return node;
  }

  function animate(node, frames, duration, end = () => node.remove()) {
    const motion = node.animate(frames, { duration, fill: "forwards" });
    const dispose = () => { cleanup.delete(dispose); motion.cancel(); end(); };
    cleanup.add(dispose);
    motion.onfinish = dispose;
    return dispose;
  }

  function avatarScale(height) {
    return 1 + Math.min(.12, height * .0045);
  }

  function railCollision(pose, velocity, rail) {
    const { left, right, top, bottom, radius } = rail;
    const x = Math.max(left + radius, Math.min(right - radius, pose.x));
    const y = Math.max(top + radius, Math.min(bottom - radius, pose.y));
    const dx = pose.x - x, dy = pose.y - y;
    const distance = Math.hypot(dx, dy);
    if (distance <= radius) return;
    const nx = dx / distance, ny = dy / distance;
    pose.x = x + nx * radius;
    pose.y = y + ny * radius;
    const normalSpeed = velocity.x * nx + velocity.y * ny;
    if (normalSpeed <= 0) return;
    // Reflect only the component normal to the rail, including on its rounded corners.
    velocity.x -= 1.68 * normalSpeed * nx;
    velocity.y -= 1.68 * normalSpeed * ny;
  }

  function avatarFlight(start, releaseVelocity, duration, size) {
    const gravity = .0034;
    const margin = size * Math.SQRT1_2 + 6;
    const rail = {
      left: margin, right: layer.clientWidth - margin,
      top: margin, bottom: layer.clientHeight - margin,
      radius: Math.max(1, parseFloat(getComputedStyle(table).borderTopLeftRadius) - margin - 10),
    };
    // The rig reports the visible center. Add its height to recover the projected point on the felt.
    const floor = { x: start.x, y: start.y + start.lift };
    const velocity = { ...releaseVelocity, y: releaseVelocity.y + releaseVelocity.lift };
    let height = start.lift, angle = start.angle, contacts = 0, impactAt = -Infinity;
    const frames = [], shadows = [], impacts = [];
    const step = 5;
    for (let elapsed = 0; elapsed <= duration; elapsed += step) {
      if (elapsed) {
        floor.x += velocity.x * step;
        floor.y += velocity.y * step;
        angle += velocity.angle * step;
        railCollision(floor, velocity, rail);
        if (contacts < 4) {
          height += velocity.lift * step - gravity * step ** 2 / 2;
          velocity.lift -= gravity * step;
          if (height <= 0) {
            height = 0;
            impactAt = elapsed;
            contacts++;
            impacts.push({ ...floor, elapsed });
            // Retaining 55% of vertical energy reduces the next hop's height by 45%.
            velocity.lift *= -Math.sqrt(.55);
            velocity.x *= .83;
            velocity.y *= .83;
            velocity.angle *= .72;
          }
        }
        const drag = Math.exp(-(contacts === 4 ? .022 : .0019) * step);
        velocity.x *= drag;
        velocity.y *= drag;
        velocity.angle *= Math.exp(-(contacts === 4 ? .025 : .0056) * step);
      }
      const since = elapsed - impactAt;
      const squash = since < 50 ? .12 * Math.exp(-since / 14) * Math.cos(since * .13) : 0;
      const scale = avatarScale(height);
      frames.push({ offset: elapsed / duration, left: floor.x + "px", top: floor.y - height + "px",
        rotate: angle + "deg", scale: `${scale * (1 + squash)} ${scale * (1 - squash)}` });
      shadows.push({ offset: elapsed / duration, left: floor.x + height * .27 + "px",
        top: floor.y + 10 + height * .1 + "px", scale: String(.83 + height * .013),
        opacity: Math.max(.26, .92 - height * .016), filter: `blur(${height * .07}px)` });
    }
    return { frames, shadows, impacts, landing: { ...floor, angle } };
  }

  function avatarTask(seat, id, common) {
    const avatar = () => common.seat().querySelector(".mechanical-seat-avatar");
    const edge = seat.dataset.mechanicalEdge;
    const dockAngle = { top: -90, right: 0, bottom: 90, left: 180 }[edge];
    const size = avatar().offsetWidth;
    const offset = size / 2 + jawReach - 3;
    const dock = () => point(stageBox(avatar()));
    const contact = (at, angle, lift) => ({ ...advance(at, angle, -offset), angle, lift });
    const throwsRight = dock().x < layer.clientWidth / 2;
    let landing, retrieveAfter, block, dizzy;
    const flightEffects = new Set();

    function shakeSeat(depth, duration) {
      common.seat().querySelector(".mechanical-seat-body").animate([
        { translate: "0 0" }, { translate: `0 ${depth}px`, offset: .28 },
        { translate: "0 -.5px", offset: .58 }, { translate: "0 0" },
      ], { duration, easing: "ease-out" });
    }

    function restore() {
      block?.remove();
      for (const stop of flightEffects) stop();
      if (liftedId === id) {
        liftedId = null;
        syncSeats();
      }
    }

    function timeEffect(node, frames, duration, elapsed, done) {
      const motion = node.animate(frames, { duration, fill: "both" });
      const stop = () => {
        flightEffects.delete(stop);
        motion.cancel();
        done();
      };
      flightEffects.add(stop);
      motion.onfinish = stop;
      motion.currentTime = elapsed;
    }

    function land(element) {
      place(element, landing);
      element.style.rotate = landing.angle + "deg";
      element.style.scale = "1";
      delete element.dataset.avatarFlight;
      dizzy = document.createElement("span");
      dizzy.className = "mechanical-avatar-dizzy";
      dizzy.setAttribute("aria-label", "晕眩");
      dizzy.innerHTML = "<i>✦</i><i>✧</i><i>✦</i>";
      element.append(dizzy);
    }

    return {
      ...common,
      source: () => contact(dock(), dockAngle, 0),
      target: () => ({ ...dock(), wristAngle: dockAngle }),
      windupJoints: { shoulder: throwsRight ? 161 : 49, elbow: -134,
        wrist: throwsRight ? -18 : 115, upper: MechanicalArmMotion.tubes[0], extension: 0, lift: 20 },
      throwJoints: { shoulder: throwsRight ? 55 : 135, elbow: -59,
        wrist: throwsRight ? 67 : 151, upper: 187, lift: 29 },
      retrieveAt: () => contact(landing, dockAngle + landing.angle, 0),
      retrieveAfter: () => retrieveAfter,
      payloadOffset: { x: offset, y: 0 }, payloadAngle: -dockAngle,
      payload() {
        if (block) return block;
        block = avatar().cloneNode(true);
        for (const effect of block.querySelectorAll(".mechanical-seat-clock,.mechanical-laser-scorch")) effect.remove();
        block.classList.add("mechanical-avatar-payload");
        return block;
      },
      onGrab() {
        dizzy?.remove();
        liftedId = id;
        syncSeats();
      },
      onCarry({ element, pose }) {
        element.style.scale = String(avatarScale(pose.lift));
      },
      onUndock() {
        shakeSeat(-1.1, 125);
        SFX.ratchet();
      },
      onThrow({ element, pose, velocity, time }, duration) {
        delete element.dataset.armMount;
        element.dataset.avatarFlight = "";
        const flight = avatarFlight(pose, velocity, duration, size);
        ({ landing } = flight);
        retrieveAfter = time + duration + 150;
        const elapsed = Math.max(0, performance.now() - time);
        const shadow = effectAt("mechanical-avatar-bounce-shadow", pose);
        element.parentElement.prepend(shadow);
        for (const at of flight.impacts) {
          const ripple = effectAt("mechanical-avatar-impact", at);
          timeEffect(ripple, [
            { opacity: 0, scale: ".5" },
            { opacity: 0, scale: ".5", offset: Math.max(0, (at.elapsed - 3) / duration) },
            { opacity: .64, scale: ".63", offset: at.elapsed / duration },
            { opacity: 0, scale: "2", offset: Math.min(1, (at.elapsed + 150) / duration) },
          ], duration, elapsed, () => ripple.remove());
        }
        timeEffect(shadow, flight.shadows, duration, elapsed, () => shadow.remove());
        timeEffect(element, flight.frames, duration, elapsed, () => { if (element.isConnected) land(element); });
        return true;
      },
      onRelease() {
        restore();
        shakeSeat(2, 140);
        SFX.ratchet();
        return true;
      },
      onCancel: restore,
    };
  }

  function laserTask(common) {
    const avatar = () => common.seat().querySelector(".mechanical-seat-avatar");
    const medallion = () => avatar().querySelector(".seat-medallion");
    const center = () => point(stageBox(medallion()));
    function standoff() {
      const at = center();
      const dx = at.x - layer.clientWidth / 2, dy = at.y - layer.clientHeight / 2;
      const angle = Math.atan2(dy, dx) * 180 / Math.PI;
      return { ...advance(at, angle, -Math.min(194, Math.hypot(dx, dy) * .83)), angle };
    }
    let stopCharge;
    return {
      ...common,
      target: standoff,
      onCharge({ socket }, duration) {
        const at = advance(socket, socket.angle, 11);
        const charge = effectAt("mechanical-laser-charge", at);
        stopCharge = animate(charge, [{ transform: "scale(.2)", opacity: .3 },
          { transform: "scale(.73)", opacity: .75, offset: .54 },
          { transform: "scale(1.12)", opacity: .9, offset: .84 },
          { transform: "scale(1.45)", opacity: 1 }], duration);
      },
      onFire({ socket }, duration) {
        stopCharge?.();
        stopCharge = null;
        const from = advance(socket, socket.angle, 11);
        const at = center();
        const dx = at.x - from.x, dy = at.y - from.y;
        const beam = effectAt("mechanical-laser-beam", from);
        beam.style.width = Math.hypot(dx, dy) + "px";
        beam.style.rotate = Math.atan2(dy, dx) + "rad";
        animate(beam, [{ opacity: 1, scale: "1 1.3" },
          { opacity: .88, scale: "1 .85", offset: .28 },
          { opacity: 1, scale: "1 1.08", offset: .7 },
          { opacity: 0, scale: "1 .06" }], duration);
        const stain = document.createElement("span");
        stain.className = "mechanical-laser-scorch";
        stain.dataset.playerId = common.seat().dataset.playerId;
        avatar().append(stain);
        animate(stain, [{ opacity: .24 }, { opacity: .84, offset: .12 },
          { opacity: .82, offset: .7 }, { opacity: 0 }], 4000);
        avatar().animate([0, 3, -3, 2, -1, 0].map(dx => ({ translate: dx + "px 0px" })), 185);
        for (let i = 0; i < 9; i++) {
          const spark = effectAt("mechanical-laser-spark", at);
          animate(spark, [{ opacity: 1 }, { transform: `translate(${Math.cos(i * 2.4) * 39}px,${Math.sin(i * 2.4) * 29}px)`, opacity: 0 }], 240 + i * 15);
        }
        for (let i = 0; i < 5; i++) {
          const smoke = effectAt("mechanical-laser-smoke", { x: at.x - 12 + i * 6, y: at.y + 2 });
          animate(smoke, [{ opacity: 0, transform: "scale(.45)" }, { opacity: .55, offset: .22 },
            { opacity: 0, transform: `translate(${i % 2 ? 12 : -8}px,-39px) scale(1.7)` }], 2150 + i * 390);
        }
        SFX.chip();
      },
      onCancel() { stopCharge?.(); },
    };
  }

  function knockTask(common) {
    const contact = () => {
      const seat = common.seat();
      const hand = seat.querySelector(".seat-cards .card,.my-hand .card");
      const tongue = seat.querySelector(".mechanical-seat-tongue");
      const at = point(stageBox(hand || tongue));
      const side = at.x < layer.clientWidth / 2 ? 1 : -1;
      return { x: Math.max(34, Math.min(layer.clientWidth - 34, at.x + side * 28)),
        y: Math.min(layer.clientHeight - 38, at.y + 10), angle: 90 };
    };
    return {
      ...common, target: contact,
      raisedAt() { const at = contact(); return { ...at, y: at.y - 18 }; },
      onStrike({ socket }) {
        const at = advance(socket, socket.angle, jawReach);
        const ripple = effectAt("mechanical-knock-ripple", at);
        animate(ripple, [{ transform: "scale(.35)", opacity: .9 }, { transform: "scale(2.4)", opacity: 0 }], 360);
        const seat = common.seat();
        seat.querySelector(".mechanical-seat-body").animate([{ translate: "0 0" },
          { translate: "1px 2px", offset: .23 }, { translate: "-1px -1px", offset: .53 }, { translate: "0 0" }], 190);
        for (const card of seat.querySelectorAll(".seat-cards .card,.my-hand .card")) {
          card.animate([{ translate: "0 0" }, { translate: "0 -5px", rotate: "2deg", offset: .41 },
            { translate: "0 0", rotate: "0deg" }], 240);
        }
        SFX.chip();
      },
    };
  }

  function labTask(actionId, common) {
    const cards = () => [...common.seat().querySelectorAll(".seat-cards .card")];
    const contact = () => {
      const anchor = cards()[0] ?? common.seat().querySelector(".mechanical-seat-tongue");
      return point(stageBox(anchor));
    };
    const front = clearance => {
      const at = contact();
      const dx = at.x - layer.clientWidth / 2, dy = at.y - layer.clientHeight / 2;
      const angle = Math.atan2(dy, dx) * 180 / Math.PI;
      return { ...advance(at, angle, -Math.min(clearance, Math.hypot(dx, dy) * .8)), angle };
    };
    if (actionId === "shakeCards") return {
      ...common, target: () => front(jawReach + 14),
      onShake(_, duration) {
        for (const card of cards()) {
          const frames = [0, -4, 5, -4, 3, 0].map((x, i) => ({
            translate: `${x}px ${i && x ? -3 : 0}px`, rotate: `${x / 2}deg`,
          }));
          animate(card, frames, duration, () => {});
        }
        SFX.ratchet();
      },
    };
    if (actionId === "sprayWater") return {
      ...common, target: () => front(128),
      onSpray({ socket }, duration) {
        const from = advance(socket, socket.angle, jawReach);
        const to = contact();
        const dx = to.x - from.x, dy = to.y - from.y;
        for (let i = 0; i < 14; i++) {
          const spread = (i % 5 - 2) * 6;
          const drop = effectAt("mechanical-lab-water", from);
          const start = (i + 1) / 35;
          const end = start + .52;
          animate(drop, [
            { opacity: 0 }, { opacity: 0, offset: start },
            { opacity: 1, translate: `${dx * .54 - spread}px ${dy * .54 - 13}px`, offset: start + .24 },
            { opacity: .72, translate: `${dx + spread}px ${dy - spread}px`, offset: end },
            { opacity: 0, translate: `${dx + spread * 1.3}px ${dy - spread + 12}px` },
          ], duration + 145);
        }
        SFX.ratchet();
      },
    };
    if (actionId === "sendGift") return {
      ...common, target() { return { ...front(55), angle: 0 }; },
      payload() {
        const parcel = document.createElement("div");
        parcel.className = "mechanical-lab-gift";
        parcel.setAttribute("aria-hidden", "true");
        return parcel;
      },
      onLand() {
        const { x, y } = front(55);
        const glow = effectAt("mechanical-knock-ripple", { x, y });
        animate(glow, [{ scale: ".3", opacity: .9 }, { scale: "1.75", opacity: 0 }], 390);
        SFX.chip();
      },
    };
  }

  Net.on("room:mechanicalInteract", ({ code, actionId, senderName, targetId: id, targetName, trial }) => {
    if (code !== roomCode || document.hidden || !$("table-container").matches(".active.mechanical-table")) return;
    const seat = seatOf(id);
    if (!seat) return;
    const isTrial = trial && window.MechanicalLab?.active;
    if (!Object.hasOwn(isTrial ? actionMessages : icons, actionId)) return;
    const announce = () => {
      if (senderName && targetName) showAction(actionMessages[actionId](senderName, targetName));
    };
    if (reduced.matches) {
      announce();
      seat.querySelector(".mechanical-seat-plate").animate(
        [{ filter: "brightness(1)" }, { filter: "brightness(1.22)" }, { filter: "brightness(1)" }], 250);
      return;
    }
    const common = { valid: () => !!seatOf(id), seat: () => seatOf(id), ready, onStart: announce };
    let task;
    if (actionId === "avatar") task = avatarTask(seat, id, common);
    else if (actionId === "laser") task = laserTask(common);
    else if (actionId === "knock") task = knockTask(common);
    else if (isTrial) task = labTask(actionId, common);
    if (!task) return;
    arm.enqueue(actionId, task);
    wake();
  });

  function reset() {
    closeMenu(true);
    if (interactionRoom !== roomCode) {
      interactionRoom = undefined;
      unlimited = false;
    }
    liftedId = null;
    requestPending = false;
    for (const dispose of cleanup) dispose();
    layer.replaceChildren();
  }

  function refresh() {
    for (const stain of table.querySelectorAll(".mechanical-laser-scorch")) {
      if (stain.closest(".seat").dataset.playerId !== stain.dataset.playerId) stain.remove();
    }
    updateControls();
    syncSeats();
  }

  return { reset, refresh, placeMenu };
}
