function createMechanicalNotice(lift, label) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const stowed = "translateY(calc(100% + 2px))";
  const raised = "translateY(0px)";
  let phase = "stowed", timer, motion, pending, persistent = "";
  let announcing = false, actionVisible = false, deferred;
  const announcements = [];

  function move(keyframes, duration, onFinish) {
    const from = getComputedStyle(lift).transform;
    const end = keyframes.at(-1).transform;
    motion?.cancel();
    if (reduced.matches) {
      motion = null;
      lift.style.transform = end;
      onFinish();
      return;
    }
    const animation = motion = lift.animate([{ transform: from, ...keyframes[0] }, ...keyframes.slice(1)], {
      duration, fill: "forwards",
    });
    animation.onfinish = () => {
      if (motion !== animation) return;
      lift.style.transform = end;
      motion = null;
      animation.cancel();
      onFinish();
    };
  }

  function retract() {
    phase = "retracting";
    move([{ easing: "cubic-bezier(.4,0,.35,1)" }, { transform: stowed }], 200, () => {
      phase = "stowed";
      label.textContent = "";
      delete lift.dataset.tone;
    });
  }

  function raise(duration) {
    const { message, tone } = pending;
    pending = null;
    label.textContent = message;
    lift.dataset.tone = tone;
    phase = "rising";
    move([
      { easing: "cubic-bezier(.16,1,.3,1)" },
      { transform: "translateY(-2.5px)", offset: .79, easing: "ease-out" },
      { transform: raised },
    ], duration, () => {
      phase = "raised";
      if (!persistent || announcing || actionVisible) timer = setTimeout(finishDwell, 2500);
    });
  }

  function finishDwell() {
    actionVisible = false;
    if (announcements.length) {
      announcing = true;
      display(announcements.shift(), "info");
      return;
    }
    announcing = false;
    if (persistent) display(persistent, "info");
    else if (deferred) {
      const { message, tone } = deferred;
      deferred = null;
      display(message, tone);
    } else retract();
  }

  function announce(message) {
    if (announcing || actionVisible) {
      announcements.push(message);
      return;
    }
    announcing = true;
    display(message, "info");
  }

  function showAction(message) {
    if (announcing && pending) announcements.unshift(pending.message);
    announcing = false;
    actionVisible = true;
    display(message, "info");
  }

  function show(message, tone) {
    if (persistent) return;
    if (announcing || actionVisible) {
      deferred = { message, tone };
      return;
    }
    display(message, tone);
  }

  function display(message, tone) {
    clearTimeout(timer);
    pending = { message, tone };
    if (phase === "replacing") return;
    if (phase === "stowed" || phase === "retracting") {
      raise(220);
      return;
    }
    phase = "replacing";
    move([{ easing: "ease-out" }, { transform: "translateY(25px)" }], 85, () => raise(150));
  }

  function setPersistent(message) {
    if (persistent === message) return;
    persistent = message;
    if (message) deferred = null;
    if (announcing || actionVisible) return;
    clearTimeout(timer);
    if (message) display(message, "info");
    else {
      pending = null;
      retract();
    }
  }

  function reset() {
    clearTimeout(timer);
    motion?.cancel();
    motion = pending = null;
    phase = "stowed";
    persistent = "";
    announcing = false;
    actionVisible = false;
    deferred = null;
    announcements.length = 0;
    lift.style.transform = "";
    label.textContent = "";
    delete lift.dataset.tone;
  }

  return { show, announce, showAction, setPersistent, reset };
}
