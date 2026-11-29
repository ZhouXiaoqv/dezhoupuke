// A preset supplies timing, hardware cues and an ordered list of motion primitives.
const MechanicalArmPresets = (() => {
  const home = { duration: 450, easing: [0.4, 0, 0.2, 1] };
  const deal = {
    lamp: "#4bcb9d",
    release: { mode: "place", duration: 150, easing: [.32, .08, .27, 1] },
    home,
    phases: [
      { kind: "stageOutlet", duration: 175, feedDuration: 140, exposed: .57, clearance: 27 },
      { kind: "gripOutlet", duration: 92, grip: 62 },
      { kind: "retractOutlet", duration: 68 },
      { kind: "extractOutlet", duration: 106 },
      { kind: "preparePlacement", duration: 267, lift: 19 },
      { kind: "rollPayload", duration: 174 },
      { kind: "placePayload", duration: 98 },
      { kind: "hold", duration: 34 },
    ],
  };
  return {
    active: {
      deal,
      reveal: { ...deal, lamp: "#dfa054" },
      receipt: {
        lamp: "#dfad66",
        release: { mode: "none" },
        home,
        phases: [
          { kind: "stageOutlet", duration: 175, feedDuration: 240, feedSteps: 9, exposed: .30, clearance: 22 },
          { kind: "gripOutlet", duration: 100, grip: 60 },
          { kind: "retractOutlet", duration: 65 },
          { kind: "extractOutlet", duration: 235 },
          { kind: "release", duration: 46 },
        ],
      },
      fold: {
        lamp: "#e38b4f",
        release: { mode: "recycle", duration: 360 },
        home,
        phases: [
          { kind: "pickup", duration: 280, grip: 65 },
          { kind: "travel", duration: 282, easing: [0.25, 0.85, 0.35, 1], jointPath: true, lift: 10,
            approach: true, scaleTo: 1, scaleDuration: 165 },
          { kind: "feedRecycler", duration: 104 },
          { kind: "recycle", duration: 108 },
        ],
      },
      avatar: {
        background: true, lamp: "#e1bd73", release: { mode: "none" }, home,
        phases: [
          { kind: "pickup", duration: 250, stroke: 12, reach: 56, grip: 53 },
          { kind: "hold", duration: 60 },
          { kind: "extendTool", extension: 2, duration: 94 },
          { kind: "effect", callback: "onUndock" },
          { kind: "articulate", at: "windupJoints", duration: 260,
            timing: { shoulder: [.10, .97], elbow: [0, .80], wrist: [.26, 1], upper: [0, .77] } },
          { kind: "articulate", duration: 80, shake: .34 },
          { kind: "articulate", at: "throwJoints", duration: 235,
            timing: { shoulder: [0, .94], elbow: [.17, .98], wrist: [.43, .90], upper: [0, .68], lift: [.06, .52] },
            releaseAt: .645, callback: "onThrow", flightDuration: 950 },
          { kind: "brake", duration: 75, rebound: 2.1, syncJoints: true },
          { kind: "hold", until: "retrieveAfter" },
          { kind: "pickup", at: "retrieveAt", duration: 280, stroke: 10, reach: 65, grip: 60 },
          { kind: "preparePlacement", stroke: 12, duration: 180, lift: 8 },
          { kind: "placePayload", stroke: 12, duration: 90 },
          { kind: "hold", duration: 85 },
        ],
      },
      laser: {
        background: true, lamp: "#ff7953", release: { mode: "none" }, home,
        phases: [
          { kind: "travel", duration: 330, lift: 11, jointPath: true },
          { kind: "effect", callback: "onCharge", aperture: 1, duration: 580 },
          { kind: "effect", callback: "onFire", duration: 460 },
        ],
      },
      knock: {
        background: true, lamp: "#e1bd73", release: { mode: "none" }, home,
        phases: [
          { kind: "effect", aperture: 0 },
          { kind: "travel", at: "raisedAt", duration: 295, lift: 18, jointPath: true },
          { kind: "travel", duration: 105, lift: 1, easing: [.55, 0, .9, 1] },
          { kind: "effect", callback: "onStrike", duration: 48 },
          { kind: "travel", at: "raisedAt", duration: 135, lift: 17 },
          { kind: "travel", duration: 98, lift: 1, easing: [.55, 0, .9, 1] },
          { kind: "effect", callback: "onStrike", duration: 85 },
        ],
      },
      showHole: {
        background: true, lamp: "#e0b873",
        release: { mode: "place", duration: 95, easing: [.25, .15, .30, 1] }, home,
        phases: [
          { kind: "pickup", duration: 285, grip: 58 },
          { kind: "travel", at: "liftAt", duration: 112, lift: 11, jointPath: true },
          { kind: "rollPayload", duration: 200 },
          { kind: "travel", at: "source", duration: 135, lift: 2, jointPath: true },
          { kind: "release", duration: 69 },
        ],
      },
    },
    lab: {
      shakeCards: {
        background: true, lamp: "#c4a263", release: { mode: "none" }, home,
        phases: [
          { kind: "travel", duration: 290, lift: 6, jointPath: true },
          { kind: "effect", aperture: .24, callback: "onShake", duration: 295 },
        ],
      },
      sprayWater: {
        background: true, lamp: "#7dbdc4", release: { mode: "none" }, home,
        phases: [
          { kind: "travel", duration: 325, lift: 11, jointPath: true },
          { kind: "effect", aperture: .85, callback: "onSpray", duration: 490 },
        ],
      },
    },
    // A caller can register this example with the same generic controller and supply a payload.
    giftExample: {
      lamp: "#e8ae59",
      releaseLamp: "#cf9bc3",
      release: { mode: "drop", duration: 270, arcHeight: 14, easing: [0.25, 0.45, 0.45, 1] },
      home: { duration: 500, easing: [0.4, 0, 0.2, 1] },
      phases: [
        { kind: "pickup", duration: 220, dip: 3, hatch: true },
        { kind: "travel", duration: 450, easing: [0.25, 1, 0.35, 1], bend: 62, lift: 34, wristAngle: 0, shortOf: 18 },
        { kind: "hold", duration: 300, bob: 3 },
        { kind: "release" },
      ],
    },
  };
})();
