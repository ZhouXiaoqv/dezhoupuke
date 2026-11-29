/**
 * @typedef {{x:number,y:number,angle?:number,lift?:number,width?:number,wristAngle?:number}} ArmTarget
 * @typedef {{pose:function():ArmTarget,layer:HTMLElement,setFeeding:function(boolean):void}} ArmOutlet
 * @typedef {{pose:ArmTarget,socket:ArmTarget,tangent:{x:number,y:number},element:HTMLElement|null,
 *   target:ArmTarget,mode:"slide"|"drop"|"place"|"recycle"|"none",time?:number,velocity?:ArmTarget}} ArmRelease
 * @typedef {{target:ArmTarget|function():ArmTarget,source?:ArmTarget|function():ArmTarget,
 *   approach?:function():ArmTarget,
 *   valid?:function():boolean,ready?:function():boolean,
 *   payload?:HTMLElement|function():HTMLElement,
 *   payloadOffset?:{x:number,y:number}|function(HTMLElement):{x:number,y:number},
 *   payloadAngle?:number,payloadRoll?:number,outlet?:ArmOutlet,feedLength?:number|function(HTMLElement):number,
 *   wristAngle?:number|function():number,
 *   onGrab?:function(HTMLElement):void,onCarry?:function(ArmRelease):void,onTurnover?:function():void,
 *   onRelease?:function(ArmRelease):boolean|void,onLand?:function():void,
 *   onStart?:function():void,onComplete?:function():void,onCancel?:function():void}} ArmTask
 *
 * Targets use table-relative CSS pixels. A target callback lets a moving table
 * slot supply fresh coordinates at phase boundaries and during payload landing.
 * The optional release hook can return true to take ownership of the payload.
 * onStart fires after validity and readiness checks, just as the first phase begins.
 * onComplete marks the end of arm motion for the task. onLand marks payload arrival.
 * payloadRoll turns the mounted object about the tool axis in the rollPayload phase.
 * Outlet jobs supply feedLength in CSS pixels along the feed direction. By
 * default they use the card bay. A preset marked background waits behind queued
 * table jobs. Phase at/callback fields can resolve named task waypoints and hooks.
 * Effect and release phases pass their configured duration to the named hook.
 */
