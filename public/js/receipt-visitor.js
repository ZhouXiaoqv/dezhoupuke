const ReceiptVisitor = (() => {
  const handle = $("receiptVisitorHandle");
  const drawer = $("receiptVisitorPreview");
  const lamps = handle.querySelector(".receipt-visitor-lamps");
  const count = handle.querySelector(".receipt-visitor-count");
  const stats = $("receiptVisitorStats");
  const slots = $("receiptVisitorSlots");
  const full = $("receiptVisitorFull");
  const dialog = $("receiptVisitorDialog");
  const ticket = $("receiptVisitorTicket");
  const types = Object.entries(RECEIPT_THEMES);
  let preview, viewing, samples, serial = 0;
  const visible = () => dialog.open || ReceiptArchive.visitorCabinetOpen();
  const mobileTable = () => document.documentElement.classList.contains("mobile-table-active");

  for (const [id, theme] of types) {
    const lamp = document.createElement("i");
    lamp.dataset.rarity = id;
    lamp.title = theme.name;
    lamps.append(lamp);
  }

  function makeButton(label, activate) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", activate);
    return button;
  }

  function request(subject, fullList, after = null) {
    if (subject.request) return;
    subject.request = ++serial;
    subject.requestFull = fullList;
    Net.send("archive:visit", { targetId: subject.id, requestId: subject.request, full: fullList, after });
  }

  function resetPreview() {
    preview = undefined;
    handle.setAttribute("aria-expanded", "false");
    drawer.inert = true;
    full.disabled = true;
    stats.replaceChildren();
    slots.replaceChildren();
  }

  function select(id, name, fit) {
    resetPreview();
    preview = { id, name, code: roomCode, fit, records: new Map(), showcase: [], next: null };
    count.textContent = "…";
    handle.setAttribute("aria-label", "浏览 " + name + " 的档案馆");
    handle.setAttribute("aria-controls", mobileTable() ? "lobbyReceiptArchivePanel" : drawer.id);
    for (const lamp of lamps.children) lamp.removeAttribute("data-lit");
    renderPreview();
    request(preview, false);
  }

  function renderSlots() {
    ReceiptArchive.renderVisitorShelf(slots, preview.showcase, {
      locked: preview.pinned,
      columns: Number(drawer.dataset.columns ?? 2),
      browse: record => open(preview, record),
    });
  }

  function setShelfColumns(columns) {
    if (!preview || Number(drawer.dataset.columns ?? 2) === columns) return;
    drawer.dataset.columns = columns;
    renderSlots();
  }

  function renderPreview() {
    if (!preview) return;
    if (preview.error) {
      count.textContent = "—";
      stats.textContent = preview.error;
      return;
    }
    if (preview.total === undefined) {
      stats.textContent = "正在读取档案…";
      renderSlots();
      return;
    }
    count.textContent = preview.total + " 份";
    for (const [id] of types) {
      const number = preview.counts?.[id] ?? 0;
      lamps.querySelector(`[data-rarity="${id}"]`).toggleAttribute("data-lit", number > 0);
    }
    stats.replaceChildren(...rarityLabels(preview.counts));
    full.disabled = false;
    renderSlots();
    if (!drawer.inert) preview.fit();
  }

  function rarityLabels(counts) {
    return types.map(([id, theme]) => {
      const label = document.createElement("span");
      const value = document.createElement("b");
      value.textContent = counts?.[id] ?? 0;
      label.append(theme.name, value);
      return label;
    });
  }

  function sequence(subject) {
    const showcase = subject.showcase.filter(Boolean).map(record => [record.id, record]);
    const entries = viewing?.fromGallery ? [...subject.records, ...showcase] : [...showcase, ...subject.records];
    return [...new Map(entries).values()];
  }

  function renderGallery() {
    if (!viewing) return;
    const { subject, previewOnly } = viewing;
    ReceiptArchive.showVisitorCabinet({
      name: subject.name,
      total: subject.total,
      preview: previewOnly,
      pinned: subject.pinned,
      rarityLabels: previewOnly && subject.counts ? rarityLabels(subject.counts) : undefined,
      showcase: previewOnly || subject.pinned ? subject.showcase : [],
      ordered: [...subject.records.values()],
      loading: !!subject.request,
      error: subject.error,
      browse(record) {
        if (!subject.loaded) request(subject, true);
        showTicket(record, !previewOnly);
      },
      viewAll() {
        viewing.previewOnly = false;
        if (!subject.loaded) request(subject, true);
        renderGallery();
      },
      more: subject.next && (() => {
        request(subject, true, subject.next);
        renderGallery();
      }),
      onClose() {
        if (viewing?.subject === subject && !dialog.open) viewing = undefined;
        if (mobileTable()) {
          handle.setAttribute("aria-expanded", "false");
          const origin = preview === subject ? handle : document.querySelector(
            `#table .seat[data-player-id="${CSS.escape(subject.id)}"] .seat-info`);
          origin?.focus({ preventScroll: true });
        }
      },
    });
  }

  function showTicket(record, fromGallery = viewing?.fromGallery) {
    if (!viewing) return;
    const { subject } = viewing;
    viewing.current = record;
    viewing.fromGallery = fromGallery;
    const paper = MechanicalTable.printReceipt(record.snapshot, { ...record.settlement, keepsake: record }, true);
    const serial = paper.querySelector(".mechanical-receipt-serial");
    serial.textContent = `访客检视 · ${subject.name} · ${serial.textContent}`;
    const footer = paper.querySelector(".mechanical-receipt-footer");
    footer.querySelectorAll("button").forEach(button => button.remove());
    const actions = document.createElement("div");
    actions.className = "receipt-archive-detail-actions";
    const entries = sequence(subject);
    const index = entries.findIndex(entry => entry.id === record.id);
    const previous = makeButton("上一张", () => showTicket(entries[index - 1]));
    previous.disabled = index <= 0;
    const next = makeButton("下一张", () => {
      if (entries[index + 1]) showTicket(entries[index + 1]);
      else {
        viewing.advanceAfter = record.id;
        request(subject, true, subject.next);
        showTicket(record);
      }
    });
    next.disabled = index < 0 || (!entries[index + 1] && (!subject.next || !!subject.request));
    const close = makeButton("关闭", () => dialog.close());
    for (const button of [previous, next, close]) button.className = "mechanical-receipt-archive";
    actions.append(previous, next, close);
    footer.append(actions);
    if (subject.error) {
      const status = document.createElement("p");
      status.className = "receipt-archive-pin-status";
      status.textContent = subject.error;
      footer.after(status);
    }
    const focus = [...ticket.querySelectorAll("button")].indexOf(document.activeElement);
    ticket.replaceChildren(paper);
    if (!dialog.open) dialog.showModal();
    if (focus >= 0) ([previous, next, close][focus]?.disabled ? close : [previous, next, close][focus])?.focus();
  }

  function open(subject, record, previewOnly = false) {
    if (!subject || subject.code !== roomCode || visible()) return false;
    if (isMyTurnState()) { toast("轮到你行动，请先操作牌局"); return false; }
    viewing = { subject, current: record, previewOnly };
    if (!previewOnly && !subject.loaded) request(subject, true);
    if (record) showTicket(record, false);
    else renderGallery();
    return true;
  }

  function close(message) {
    if (!visible()) return;
    viewing = undefined;
    if (dialog.open) dialog.close();
    ReceiptArchive.closeVisitorCabinet();
    if (message) toast(message);
  }

  function targetUnavailable(id) {
    if (viewing?.subject.id === id) close("对方已离开，档案柜已收起");
    if (preview?.id === id) resetPreview();
  }

  async function demoArchive({ name, targetId, full: includeRecords }) {
    samples ??= fetch("assets/receipts/visitor-demo.json").then(result => {
      if (!result.ok) throw new Error("档案样票读取失败");
      return result.json();
    }).catch(error => { samples = undefined; throw error; });
    const source = await samples;
    const counts = {};
    const records = source.map(record => {
      counts[record.triggerType] = (counts[record.triggerType] || 0) + 1;
      return {
        ...record,
        snapshot: { ...record.snapshot, players: record.snapshot.players.map(player =>
          player.id === record.ownerId ? { ...player, name } : player) },
        settlement: { ...record.settlement, winners: record.settlement.winners.map(winner => ({ ...winner, name })) },
      };
    });
    const index = Math.max(0, Number(targetId.match(/\d+$/)?.[0] ?? 1) - 1);
    const showcase = [records[index % records.length], null, index % 2 ? null : records[(index + 2) % records.length], null];
    return { counts, total: records.length, pinned: true, showcase, records: includeRecords ? records : [], next: null };
  }

  Net.on("archive:visit", async data => {
    const subject = [preview, viewing?.subject].find(entry =>
      entry && entry.id === data.targetId && entry.code === roomCode && (!data.code || data.code === entry.code) &&
      entry.request === data.requestId);
    if (!subject) return;
    if (data.demo) {
      try { data = { ...data, ...await demoArchive(data) }; }
      catch { data.error = "档案样票读取失败"; }
      if (roomCode !== subject.code || (subject !== preview && subject !== viewing?.subject)) return;
    }
    const requestedFull = subject.requestFull;
    subject.request = subject.requestFull = undefined;
    subject.error = data.error;
    if (!data.error) {
      subject.total = data.total;
      subject.showcase = data.showcase;
      subject.counts = data.counts;
      subject.pinned = data.pinned;
      for (const record of data.records) subject.records.set(record.id, record);
      if (requestedFull) {
        subject.loaded = true;
        subject.next = data.next;
      }
    }
    if (subject === preview) renderPreview();
    if (!visible() || subject !== viewing?.subject) return;
    if (!requestedFull && !subject.loaded && (!viewing.previewOnly || viewing.current) && !data.error) request(subject, true);
    if (ReceiptArchive.visitorCabinetOpen() && (!viewing.previewOnly || !requestedFull)) renderGallery();
    if (dialog.open && viewing.current) {
      const entries = sequence(subject);
      const index = entries.findIndex(record => record.id === viewing.advanceAfter);
      viewing.advanceAfter = undefined;
      showTicket(index >= 0 && entries[index + 1] ? entries[index + 1] : viewing.current);
    }
  });

  handle.addEventListener("click", () => {
    if (!preview) return;
    if (mobileTable()) {
      if (open(preview, undefined, true)) handle.setAttribute("aria-expanded", "true");
      return;
    }
    const expand = handle.getAttribute("aria-expanded") !== "true";
    handle.setAttribute("aria-expanded", String(expand));
    drawer.inert = !expand;
    preview.fit();
  });
  full.addEventListener("click", () => open(preview));
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    if (ReceiptArchive.visitorCabinetOpen() && viewing) viewing.current = undefined;
    else viewing = undefined;
    ticket.replaceChildren();
  });
  const checkTurn = () => queueMicrotask(() => {
    if (!visible()) return;
    if (isMyTurnState()) close("轮到你行动，档案柜已收起");
    else if (window.MechanicalLab?.active && !gameState?.players.some(player => player.id === viewing?.subject.id)) {
      close("对方已离开，档案柜已收起");
    }
  });
  Net.on("game:state", checkTurn);
  Net.on("game:yourTurn", checkTurn);
  Net.on("room:playerLeft", ({ playerId }) => targetUnavailable(playerId));
  Net.on("room:playerDisconnected", ({ playerId }) => targetUnavailable(playerId));
  Net.on("room:players", ({ code, players }) => {
    if (visible() && code === viewing?.subject.code &&
        !players.some(player => player.id === viewing.subject.id && player.connected)) {
      targetUnavailable(viewing.subject.id);
    }
  });
  Net.on("disconnect", () => close());

  return { select, resetPreview, setShelfColumns, close };
})();
