const ReceiptArchive = (() => {
  const toggle = $("receiptArchiveToggle");
  const lobby = $("lobbyReceiptArchivePanel");
  const detail = $("receiptArchiveDetail");
  const drawer = $("receiptArchivePanel");
  const counter = $("receiptArchiveCount");
  const lobbyCounter = $("lobbyReceiptArchiveCount");
  const resumeKey = $("receiptArchiveResume");
  const rarities = $("tableArchiveRarities");
  const viewAll = $("tableArchiveViewAll");
  const tableList = $("tableReceiptArchiveList");
  const lobbyList = $("lobbyReceiptArchiveList");
  const dialogs = [lobby, detail, $("receiptVisitorDialog")];
  const records = new Map();
  const pinnedRecords = new Map();
  const SLOT_COUNT = 4;
  const HIDE_PINNED_IN_ARCHIVE = false;
  const date = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", hour12: false });
  const time = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const number = new Intl.NumberFormat("zh-CN");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let account, cursor, total, requested, viewed, flashTimer, pendingPin, detailOrigin, lobbyMotion;
  let pinnedTicketIds = Array(SLOT_COUNT).fill(null);
  let guest;
  const mobileTable = () => document.documentElement.classList.contains("mobile-table-active");

  function snapDialog(dialog) {
    if (!dialog.open || (mobileTable() && (dialog !== lobby || lobby.hasAttribute("data-table-archive")))) return;
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const left = dialog === lobby ? width - dialog.offsetWidth - 25 : (width - dialog.offsetWidth) / 2;
    const top = (height - dialog.offsetHeight) / 2;
    dialog.style.setProperty("--archive-dialog-left", `${Math.max(0, Math.floor(left))}px`);
    dialog.style.setProperty("--archive-dialog-top", `${Math.max(0, Math.floor(top))}px`);
  }

  function button(label, action) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.addEventListener("click", action);
    return element;
  }

  function stampName(record) {
    if (record.stamp === "四条" || record.stamp === "同花顺") return record.stamp + "纪念";
    return record.stamp;
  }

  function archiveTicketPaper(record, hand) {
    const paper = MechanicalTable.printReceipt(record.snapshot, { ...record.settlement, keepsake: record }, true);
    paper.classList.add("receipt-archive-miniature", "receipt-archive-miniature-detailed");
    paper.querySelector(".mechanical-receipt-serial").textContent = `#${hand} · ${time.format(record.recordedAt)}`;
    paper.querySelector("h2").textContent = "结算单";
    paper.querySelector(".mechanical-receipt-pot").textContent = `底池 ${number.format(record.snapshot.pot)}`;
    const rows = paper.querySelector(".mechanical-result-players");
    const owner = [...rows.children].find(row => row.dataset.playerId === record.ownerId);
    const winner = owner?.classList.contains("mechanical-result-winner") ? owner : rows.querySelector(".mechanical-result-winner");
    rows.replaceChildren(...new Set([winner, owner].filter(Boolean)));
    const sealSlot = paper.querySelector(".mechanical-keepsake-seal-slot");
    sealSlot.querySelector(".mechanical-keepsake-recipients")?.remove();
    rows.after(sealSlot);
    paper.querySelectorAll(".mechanical-receipt-footer button").forEach(key => key.remove());
    return paper;
  }

  function drawerTicket(record, { showcased = false, browse, pinned = pinnedTicketIds.includes(record.id) } = {}) {
    const slot = document.createElement("div");
    slot.className = "receipt-archive-ticket-slot";
    slot.dataset.ticketId = record.id;
    slot.classList.toggle("receipt-archive-locking-slot", showcased);
    const item = button("", () => browse ? browse(record) : openDetail(record));
    item.className = "receipt-archive-ticket";
    const hand = String(record.snapshot.handNum).padStart(3, "0");
    item.setAttribute("aria-label", `展开第 ${hand} 手纪念小票，${stampName(record)}`);
    const paper = archiveTicketPaper(record, hand);
    paper.inert = true;
    paper.setAttribute("aria-hidden", "true");
    const frame = document.createElement("div");
    frame.className = "receipt-archive-paper-frame";
    frame.append(paper);
    slot.append(frame, item);
    if (!browse) {
      const remove = button("×", () => openDetail(record, true));
      remove.className = "receipt-archive-ticket-remove";
      remove.title = "移除此票";
      remove.setAttribute("aria-label", `移除第 ${hand} 手纪念小票`);
      slot.append(remove);
    }
    if (!showcased && pinned) {
      const label = document.createElement("span");
      label.className = "receipt-archive-pin-tag";
      label.textContent = "已置顶";
      slot.append(label);
    }
    return slot;
  }

  function emptySlot(index, visitor = false) {
    const slot = document.createElement("div");
    slot.className = "receipt-archive-ticket-slot receipt-archive-empty-slot";
    const crosshair = document.createElement("span");
    crosshair.textContent = "+";
    crosshair.setAttribute("aria-hidden", "true");
    const number = document.createElement("span");
    number.textContent = `SLOT ${String(index + 1).padStart(2, "0")}`;
    const hint = document.createElement("small");
    hint.textContent = visitor ? "等待陈列" : "点开小票可置顶展示";
    slot.append(crosshair, number, hint);
    return slot;
  }

  function fillRack(parent, slots, item, columns = 2) {
    for (let index = 0; index < slots.length; index += columns) {
      const row = document.createElement("div");
      row.className = "receipt-archive-rack-row";
      row.append(...slots.slice(index, index + columns).map((entry, column) => item(entry, index + column)));
      parent.append(row);
    }
  }

  function fillShowcase(rack, records, { locked = true, browse, columns = 2 } = {}) {
    rack.className = "receipt-archive-showcase-rack";
    rack.style.setProperty("--receipt-rack-columns", columns);
    const slots = Array.from({ length: SLOT_COUNT }, (_, index) => records[index]);
    fillRack(rack, slots, (record, index) => record
      ? drawerTicket(record, { showcased: locked, browse, pinned: false }) : emptySlot(index, !!browse), columns);
  }

  function renderVisitorShelf(list, records, options) {
    const rack = document.createElement("div");
    fillShowcase(rack, records, options);
    list.replaceChildren(rack);
  }

  function fitTableDrawer() {
    if (!drawer.classList.contains("open")) return;
    if (mobileTable()) { fitMobileCabinet(drawer, tableList); return; }
    const table = $("table");
    const seat = table.querySelector('[data-mechanical-slot="5"] .seat-info');
    if (!seat) return;
    const mask = drawer.parentElement.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(drawer).right);
    const right = mask.right - gap;
    const top = drawer.getBoundingClientRect().top;
    const clearance = 15;
    const topSeat = seat.getBoundingClientRect();
    const avatars = [...table.querySelectorAll('.seat:not([data-mechanical-slot="5"]) .mechanical-seat-avatar')];
    const live = [topSeat], vacant = [];
    for (const avatar of avatars) {
      const boxes = avatar.closest(".seat").dataset.playerId ? live : vacant;
      boxes.push(avatar.getBoundingClientRect());
    }
    const width = Math.min(288, mask.width - gap);
    const height = Math.min(innerHeight * .58, innerHeight - top - 12);
    const rightOf = box => Math.floor(right - box.right - clearance);
    const above = (boxes, fit) => boxes.reduce((remaining, box) =>
      box.width && box.left < right + clearance && fit > right - box.right - clearance
        ? Math.min(remaining, box.top - top - clearance) : remaining, height);
    let best = { width, height: above(live, width) };
    // Choose the widest usable rack, or narrow it when an occupied avatar would hide the rows.
    for (const box of live) {
      const fit = rightOf(box);
      if (fit <= 0 || fit >= width) continue;
      const cap = above(live, fit);
      if (fit * Math.max(0, cap - 46) > best.width * Math.max(0, best.height - 46)) {
        best = { width: fit, height: cap };
      }
    }
    const emptyLimit = above(vacant, best.width);
    // Keep empty slots clear when there is room to show at least one full rack row.
    if (emptyLimit >= 64 + (best.width - 40) * .64) best.height = Math.min(best.height, emptyLimit);
    drawer.style.setProperty("--archive-fit-width", `${Math.floor(best.width)}px`);
    drawer.style.setProperty("--archive-fit-height", `${Math.max(0, Math.floor(best.height))}px`);
  }

  function fitMobileCabinet(panel, list) {
    panel.style.removeProperty("--archive-window-scale");
    panel.style.removeProperty("--archive-layout-height");
    const rack = list.querySelector(":scope > :is(.receipt-archive-showcase-rack, .receipt-archive-preview-rack)");
    if (!rack) return;
    const available = parseFloat(getComputedStyle(panel).maxHeight);
    const box = panel.getBoundingClientRect();
    const listBox = list.getBoundingClientRect();
    const needed = Math.ceil(rack.getBoundingClientRect().bottom - box.top + list.scrollTop +
      box.bottom - listBox.bottom + 8);
    if (available > 0 && needed > available) {
      panel.style.setProperty("--archive-layout-height", `${needed}px`);
      panel.style.setProperty("--archive-window-scale", available / needed);
    }
  }

  function refresh() {
    const ownRecords = [...records.values()].sort((a, b) => b.recordedAt - a.recordedAt)
      .filter(record => !HIDE_PINNED_IN_ARCHIVE || !pinnedTicketIds.includes(record.id));
    const own = { ordered: ownRecords, showcase: pinnedTicketIds.map(id => pinnedRecords.get(id)),
      loading: requested !== undefined, more: cursor && (() => load(cursor)), total: total ?? records.size };
    counter.textContent = formatCount(own.total);
    lobbyCounter.textContent = formatCount(guest ? guest.total : own.total);
    for (const list of [tableList, lobbyList]) {
      if (list === tableList ? !drawer.classList.contains("open") : !lobby.open) {
        list.replaceChildren();
        continue;
      }
      const focused = document.activeElement?.closest(".receipt-archive-ticket-slot");
      const focusTarget = focused && list.contains(focused) ? ticketOrigin(focused, list) : undefined;
      const scroll = list.scrollTop;
      const visit = list === lobbyList && guest;
      const model = visit || own;
      list.replaceChildren();
      if (visit?.preview) {
        const available = visit.showcase.filter(Boolean);
        if (available.length) {
          const rack = document.createElement("div");
          rack.className = "receipt-archive-preview-rack";
          fillRack(rack, available, record => drawerTicket(record, { browse: visit.browse, showcased: visit.pinned }));
          list.append(rack);
        } else list.append(archiveStatus(visit.error ?? (visit.loading ? "正在读取档案…" : "暂无公开票据")));
        if (mobileTable()) fitMobileCabinet(lobby, list);
        list.scrollTo({ top: scroll, behavior: "instant" });
        if (focusTarget) focusTicket(focusTarget);
        continue;
      }
      const pinned = model.showcase.filter(Boolean).length;
      if (pinned) {
        const showcaseHeading = document.createElement("h3");
        showcaseHeading.className = "receipt-archive-showcase-heading";
        const title = document.createElement("span");
        title.textContent = "置顶陈列";
        const amount = document.createElement("span");
        amount.textContent = `已置顶 ${pinned} / ${SLOT_COUNT}`;
        showcaseHeading.append(title, amount);
        list.append(showcaseHeading);
        const rack = document.createElement("div");
        fillShowcase(rack, model.showcase, { browse: model.browse });
        list.append(rack);
        const divider = document.createElement("h3");
        divider.className = "receipt-archive-divider";
        const plaque = document.createElement("span");
        plaque.textContent = "全部档案";
        divider.append(plaque);
        list.append(divider);
      }
      if (model.ordered.length) {
        fillRack(list, model.ordered, record => drawerTicket(record, {
          browse: model.browse,
          pinned: visit ? model.showcase.some(entry => entry?.id === record.id) : pinnedTicketIds.includes(record.id),
        }));
      }
      if (!model.ordered.length || model.error) {
        list.append(archiveStatus(model.error ?? (model.loading ? "正在读取收藏柜…" :
          visit ? "暂无公开票据" : "暂未收录典藏小票，打出大牌或大底池将自动归档。")));
      }
      if (model.more) {
        const more = button("读取更早票据", model.more);
        more.disabled = model.loading;
        list.append(more);
      }
      if (mobileTable() && (list === tableList || visit)) fitMobileCabinet(list === tableList ? drawer : lobby, list);
      list.scrollTo({ top: scroll, behavior: "instant" });
      if (focusTarget) focusTicket(focusTarget);
    }
  }

  function archiveStatus(text) {
    const empty = document.createElement("p");
    empty.className = "receipt-archive-empty";
    empty.textContent = text;
    return empty;
  }

  function formatCount(count) {
    return `已收录 ${count === undefined ? "…" : String(count).padStart(2, "0")} 份`;
  }

  function ticketOrigin(slot, list) {
    return { id: slot.dataset.ticketId, list, showcased: slot.classList.contains("receipt-archive-locking-slot") };
  }

  function focusTicket({ id, list, showcased }) {
    const matches = [...list.querySelectorAll("[data-ticket-id]")].filter(slot => slot.dataset.ticketId === id);
    const sameGroup = matches.find(slot => slot.classList.contains("receipt-archive-locking-slot") === showcased);
    (sameGroup ?? matches[0])?.querySelector(".receipt-archive-ticket").focus({ preventScroll: true });
  }

  function load(after = null) {
    if (requested !== undefined || (!Net.connected && !window.MechanicalLab?.active) || !isRegistered) return;
    requested = after;
    Net.send("archive:list", { after });
    refresh();
  }

  function openDetail(record, confirmRemoval = false) {
    const slot = document.activeElement?.closest(".receipt-archive-ticket-slot");
    const list = slot?.closest(".receipt-archive-list");
    detailOrigin = list && ticketOrigin(slot, list);
    const paper = MechanicalTable.printReceipt(record.snapshot, { ...record.settlement, keepsake: record }, true);
    const footer = paper.querySelector(".mechanical-receipt-footer");
    footer.querySelector(".mechanical-receipt-next").remove();
    footer.querySelector(".mechanical-receipt-show").remove();
    const status = document.createElement("p");
    status.className = "receipt-archive-pin-status";
    status.setAttribute("role", "status");
    footer.after(status);
    const pin = button("", () => {
      if (!Net.connected && !window.MechanicalLab?.active) {
        status.textContent = "连接已中断，请重连后再试";
        return;
      }
      pendingPin = record.id;
      status.textContent = "";
      syncDetailPin();
      Net.send("archive:pin", { id: record.id, pinned: !pinnedTicketIds.includes(record.id) });
    });
    pin.className = "mechanical-receipt-archive";
    pin.dataset.pinTicket = "";
    const remove = button(confirmRemoval ? "确认移除" : "移除", () => {
      if (remove.textContent !== "确认移除") {
        remove.textContent = "确认移除";
        return;
      }
      if (!Net.connected && !window.MechanicalLab?.active) return;
      remove.disabled = true;
      Net.send("archive:remove", { id: record.id });
    });
    remove.className = "mechanical-receipt-archive";
    remove.dataset.removeTicket = "";
    const close = button("关闭", () => detail.close());
    close.className = "mechanical-receipt-archive";
    const actions = document.createElement("div");
    actions.className = "receipt-archive-detail-actions";
    actions.append(pin, remove, close);
    footer.append(actions);
    viewed = record.id;
    detail.replaceChildren(paper);
    syncDetailPin();
    detail.showModal();
    if (confirmRemoval) remove.focus();
    if (!reduced.matches) paper.animate([{ transform: "translateY(6px)" }, { transform: "none" }], 180);
  }

  function syncDetailPin() {
    const pin = detail.querySelector("[data-pin-ticket]");
    if (!pin) return;
    pin.textContent = pinnedTicketIds.includes(viewed) ? "取消置顶" : "置顶";
    pin.disabled = pendingPin !== undefined;
  }

  function decorate(paper, record, history, handNum) {
    paper.classList.add("mechanical-keepsake-receipt");
    const theme = ReceiptThemes.apply(paper, record);
    if (theme) {
      const hand = String(handNum).padStart(3, "0");
      paper.querySelector("h2").textContent = `第 ${hand} 手 · ${theme.name}结算单`;
    }
    const serial = paper.querySelector(".mechanical-receipt-serial");
    serial.textContent = `典藏纪念票据 · ${record.roomCode} · ${date.format(record.recordedAt)}`;
    const listing = paper.querySelector(".mechanical-result-players");
    const compartment = document.createElement("div");
    compartment.className = "mechanical-keepsake-seal-slot";
    if (record.recipients?.length) {
      const recipients = document.createElement("span");
      recipients.className = "mechanical-keepsake-recipients";
      recipients.textContent = record.recipients.map(({ name, stamp }) => `${name} · ${stamp}`).join(" / ");
      compartment.append(recipients);
    }
    const seal = document.createElement("strong");
    seal.className = "mechanical-keepsake-seal";
    seal.textContent = stampName(record);
    seal.hidden = !history;
    compartment.append(seal);
    listing.before(compartment);
  }

  function stamp(paper) {
    const seal = paper.querySelector(".mechanical-keepsake-seal");
    if (!seal?.hidden) return;
    seal.hidden = false;
    if (reduced.matches) return;
    seal.animate([
      { transform: "translateY(-38px) rotate(-13deg) scale(1.34)", opacity: .35 },
      { transform: "translateY(0) rotate(-7deg) scale(.96)", opacity: 1, offset: .73 },
      { transform: "rotate(-7deg) scale(1)", opacity: 1 },
    ], { duration: 190, easing: "cubic-bezier(.21,.64,.33,1)" });
    paper.querySelector(".mechanical-receipt-stock").animate([
      { transform: "none" }, { transform: "translateY(1.6px) rotate(.22deg)", offset: .69 },
      { transform: "translateY(-.6px)", offset: .84 }, { transform: "none" },
    ], 205);
    const sparkle = document.createElement("span");
    sparkle.className = "mechanical-keepsake-sparkle";
    seal.append(sparkle);
    const pulse = sparkle.animate([
      { transform: "scale(.72)", opacity: 0 }, { opacity: 0, offset: .45 },
      { opacity: 1, transform: "scale(1)", offset: .62 }, { opacity: 0, transform: "scale(1.5)" },
    ], 410);
    pulse.onfinish = () => sparkle.remove();
  }

  function flash() {
    clearTimeout(flashTimer);
    toggle.removeAttribute("data-archive-flash");
    requestAnimationFrame(() => {
      toggle.setAttribute("data-archive-flash", "");
      flashTimer = setTimeout(() => toggle.removeAttribute("data-archive-flash"), 650);
    });
  }

  function clear() {
    records.clear();
    pinnedRecords.clear();
    pinnedTicketIds = Array(SLOT_COUNT).fill(null);
    cursor = total = requested = viewed = pendingPin = detailOrigin = undefined;
    if (detail.open) detail.close();
    if (lobby.open) lobby.close();
    refresh();
  }

  function closeLobby() {
    if (reduced.matches || lobby.hasAttribute("data-table-archive")) { lobby.close(); return; }
    const current = getComputedStyle(lobby).translate;
    lobbyMotion?.cancel();
    const motion = lobbyMotion = lobby.animate([
      { translate: current === "none" ? "0 0" : current }, { translate: "calc(100% + 25px) 0" },
    ], { duration: 180, fill: "forwards", easing: "cubic-bezier(.4,0,.35,1)" });
    motion.onfinish = () => lobby.close();
  }

  function openLobby() {
    lobby.showModal();
    refresh();
    if (lobby.hasAttribute("data-table-archive")) {
      $("lobbyReceiptArchiveClose").focus({ preventScroll: true });
      return;
    }
    if (reduced.matches) return;
    const motion = lobbyMotion = lobby.animate([{ translate: "calc(100% + 25px) 0" }, { translate: "none" }], {
      duration: 220, easing: "cubic-bezier(.16,1,.3,1)",
    });
    motion.onfinish = () => {
      motion.cancel();
      if (lobbyMotion === motion) lobbyMotion = undefined;
    };
  }

  function showVisitorCabinet(model) {
    const fromPreview = guest?.preview && !model.preview;
    guest = model;
    if (mobileTable()) lobby.dataset.tableArchive = "visitor";
    $("lobbyReceiptArchiveTitle").textContent = `${model.name} · 访客档案柜`;
    rarities.hidden = !model.rarityLabels?.length;
    rarities.replaceChildren(...(model.rarityLabels ?? []));
    viewAll.hidden = !model.preview;
    viewAll.disabled = model.loading || !!model.error || !model.total;
    if (lobby.open) refresh();
    else openLobby();
    if (fromPreview) {
      lobbyList.scrollTop = 0;
      $("lobbyReceiptArchiveClose").focus({ preventScroll: true });
    }
  }

  function setCurrentReceipt(visible) {
    resumeKey.disabled = !visible;
  }

  Net.on("archive:earned", ({ record, code }) => {
    if (code !== roomCode) return;
    if (!records.has(record.id)) {
      if (total !== undefined) total++;
      flash();
    }
    records.set(record.id, record);
    refresh();
  });
  function updateShowcase({ pinnedTicketIds: ids, pinnedRecords: page }) {
    if (!ids) return;
    pinnedTicketIds = ids;
    pinnedRecords.clear();
    for (const record of page) pinnedRecords.set(record.id, record);
    syncDetailPin();
  }

  Net.on("archive:list", ({ records: page, next, after, total: count, ...showcase }) => {
    if (requested !== after) return;
    requested = undefined;
    if (!after) records.clear();
    for (const record of page) records.set(record.id, record);
    cursor = next;
    total = count;
    updateShowcase(showcase);
    refresh();
  });
  Net.on("archive:pin", ({ id, error, ...showcase }) => {
    if (pendingPin !== id) return;
    pendingPin = undefined;
    updateShowcase(showcase);
    if (detail.open && viewed === id) {
      const index = pinnedTicketIds.indexOf(id);
      detail.querySelector(".receipt-archive-pin-status").textContent = error ??
        (index >= 0 ? `已置顶至陈列位 ${String(index + 1).padStart(2, "0")}` : "已取消置顶");
    }
    refresh();
  });
  Net.on("archive:removed", ({ id, ...showcase }) => {
    if ((records.delete(id) || pinnedRecords.has(id)) && total !== undefined) total--;
    updateShowcase(showcase);
    if (viewed === id && detail.open) detail.close();
    load();
    refresh();
  });
  Net.on("disconnect", () => {
    requested = pendingPin = undefined;
    syncDetailPin();
    const remove = detail.querySelector("[data-remove-ticket]");
    if (remove) remove.disabled = false;
    refresh();
  });
  for (const event of ["user:loggedIn", "user:registered"]) {
    Net.on(event, ({ username }) => {
      if (account !== username) clear();
      account = username;
    });
  }
  $("lobbyReceiptArchive").addEventListener("click", () => {
    if (!isRegistered) return;
    openLobby();
    load();
  });
  $("lobbyReceiptArchiveClose").addEventListener("click", closeLobby);
  lobby.addEventListener("click", event => {
    if (event.target !== lobby || !lobby.hasAttribute("data-table-archive")) return;
    const box = lobby.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom) closeLobby();
  });
  lobby.addEventListener("cancel", event => { event.preventDefault(); closeLobby(); });
  lobby.addEventListener("close", () => {
    if (lobby.open) return;
    lobbyMotion?.cancel();
    lobbyMotion = undefined;
    const closedGuest = guest;
    guest = undefined;
    delete lobby.dataset.tableArchive;
    rarities.hidden = viewAll.hidden = true;
    rarities.replaceChildren();
    $("lobbyReceiptArchiveTitle").textContent = "纪念小票收藏柜";
    lobbyList.replaceChildren();
    closedGuest?.onClose();
  });
  detail.addEventListener("close", () => {
    if (detail.open) return;
    viewed = undefined;
    detail.replaceChildren();
    if (detailOrigin) focusTicket(detailOrigin);
    detailOrigin = undefined;
  });
  resumeKey.addEventListener("click", () => $("receiptArchiveClose").click());
  viewAll.addEventListener("click", () => guest?.viewAll?.());
  const dialogObserver = new ResizeObserver(entries => entries.forEach(({ target }) => snapDialog(target)));
  dialogs.forEach(dialog => dialogObserver.observe(dialog));
  function resizeDialogs() {
    const viewport = window.visualViewport;
    if (mobileTable() && (viewport?.width ?? innerWidth) < (viewport?.height ?? innerHeight)) {
      ReceiptVisitor.close();
    }
    dialogs.forEach(snapDialog);
    if (mobileTable()) requestAnimationFrame(() => {
      fitTableDrawer();
      if (lobby.open && guest) fitMobileCabinet(lobby, lobbyList);
    });
  }
  window.addEventListener("resize", resizeDialogs);
  window.visualViewport?.addEventListener("resize", resizeDialogs);
  new ResizeObserver(() => requestAnimationFrame(fitTableDrawer)).observe($("table-container"));
  new MutationObserver(changes => {
    if (drawer.classList.contains("open") && changes.some(({ target, oldValue }) =>
      target.getAttribute("data-player-id") !== oldValue)) requestAnimationFrame(fitTableDrawer);
  }).observe($("table"), { subtree: true, attributeFilter: ["data-player-id"], attributeOldValue: true });

  return { decorate, stamp, clear, setCurrentReceipt, renderVisitorShelf, showVisitorCabinet,
    visitorCabinetOpen: () => !!guest && lobby.open,
    closeVisitorCabinet() { if (guest && lobby.open) lobby.close(); },
    openTable() {
      if (!mobileTable()) fitTableDrawer();
      load();
      refresh();
      if (mobileTable()) tableList.scrollTo({ top: 0, behavior: "instant" });
    } };
})();
