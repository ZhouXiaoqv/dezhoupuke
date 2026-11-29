function createMechanicalHoleShows({ table, arm, geometry, wristAngle, makeTurnableCard, ready, canAnimate }) {
  const { advance, jawReach } = MechanicalArmMotion;
  const phases = new Set(["preflop", "flop", "turn", "river"]);
  const jobs = new Map();
  let snapshot, pendingHand, selected, touchCard;

  function cleanCard(card) {
    card.querySelectorAll(".mechanical-hole-confirm,.mechanical-hole-cover,.mechanical-hole-indicator").forEach(node => node.remove());
    for (const attr of ["data-hole-selected", "data-hole-pending", "data-hole-lifted", "data-hole-public"]) card.removeAttribute(attr);
  }

  function markPublic(card, visible) {
    card.toggleAttribute("data-hole-public", visible);
    const indicator = card.querySelector(".mechanical-hole-indicator");
    if (visible) card.classList.remove("card-flip-in");
    if (!visible || !card.parentElement?.classList.contains("my-hand")) indicator?.remove();
    else if (!indicator) {
      const label = document.createElement("span");
      label.className = "mechanical-hole-indicator";
      label.textContent = "已亮";
      card.append(label);
    }
  }

  function select(card) {
    selected?.removeAttribute("data-hole-selected");
    selected = card;
    selected?.setAttribute("data-hole-selected", "");
  }

  function ownCard(target) {
    const card = target.closest(".my-hand > .card");
    return card?.querySelector(".mechanical-hole-confirm") ? card : null;
  }

  function syncControls() {
    const me = snapshot?.players.find(player => player.id === Net.playerId);
    const allowed = !isSpectator && Net.connected && me?.connected && !me.folded && me.hand.length === 2 &&
      phases.has(snapshot.phase) && me.shownHoleIndex == null && pendingHand !== snapshot.handNum;
    for (const [slot, card] of [...table.querySelectorAll(".my-hand > .card")].entries()) {
      const button = card.querySelector(".mechanical-hole-confirm");
      if (!allowed || card.classList.contains("mechanical-pending")) {
        button?.remove();
        if (selected === card) select(null);
      } else if (!button) {
        const confirm = document.createElement("button");
        confirm.type = "button";
        confirm.className = "mechanical-hole-confirm";
        confirm.dataset.slot = slot;
        confirm.title = "亮出此牌";
        confirm.setAttribute("aria-label", `亮出第 ${slot + 1} 张底牌`);
        confirm.innerHTML = '<svg viewBox="0 0 20 14" aria-hidden="true"><path d="m1.5 7 3.1-3.2 3.1-1.4h4.6l3.1 1.4L18.5 7l-3.1 3.2-3.1 1.4H7.7l-3.1-1.4z"/><circle cx="10" cy="7" r="2.35"/></svg>';
        card.append(confirm);
      }
    }
    if (selected && !selected.isConnected) select(null);
  }

  table.addEventListener("pointermove", event => {
    if (event.pointerType === "mouse") table.removeAttribute("data-hole-touch");
  });
  document.addEventListener("pointerdown", event => {
    const card = ownCard(event.target);
    if (!card) select(null);
    const touch = event.pointerType === "touch" || event.pointerType === "pen";
    touchCard = touch ? card : null;
    if (card) table.toggleAttribute("data-hole-touch", touch);
  });
  table.addEventListener("click", event => {
    const card = ownCard(event.target);
    if (!card) return;
    const button = event.target.closest(".mechanical-hole-confirm");
    if (button) {
      if (event.detail > 0 && (touchCard || table.hasAttribute("data-hole-touch")) && selected !== card) return;
      pendingHand = snapshot.handNum;
      Net.send("game:revealHole", { handNum: pendingHand, slot: Number(button.dataset.slot) });
      select(null);
      syncControls();
    } else if (touchCard === card) {
      select(selected === card ? null : card);
    }
  });
  document.addEventListener("keydown", event => { if (event.key === "Escape") select(null); });
  Net.on("game:holeRevealDenied", ({ handNum, message }) => {
    if (handNum !== pendingHand) return;
    pendingHand = undefined;
    syncControls();
    toast(message, "warning");
  });
  Net.on("disconnect", () => {
    pendingHand = undefined;
    select(null);
    syncControls();
  });

  function prepareCard(entry, card) {
    entry.card = card;
    card.classList.remove("card-flip-in");
    card.setAttribute("data-hole-pending", "");
    card.toggleAttribute("data-hole-lifted", entry.lifted);
    markPublic(card, false);
    if (!entry.own && !entry.lifted && !card.querySelector(".mechanical-hole-cover")) {
      const cover = createCardBackEl(entry.backId);
      cover.classList.replace("card", "mechanical-hole-cover");
      cover.setAttribute("aria-hidden", "true");
      card.append(cover);
    }
  }

  function queue(player, ref, deliveries) {
    const entry = { ...ref, own: player.id === Net.playerId, lifted: false, started: false };
    const shown = player.hand[player.shownHoleIndex];
    const angle = wristAngle(geometry(ref.card));
    const reverse = angle > 0;
    const forward = entry.own ? parseFloat(getComputedStyle(table).getPropertyValue("--hole-reveal-advance")) : 0;
    let shadow;
    jobs.set(entry.key, entry);
    prepareCard(entry, ref.card);
    function source() {
      const at = geometry(entry.card);
      return { ...advance(at, angle, -at.height / 2 - jawReach), angle, lift: 2 };
    }
    function finish() {
      if (jobs.get(entry.key) !== entry) return;
      jobs.delete(entry.key);
      shadow?.remove();
      entry.card.removeAttribute("data-hole-pending");
      entry.card.removeAttribute("data-hole-lifted");
      entry.card.querySelector(".mechanical-hole-cover")?.remove();
      markPublic(entry.card, true);
    }
    entry.finish = finish;
    arm.enqueue("showHole", {
      valid: () => jobs.get(entry.key) === entry && entry.card.isConnected && (!entry.started || !snapshot?.cardGate),
      ready() {
        if (!ready() || deliveries.has(entry.key)) return false;
        entry.started = true;
        return true;
      },
      source,
      liftAt() { const at = source(); return { ...at, y: at.y - 10 }; },
      target() {
        const at = geometry(entry.card);
        return { ...at, y: at.y - forward, angle: angle + 90 };
      },
      payloadOffset: () => ({ x: geometry(entry.card).height / 2 + jawReach, y: 0 }),
      payloadAngle: 90,
      payloadRoll: 180,
      payload() {
        const front = createCardEl(shown);
        const back = entry.own ? createCardEl(shown) : createCardBackEl(entry.backId);
        back.classList.add("mechanical-hole-initial-face");
        const card = makeTurnableCard(front, back);
        const { width, height } = geometry(entry.card);
        card.classList.add("mechanical-hole-carrier");
        card.toggleAttribute("data-reverse-art", reverse);
        card.style.width = width + "px";
        card.style.height = height + "px";
        return card;
      },
      onGrab(element) {
        entry.lifted = true;
        entry.card.setAttribute("data-hole-lifted", "");
        entry.card.querySelector(".mechanical-hole-cover")?.remove();
        shadow = document.createElement("span");
        shadow.className = "mechanical-hole-shadow";
        shadow.style.width = geometry(entry.card).width + "px";
        element.before(shadow);
      },
      onCarry({ pose }) {
        if (!shadow) return;
        shadow.style.left = pose.x + pose.lift * .32 + "px";
        shadow.style.top = pose.y + pose.lift * 1.05 + "px";
        shadow.style.opacity = String(Math.max(.24, .72 - pose.lift * .035));
        shadow.style.scale = String(1 + pose.lift * .015);
      },
      onTurnover: SFX.flip,
      onLand: finish,
      onCancel: finish,
    });
  }

  function render(next, previous, hands, deliveries) {
    snapshot = next;
    if (pendingHand !== next.handNum || next.players.find(player => player.id === Net.playerId)?.shownHoleIndex != null) {
      pendingHand = undefined;
    }
    const live = phases.has(next.phase);
    const keep = new Set();
    for (const [index, player] of next.players.entries()) {
      const slot = player.shownHoleIndex;
      const ref = hands[index][slot];
      if (!ref || !player.hand[slot]) continue;
      keep.add(ref.key);
      const entry = jobs.get(ref.key);
      if (entry && live) {
        if (entry.card !== ref.card) prepareCard(entry, ref.card);
      } else {
        entry?.finish();
        const before = previous?.players.find(p => p.id === player.id);
        if (!entry && live && canAnimate() && previous?.handNum === next.handNum && before?.hand.length === 2 &&
            before.shownHoleIndex == null) {
          queue(player, ref, deliveries);
        } else markPublic(ref.card, true);
      }
    }
    for (const entry of jobs.values()) if (!keep.has(entry.key)) entry.finish();
    syncControls();
  }

  function finishJobs() {
    for (const entry of jobs.values()) entry.finish();
  }

  function reset() {
    finishJobs();
    select(null);
    snapshot = pendingHand = touchCard = undefined;
    table.removeAttribute("data-hole-touch");
    syncControls();
  }

  return { render, reset, finishJobs, cleanCard, syncControls };
}