function createMechanicalArmActions({ rig, layer, feedLayer, recycleLayer, presets, bay, recycleMouth, home }) {
  const { motion, hardware } = rig;
  const { easing, interpolate, angleDelta, advance, jawReach, wristStroke } = MechanicalArmMotion;
  const cardOutlet = { pose: bay, layer: feedLayer };
  const queue = [];
  const flights = [];
  let active, shred, lastPreset, returning, initialized;
  let wristRoll = { from: 0, to: 0, start: 0, duration: 1 };
  const rollEase = easing([.43, .04, .28, 1]);

  function rollAt(now) {
    const { from, to, start, duration } = wristRoll;
    const t = rollEase(Math.max(0, Math.min(1, (now - start) / duration)));
    return from + (to - from) * t;
  }

  function turnWrist(to, duration, now) {
    wristRoll = { from: rollAt(now), to, start: now, duration };
  }

  function resolve(value) {
    return typeof value === "function" ? value() : value;
  }

  function direction(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    return distance > .01 ? { x: dx / distance, y: dy / distance, distance }
      : { x: 0, y: 1, distance: 0 };
  }

  function pathControls(from, to, bend) {
    if (!bend) return undefined;
    const { x, y, distance } = direction(from, to);
    const offset = Math.sign(x || 1) * Math.sign(bend) * Math.min(Math.abs(bend), distance * .55);
    return [
      { x: from.x + x * distance * .31 - y * offset, y: from.y + y * distance * .31 + x * offset },
      { x: to.x - x * distance * .28, y: to.y - y * distance * .28 },
    ];
  }

  function place(element, { x, y, angle = 0 }) {
    element.style.left = x + "px";
    element.style.top = y + "px";
    element.style.rotate = angle + "deg";
  }

  function cue(stage, now, details) {
    const { lamp, releaseLamp } = active.preset;
    hardware({ stage, lamp: stage === "release" ? releaseLamp || "#efbf69" : lamp, ...details }, now);
  }

  function mountOffset(element) {
    const mount = active.task.payloadOffset;
    return typeof mount === "function" ? mount(element) : mount;
  }

  function turnedOffset(angle, { x, y }) {
    const radians = angle * Math.PI / 180;
    const cos = Math.cos(radians), sin = Math.sin(radians);
    return { x: x * cos - y * sin, y: x * sin + y * cos };
  }

  function payloadPose(frame, element) {
    const offset = mountOffset(element);
    const angle = frame.pose.angle + (active.task.payloadAngle ?? 0);
    if (!offset) return { ...frame.pose, angle };
    const vector = turnedOffset(frame.pose.angle, offset);
    return { ...frame.pose, angle, x: frame.pose.x + vector.x, y: frame.pose.y + vector.y };
  }

  function feed(source) {
    const element = resolve(active.task.payload);
    active.staged = element;
    if (!element || !feedLayer) return;
    element.classList.add("mechanical-carry");
    element.dataset.armMount = "staged";
    place(element, payloadPose({ pose: source }, element));
    feedLayer.append(element);
    active.feedMotion = element.animate([
      { translate: "-50% calc(-50% - 23px)", clipPath: "inset(100% 0 0)", opacity: 0 },
      { translate: "-50% -50%", clipPath: "inset(40% 0 0)", opacity: 1 },
    ], { duration: 80, easing: "cubic-bezier(.22,.63,.30,1)", fill: "forwards" });
  }

  function grab(frame, source, fromBay, mountLayer = layer) {
    const element = fromBay ? active.staged : resolve(active.task.payload);
    if (!element) return;
    if (direction(frame.pose, source).distance > 6) return;
    active.feedMotion?.cancel();
    active.staged = null;
    active.payload = element;
    active.released = false;
    element.classList.add("mechanical-carry");
    element.dataset.armMount = "carried";
    place(element, payloadPose(frame, element));
    mountLayer.append(element);
    active.task.onGrab?.(element);
  }

  function feedback(frame, target, element = active.payload) {
    return { pose: element ? payloadPose(frame, element) : frame.pose, socket: frame.pose,
      tangent: frame.tangent, element: element ?? null,
      target, mode: active.preset.release.mode };
  }

  function release(now, frame, callback = "onRelease", dwell) {
    if (active.released) return;
    active.released = true;
    const { task, preset, payload } = active;
    const event = feedback(frame, resolve(task.target));
    event.time = now;
    event.velocity = frame.velocity;
    if (payload) place(payload, event.pose);
    active.payload = null;
    const recycling = event.mode === "recycle";
    cue(recycling ? "recycle" : "release", now, { hatch: false, eject: !!payload && ["slide", "drop"].includes(event.mode) });
    if (task[callback]?.(event, dwell) === true) return;
    if (!payload || event.mode === "none") {
      payload?.remove();
      task.onLand?.();
      return;
    }
    delete payload.dataset.armMount;
    payload.dataset.armFlight = event.mode;
    if (recycling) {
      if (recycleLayer && payload.parentElement !== recycleLayer) recycleLayer.append(payload);
      const mouth = recycleMouth?.() ?? event.pose;
      const tail = event.pose.y + resolve(task.feedLength) / 2 - mouth.y;
      shred = { task, payload, pose: event.pose, travel: Math.max(0, tail) + 4, start: now, duration: preset.release.duration };
      rig.setRecyclerBusy?.(true);
      return;
    }
    flights.push({ task, payload, event, start: now, settings: preset.release, curve: easing(preset.release.easing) });
  }

  function releaseInMotion(time, frame, phase) {
    const payload = active.payload;
    const sample = at => payloadPose({ pose: motion.poseAt(at) }, payload);
    const before = sample(time - 4), after = sample(time + 4);
    const velocity = { x: (after.x - before.x) / 8, y: (after.y - before.y) / 8,
      angle: angleDelta(before.angle, after.angle) / 8, lift: (after.lift - before.lift) / 8 };
    const rate = Math.hypot(velocity.x, velocity.y);
    const tangent = rate ? { x: velocity.x / rate, y: velocity.y / rate } : frame.tangent;
    release(time, { ...frame, pose: motion.poseAt(time), tangent, velocity }, phase.callback, phase.flightDuration);
  }

  function motionStep(phase, start, duration) {
    const step = { duration: phase.duration };
    if (phase.releaseAt === undefined) return step;
    const at = start + duration * phase.releaseAt;
    step.release = (time, frame) => {
      if (time >= at && !active.released && active.payload) releaseInMotion(at, frame, phase);
    };
    return step;
  }

  function updateRecycler(now) {
    if (!shred) return;
    const { task, payload, pose, travel, start, duration } = shred;
    const progress = Math.min(1, (now - start) / duration);
    const mouth = recycleMouth?.() ?? pose;
    place(payload, { ...pose, x: mouth.x, y: pose.y - travel * (1 - (1 - progress) ** 1.35) });
    if (progress < 1) return;
    shred = null;
    payload.remove();
    rig.setRecyclerBusy?.(false);
    task.onLand?.();
  }

  function updateFlights(now) {
    for (let index = flights.length - 1; index >= 0; index--) {
      const { task, payload, event, start, curve, settings } = flights[index];
      if (task.valid?.() === false) {
        payload.remove();
        task.onCancel?.();
        flights.splice(index, 1);
        continue;
      }
      const progress = Math.min(1, (now - start) / settings.duration);
      const t = curve(progress);
      const target = resolve(task.target);
      const vector = direction(event.pose, target);
      const launch = vector.distance * .40;
      const flightPath = event.mode === "slide" ? [
        { x: event.pose.x + event.tangent.x * launch, y: event.pose.y + event.tangent.y * launch },
        { x: target.x - vector.x * launch * .43, y: target.y - vector.y * launch * .43 },
      ] : undefined;
      const point = interpolate(event.pose, target, t, flightPath);
      if (event.mode === "drop") {
        point.y -= 4 * progress * (1 - progress) * (settings.arcHeight ?? 12);
      }
      const angle = event.pose.angle + angleDelta(event.pose.angle, target.angle ?? 0) * t;
      place(payload, { ...point, angle });
      if (event.mode === "place") {
        const scale = target.width / parseFloat(payload.style.width);
        payload.style.scale = String(1 + (scale - 1) * t);
      }
      if (progress === 1) {
        payload.remove();
        task.onLand?.();
        flights.splice(index, 1);
      }
    }
  }

  function outletGrip() {
    const mouth = active.outlet.pose();
    return { ...mouth, y: mouth.y + active.feedLength * active.exposed + jawReach };
  }

  function dockMove(target, duration, now, { aim = false, jointPath = false } = {}) {
    motion.move(target, {
      duration: Math.max(1, duration - motion.followDelay), easing: [0.4, 0, 0.2, 1],
      aligned: true, jointPath, aim,
    }, now);
  }

  function placementContact() {
    const target = resolve(active.task.target);
    const angle = target.wristAngle;
    const offset = turnedOffset(angle, mountOffset(active.payload));
    return { x: target.x - offset.x, y: target.y - offset.y, angle, lift: 2 };
  }

  const primitives = {
    stageOutlet(phase, now) {
      const payload = active.staged = resolve(active.task.payload);
      const measure = active.task.feedLength;
      const length = typeof measure === "function" && payload ? measure(payload) : measure;
      if (!payload || !(length > 0)) {
        active.failed = true;
        return {};
      }
      const outlet = active.outlet = active.task.outlet ?? cardOutlet;
      const usesHatch = outlet === cardOutlet;
      active.feedLength = length;
      active.exposed = phase.exposed;
      active.outletStroke = Math.min(wristStroke, phase.clearance);
      const at = outletGrip();
      dockMove({ ...at, ...advance(at, at.angle, -active.outletStroke), extension: 0 }, phase.duration, now,
        { aim: true, jointPath: true });
      const stagedAt = now + phase.duration;
      const curve = easing([.23, .66, .38, 1]);
      let feedStart;
      return {
        duration: phase.duration + phase.feedDuration,
        advance(time, _frame, step) {
          if (time < stagedAt) return;
          if (feedStart === undefined) {
            feedStart = time;
            step.until = time + phase.feedDuration;
            cue("feed", time, { hatch: usesHatch, feed: usesHatch });
            outlet.setFeeding?.(true);
            payload.classList.add("mechanical-carry");
            payload.dataset.armMount = "staged";
            outlet.layer?.append(payload);
          }
          const fraction = Math.min(1, (time - feedStart) / phase.feedDuration);
          const eased = phase.feedSteps ? Math.floor(fraction * phase.feedSteps) / phase.feedSteps : curve(fraction);
          const mouth = outlet.pose();
          place(payload, { x: mouth.x, y: mouth.y + length * (eased * phase.exposed - .5) });
        },
        arrive(time) { cue("prepare", time, { hatch: usesHatch }); },
      };
    },
    gripOutlet(phase, now) {
      const { outlet } = active;
      motion.extend(active.outletStroke, phase.duration, now);
      const contact = now + phase.duration;
      let touched = false;
      return {
        duration: phase.duration + phase.grip,
        advance(time, _frame, step) {
          if (touched || time < contact) return;
          touched = true;
          step.until = time + phase.grip;
          cue("grasp", time);
        },
        arrive(time, frame) {
          grab(frame, outletGrip(), true, outlet.layer ?? layer);
          active.failed = !active.payload;
          cue("carry", time, { hatch: outlet === cardOutlet && !active.failed });
        },
      };
    },
    retractOutlet(phase, now) {
      motion.extend(0, phase.duration, now);
      return { duration: phase.duration };
    },
    extractOutlet(phase, now) {
      const mouth = active.outlet.pose();
      dockMove({ ...mouth, y: mouth.y + active.feedLength + jawReach + 3, extension: 0 }, phase.duration, now);
      return {
        duration: phase.duration,
        arrive(time) {
          layer.append(active.payload);
          cue("carry", time, { hatch: false });
        },
      };
    },
    pickup(phase, now) {
      const source = active.task[phase.at ?? "source"];
      const fromBay = !source && phase.hatch;
      const sourceAt = () => ({ angle: 0, ...(resolve(source) ?? bay()) });
      const grip = phase.grip ?? 80;
      const duration = Math.max(1, phase.duration - motion.followDelay);
      const sourcePose = sourceAt();
      const stroke = phase.stroke ?? 0;
      const approach = advance(sourcePose, sourcePose.angle, -stroke);
      motion.move({ ...sourcePose, ...approach, extension: 0 }, { ...phase, duration, aim: true, jointPath: true,
        easing: [0.4, 0, 0.2, 1] }, now);
      let contact = now + duration + motion.followDelay;
      let feeding = false, touched = false, extended = false;
      if (stroke) cue("prepare", now);
      return {
        duration: contact - now + grip,
        advance(time, _frame, step) {
          if (stroke && !extended && time >= contact) {
            extended = true;
            const reach = phase.reach ?? 60;
            motion.extend(stroke, reach, time);
            contact = time + reach;
            step.until = contact + grip;
          }
          if (fromBay && !feeding && time >= contact - 80) {
            feeding = true;
            cue("feed", time, { hatch: true, feed: true });
            feed(sourceAt());
            contact = Math.max(contact, time + 80);
            step.until = contact + grip;
          }
          if (!touched && time >= contact) {
            touched = true;
            step.until = time + grip;
            cue("grasp", time, { feed: fromBay });
          }
        },
        arrive(time, frame) {
          grab(frame, sourceAt(), fromBay);
          active.failed = !active.payload;
          cue("carry", time, { hatch: false });
        },
      };
    },
    travel(phase, now) {
      const from = motion.pose;
      const target = resolve(active.task[phase.at ?? (phase.approach ? "approach" : "target")]);
      const vector = direction(from, target);
      const clearance = Math.min(phase.shortOf ?? 0, vector.distance * .55);
      const end = { x: target.x - vector.x * clearance,
        y: target.y - vector.y * clearance + (phase.standoff ?? 0),
        lift: phase.lift ?? target.lift ?? from.lift,
        extension: 0,
      };
      const wristAngle = resolve(active.task.wristAngle) ?? phase.wristAngle ?? phase.angle ?? target.angle ??
        Math.atan2(vector.y, vector.x) * 180 / Math.PI;
      const controls = typeof phase.controls === "function" ? phase.controls(from, end) : phase.controls;
      const delay = phase.syncJoints ? 0 : motion.followDelay;
      const duration = Math.max(1, phase.duration - delay);
      motion.move(end, { ...phase, duration, aim: true, wristAngle, controls: controls ?? pathControls(from, end, phase.bend) }, now);
      const step = motionStep(phase, now + delay, duration);
      if (phase.scaleTo !== undefined) {
        const initial = parseFloat(active.payload.style.scale) || 1;
        const curve = easing([.35, 0, .25, 1]);
        step.advance = time => {
          const t = curve(Math.min(1, (time - now) / phase.scaleDuration));
          active.payload.style.scale = String(initial + (phase.scaleTo - initial) * t);
        };
      }
      return step;
    },
    articulate(phase, now) {
      motion.articulate(resolve(active.task[phase.at]) ?? {}, phase, now);
      return motionStep(phase, now, phase.duration);
    },
    preparePlacement(phase, now) {
      const contact = placementContact();
      dockMove({ ...contact, ...advance(contact, contact.angle, -(phase.stroke ?? wristStroke)), extension: 0,
        lift: phase.lift }, phase.duration, now, { aim: true, jointPath: true });
      return { duration: phase.duration };
    },
    rollPayload(phase, now) {
      const { task, payload } = active;
      if (!task.payloadRoll || !payload) return {};
      turnWrist(task.payloadRoll, phase.duration, now);
      let turned = false;
      return {
        duration: phase.duration,
        advance(time) {
          const angle = rollAt(time);
          payload.style.setProperty("--arm-payload-roll", `${angle}deg`);
          if (turned || Math.abs(angle) < Math.abs(task.payloadRoll) / 2) return;
          turned = true;
          task.onTurnover?.();
        },
      };
    },
    placePayload(phase, now) {
      const stroke = phase.stroke ?? wristStroke;
      motion.extend(stroke, phase.duration, now);
      let corrected = false;
      return {
        duration: phase.duration,
        advance(time, frame, step) {
          if (time < step.until || corrected || direction(frame.pose, placementContact()).distance <= 2) return;
          corrected = true;
          dockMove({ ...placementContact(), extension: stroke }, 115, time, { aim: true });
          step.until = time + 115;
        },
        arrive(time, frame) {
          if (direction(frame.pose, placementContact()).distance <= 3) release(time, frame);
          else active.failed = true;
        },
      };
    },
    brake(phase, now) {
      motion.move({}, { ...phase, reboundDuration: phase.duration, state: "holding" }, now);
      return { duration: phase.duration };
    },
    hold(phase, now) {
      const duration = phase.duration ?? Math.max(1, resolve(active.task[phase.until]) - now);
      motion.move({}, { ...phase, duration, state: "holding" }, now);
      return { duration };
    },
    extendTool(phase, now) {
      motion.extend(phase.extension, phase.duration, now);
      return { duration: phase.duration };
    },
    effect(phase, now, frame) {
      if (phase.aperture !== undefined) cue("aim", now, { aperture: phase.aperture });
      active.task[phase.callback]?.(feedback(frame, resolve(active.task.target)), phase.duration);
      return { duration: phase.duration };
    },
    release(phase, now, frame) {
      release(now, frame, phase.callback, phase.duration);
      return { duration: phase.duration ?? 0 };
    },
    feedRecycler(phase) {
      let inserting = false;
      return {
        duration: 1,
        advance(now, _frame, step) {
          if (inserting || shred) return;
          inserting = true;
          const target = resolve(active.task.target);
          recycleLayer.append(active.payload);
          dockMove({ ...target, ...advance(target, target.angle, -wristStroke), extension: 0 }, phase.duration, now);
          step.until = now + phase.duration;
        },
        ready: () => inserting,
      };
    },
    recycle(phase, now) {
      motion.extend(wristStroke, phase.duration, now);
      return {
        duration: phase.duration,
        arrive(time, frame) {
          if (direction(frame.pose, resolve(active.task.target)).distance <= 3) release(time, frame);
          else active.failed = true;
        },
      };
    },
  };

  function nextPhase(now, frame) {
    while (!active.failed && active.phaseIndex < active.preset.phases.length) {
      const phase = active.preset.phases[active.phaseIndex++];
      const step = primitives[phase.kind](phase, now, frame);
      if (!step.duration) continue;
      active.step = { ...step, until: now + step.duration };
      return;
    }
    active.staged?.remove();
    active.payload?.remove();
    active.outlet?.setFeeding?.(false);
    if (active.failed) active.task.onCancel?.();
    else active.task.onComplete?.();
    turnWrist(0, 155, now);
    lastPreset = active.preset;
    active = null;
  }

  function startNext(now, frame) {
    while (queue.length) {
      const tableJob = queue.findIndex(entry => !entry.preset.background);
      const index = tableJob < 0 ? 0 : tableJob;
      const { task, preset } = queue[index];
      if (task.valid?.() === false) {
        queue.splice(index, 1);
        task.onCancel?.();
        continue;
      }
      if ((preset.background && (flights.length || shred)) || task.ready?.() === false) return;
      queue.splice(index, 1);
      active = { task, preset, phaseIndex: 0 };
      returning = false;
      const kind = preset.phases[0]?.kind;
      cue(kind === "pickup" || kind === "stageOutlet" ? "prepare" : "aim", now, { hatch: false, press: true });
      task.onStart?.();
      nextPhase(now, frame);
      return true;
    }
  }

  /** @param {string} name @param {ArmTask|ArmTask[]} tasks */
  function enqueue(name, tasks) {
    const preset = presets[name];
    if (!Object.hasOwn(presets, name)) throw new RangeError("Unknown arm action: " + name);
    for (const task of Array.isArray(tasks) ? tasks : [tasks]) queue.push({ task, preset });
  }

  function tick(now) {
    if (!initialized) {
      motion.reset(home(), now);
      initialized = true;
    }
    rig.rollGripper?.(rollAt(now));
    let frame = motion.tick(now);
    updateFlights(now);
    updateRecycler(now);
    if (active?.task.valid?.() === false) {
      active.staged?.remove();
      active.payload?.remove();
      active.outlet?.setFeeding?.(false);
      const flightIndex = flights.findIndex(flight => flight.task === active.task);
      if (flightIndex >= 0) {
        flights[flightIndex].payload.remove();
        flights.splice(flightIndex, 1);
      }
      active.task.onCancel?.();
      lastPreset = active.preset;
      active = null;
      turnWrist(0, 155, now);
      hardware({}, now);
    }
    if (!active && queue.length && startNext(now, frame)) {
      frame = motion.tick(now);
    }
    if (active) {
      const { step, task } = active;
      step.advance?.(now, frame, step);
      const { payload } = active;
      if (payload) {
        if (task.onCarry) {
          const carried = feedback(frame, resolve(task.target));
          place(payload, carried.pose);
          task.onCarry(carried);
        } else place(payload, payloadPose(frame, payload));
      }
      step.release?.(now, frame);
      if (now >= step.until && (step.ready?.() ?? true)) {
        step.arrive?.(now, frame);
        nextPhase(now, frame);
      }
    }
    if (!active && !queue.length) {
      if (lastPreset && !returning) {
        const { duration } = lastPreset.home;
        hardware({ stage: "returning", jawDeadline: now + duration + motion.followDelay }, now);
        motion.move(home(), { ...lastPreset.home, state: "returning" }, now);
        returning = true;
        lastPreset = null;
      } else if (returning && !frame.active) {
        returning = false;
        hardware({}, now);
      }
    }
    return !!active || !!queue.length || !!flights.length || !!shred || !!returning ||
      (wristRoll.from !== wristRoll.to && now < wristRoll.start + wristRoll.duration);
  }

  function reset() {
    const tasks = new Set(queue.map(entry => entry.task));
    for (const flight of flights) {
      flight.payload.remove();
      tasks.add(flight.task);
    }
    if (shred) {
      shred.payload.remove();
      tasks.add(shred.task);
      shred = null;
      rig.setRecyclerBusy?.(false);
    }
    if (active) {
      active.staged?.remove();
      active.payload?.remove();
      active.outlet?.setFeeding?.(false);
      tasks.add(active.task);
    }
    for (const task of tasks) task.onCancel?.();
    queue.length = flights.length = 0;
    active = lastPreset = null;
    returning = initialized = false;
    wristRoll = { from: 0, to: 0, start: 0, duration: 1 };
    rig.rollGripper?.(0);
    hardware();
  }

  return { enqueue, tick, reset };
}
