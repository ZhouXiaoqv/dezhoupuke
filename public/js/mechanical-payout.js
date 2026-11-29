// The visual inventory belongs to the table. Payouts reuse those chip objects
// and use the server's transfers only to route them and advance the balances.
const payoutEase = (() => {
  const curve = MechanicalArmMotion.easing([0.4, 0, 0.85, 0.2]);
  const steps = 512;
  const samples = Float64Array.from({ length: steps + 1 }, (_, index) => curve(index / steps));
  return progress => {
    const step = progress * steps;
    const index = Math.floor(step);
    return index === steps ? 1 : samples[index] + (samples[index + 1] - samples[index]) * (step - index);
  };
})();

function createMechanicalPayout(targets, sourcePiles, start, denominations) {
  const piles = sourcePiles.map(pile => ({ ...pile, chips: pile.chips.slice() }));
  const radius = pile => pile.x ** 2 + pile.y ** 2;
  const particles = piles.slice().sort((a, b) => radius(b) - radius(a)).flatMap(pile =>
    pile.chips.slice().reverse().map(chip => ({ chip, pile })));

  const accounts = targets.map(target => ({ target, counts: target.counts.slice(), particles: [], value: 0, landed: 0, hits: 0 }));
  function assign(particle, account) {
    particle.account = account;
    account.particles.push(particle);
    account.value += particle.chip.value;
  }

  for (const particle of particles) {
    const denomination = denominations.indexOf(particle.chip.value);
    const matches = accounts.filter(account => account.counts[denomination] > 0);
    if (!matches.length) continue;
    const account = matches.reduce((best, next) => next.counts[denomination] > best.counts[denomination] ? next : best);
    account.counts[denomination]--;
    assign(particle, account);
  }
  // A split payout can make change and leave an original chip unmatched.
  // Route those chips by relative share.
  for (const particle of particles) {
    if (particle.account) continue;
    const account = accounts.reduce((best, next) => next.value / next.target.amount < best.value / best.target.amount ? next : best);
    assign(particle, account);
  }
  for (const account of accounts) {
    if (account.particles.length) continue;
    const donor = accounts.find(other => other.particles.length > 1);
    if (!donor) continue;
    const particle = donor.particles.pop();
    donor.value -= particle.chip.value;
    assign(particle, account);
  }

  const count = particles.length;
  const minGap = 15 - 8 * Math.min(1, Math.max(0, (count - 15) / 60));
  const gaps = Array.from({ length: Math.max(0, count - 1) }, (_, index) => {
    const progress = index / Math.max(1, count - 2);
    return minGap + (52 - minGap) * (1 - progress) ** (count < 18 ? 2 : 1.35);
  });
  const warmup = gaps.map((gap, index) => gap * Math.exp(-index / 5));
  const warmupMs = warmup.reduce((sum, gap) => sum + gap, 0);
  const tailMs = gaps.reduce((sum, gap, index) => sum + gap - warmup[index], 0);
  // Preserve the first few beats, then pack large pots into a progressively denser stream.
  const pace = Math.min(1, (2900 - warmupMs) / Math.max(1, tailMs));
  const launchSpan = warmupMs + tailMs * pace;
  let launch = start;
  for (const [index, particle] of particles.entries()) {
    const { account, chip } = particle;
    const progress = index / Math.max(1, count - 1);
    // Shorten later flights without letting them land ahead of earlier ones.
    const duration = 500 - Math.min(138, (count - 1) * 5) * (launch - start) / Math.max(1, launchSpan);
    particle.launch = launch;
    particle.arrival = launch + duration;
    particle.scatterTime = 86 - 38 * progress;
    const theta = Math.random() * Math.PI * 2;
    const reach = 14 + Math.random() * 27;
    particle.scatterX = Math.cos(theta) * reach;
    particle.scatterY = Math.sin(theta) * reach * .57 - 11;
    particle.curve = (Math.random() < .5 ? -1 : 1) * (24 + Math.random() * 68);
    if (index < gaps.length) launch += warmup[index] + (gaps[index] - warmup[index]) * pace;

    account.landed += chip.value;
    particle.final = ++account.hits === account.particles.length;
    const amount = account.target.amount;
    const share = amount * account.landed / account.value;
    particle.credit = particle.final ? amount : Math.max(0, Math.min(Math.ceil(amount) - 1, Math.ceil(share - 1e-9)));
  }

  function flightPath(flight, dx, dy) {
    if (flight.path?.dx === dx && flight.path.dy === dy) return flight.path;
    const bend = flight.curve / Math.max(1, Math.hypot(dx, dy));
    const x1 = dx * .16 - dy * bend, y1 = dy * .16 + dx * bend;
    const x2 = dx * .76 - dy * bend * .32, y2 = dy * .76 + dx * bend * .32;
    // Cubic Bézier coefficients relative to the lifted chip, reused until its destination moves.
    return flight.path = { dx, dy, ax: 3 * x1, ay: 3 * y1, bx: 3 * (x2 - 2 * x1), by: 3 * (y2 - 2 * y1),
      cx: dx + 3 * (x1 - x2), cy: dy + 3 * (y1 - y2) };
  }

  let launched = 0, arrived = 0;
  function draw(now, { origin, targetAt, drawChip, arrive, hit }) {
    while (launched < count && particles[launched].launch <= now) particles[launched++].pile.chips.pop();
    const impacts = new Map();
    while (arrived < launched && particles[arrived].arrival <= now) {
      const { account, credit, final, arrival } = particles[arrived++];
      hit?.(account.target, arrived / count, final, now - arrival);
      const previous = impacts.get(account.target);
      impacts.set(account.target, { credit, final, hits: (previous?.hits ?? 0) + 1 });
    }
    for (const account of accounts) account.anchor = targetAt(account.target) || origin;
    for (let index = arrived; index < launched; index++) {
      const flight = particles[index];
      const { chip, account, curve, scatterTime, scatterX, scatterY } = flight;
      const elapsed = now - flight.launch;
      const fromX = origin.x + chip.x, fromY = origin.y + chip.y;
      if (elapsed < scatterTime) {
        const burst = elapsed / scatterTime;
        const t = 1 - (1 - burst) ** 2;
        drawChip({ x: fromX + scatterX * t, y: fromY + scatterY * t - 7 * Math.sin(Math.PI * burst) },
          chip.value, chip.angle + burst * .15, chip.scale);
        continue;
      }
      const progress = (elapsed - scatterTime) / (flight.arrival - flight.launch - scatterTime);
      const t = payoutEase(progress);
      const x = fromX + scatterX, y = fromY + scatterY;
      const path = flightPath(flight, account.anchor.x - x, account.anchor.y - y);
      drawChip({ x: x + t * (path.ax + t * (path.bx + t * path.cx)), y: y + t * (path.ay + t * (path.by + t * path.cy)) }, chip.value,
        chip.angle + .15 + progress * Math.sign(curve) * .57, chip.scale);
    }
    for (const [target, impact] of impacts) arrive(target, impact);
    return arrived < count;
  }

  return { draw, count, piles, get remaining() { return count - launched; } };
}
