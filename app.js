"use strict";

const byId = id => document.getElementById(id);
const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const mix = (start, end, weight) => start + (end - start) * weight;

function setPressed(buttons, selected) {
  buttons.forEach(button => button.setAttribute("aria-pressed", String(button === selected)));
}

function hash(x, y, seed = 0) {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 61.4) * 43758.5453;
  return value - Math.floor(value);
}

function noise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const tx = x - ix, ty = y - iy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  return mix(mix(hash(ix, iy, seed), hash(ix + 1, iy, seed), sx), mix(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), sx), sy);
}

function insidePatch(x, y, left, top, width, height, seed) {
  const edge = (noise(x * 27, y * 27, seed) - 0.5) * 0.18;
  const horizontal = Math.abs((x - left) / width + (y - top) / height * 0.23);
  const vertical = Math.abs((y - top) / height - (x - left) / width * 0.14);
  return Math.max(horizontal, vertical) + edge < 1;
}

function setupSatellite() {
  const canvas = byId("satellite-canvas");
  const context = canvas.getContext("2d");
  const viewport = byId("scene-viewport");
  const divider = byId("scene-split");
  const buttons = [...document.querySelectorAll("[data-scene]")];
  const issues = [...document.querySelectorAll("[data-scene-issue]")];
  const width = 420, height = 198;
  const scenes = [document.createElement("canvas"), document.createElement("canvas")];
  scenes.forEach(scene => { scene.width = width; scene.height = height; });
  const terrain = Array.from({ length: width * height }, (_, index) => {
    const ix = index % width, iy = Math.floor(index / width);
    const x = ix / width, y = iy / height;
    const broad = noise(x * 8, y * 6, 2);
    const mottled = noise(x * 36 + broad, y * 28, 4);
    const texture = broad * 0.88 + mottled * 0.48 + noise(x * 104, y * 95, 8) * 0.29 + hash(ix, iy) * 0.16;
    const river = 0.24 + 0.085 * Math.sin(y * 8 - 0.9) + 0.032 * Math.sin(y * 17);
    const branch = 0.38 + (y - 0.31) * 0.37 + 0.028 * Math.sin(y * 19 + 2);
    const water = Math.abs(x - river) < (0.010 + 0.005 * Math.sin(y * 6 + 1)) || (y < 0.42 && Math.abs(x - branch) < 0.0055);
    const old = insidePatch(x, y, 0.89, 0.88, 0.106, 0.13, 2) || insidePatch(x, y, 0.08, 0.22, 0.068, 0.17, 3);
    const loss = insidePatch(x, y, 0.64, 0.46, 0.127, 0.19, 7) || insidePatch(x, y, 0.82, 0.43, 0.041, 0.056, 3) || insidePatch(x, y, 0.84, 0.55, 0.02, 0.04, 4);
    const track = x > 0.48 && x < 0.95 && Math.abs(y - (0.66 - x * 0.12)) < 0.006;
    const cloudShape = 1 - ((x - 0.49) / 0.20) ** 2 - ((y - 0.23) / 0.17) ** 2 + (mottled - 0.5) * 1.05;
    return { water, old, loss, track, texture, cloud: clamp(cloudShape * 0.8) };
  });
  let mode = "rgb";
  let compareMode = "rgb";
  let issue = "clear";

  function reflectance(pixel, after) {
    const shade = (pixel.texture - 0.72) * 0.16;
    if (pixel.water) return [0.039 + shade / 5, 0.037 + shade / 5, 0.026 + shade / 5, 0.026 + shade / 5, 0.021];
    if (pixel.old || (after && (pixel.loss || pixel.track))) return [0.109 + shade, 0.163 + shade, 0.208 + shade, 0.31 + shade, 0.26 + shade];
    return [0.037 + shade / 3, 0.093 + shade, 0.052 + shade / 2, 0.54 + shade * 1.9, 0.122 + shade];
  }

  function displayShade(bands) {
    if (mode === "nir") return clamp(24 + bands[3] * 280, 0, 255);
    const visible = 0.21 * bands[2] + 0.72 * bands[1] + 0.07 * bands[0];
    return clamp(27 + visible * 920, 0, 255);
  }

  function rebuild() {
    const buffers = scenes.map(scene => scene.getContext("2d").createImageData(width, height));
    const changeView = mode === "nbr";
    const cloud = issue === "cloud", shift = issue === "shift";
    for (let index = 0; index < terrain.length; index++) {
      const x = index % width;
      const afterPixel = shift ? terrain[index - Math.min(3, x)] : terrain[index];
      const beforeBands = reflectance(terrain[index], false);
      const afterBands = reflectance(afterPixel, true).map(band => cloud ? mix(band, 0.75, afterPixel.cloud) : band);
      const nbr = bands => (bands[3] - bands[4]) / (bands[3] + bands[4]);
      const difference = clamp((nbr(beforeBands) - nbr(afterBands)) * 1.28);
      const shades = changeView ? [mix(30, 246, difference), 0] : [displayShade(beforeBands), displayShade(afterBands)];
      buffers.forEach((buffer, date) => buffer.data.set([shades[date], shades[date], shades[date], 255], index * 4));
    }
    buffers.forEach((buffer, index) => scenes[index].getContext("2d").putImageData(buffer, 0, 0));
    const changeNotes = {
      clear: "The bright area on the right is a clearing. This example map lights up where the readings suggest a loss of vegetation.",
      cloud: "A pale blob appears near the top. The cloud changes the light reaching the sensor, even where trees are still there.",
      shift: "A bright line appears along the river. The later image slid sideways, so some river pixels are being compared with land pixels.",
    };
    byId("scene-note").textContent = changeView ? changeNotes[issue] : mode === "nir"
      ? "Leafy trees reflect more near-infrared light in this example, so the forest looks brighter than the clearing."
      : "Drag the divider over the pale clearing on the right. Compare that exact spot in 2015 and 2020.";
    canvas.setAttribute("aria-label", changeView ? `Example difference map. ${changeNotes[issue]}` : "Example before and after images. A broad clearing appears to the right of the river in the later image.");
    repaint();
  }

  function repaint() {
    const isChange = mode === "nbr";
    const percent = Number(divider.value);
    const edge = Math.round(canvas.width * percent / 100);
    context.imageSmoothingEnabled = false;
    context.drawImage(scenes[isChange ? 0 : 1], 0, 0, canvas.width, canvas.height);
    if (!isChange && edge > 0) {
      context.save();
      context.beginPath();
      context.rect(0, 0, edge, canvas.height);
      context.clip();
      context.drawImage(scenes[0], 0, 0, canvas.width, canvas.height);
      context.restore();
    }
    byId("scene-divider").hidden = isChange || percent === 0 || percent === 100;
    byId("scene-divider").style.left = `${percent}%`;
    byId("split-readout").value = `${percent}%`;
    divider.disabled = isChange;
    byId("scene-swipe-controls").hidden = isChange;
    viewport.querySelector(".map-before").hidden = !isChange && percent < 16;
    viewport.querySelector(".map-before").textContent = isChange ? "Difference map" : "Before · 2015";
    viewport.querySelector(".map-after").hidden = isChange || percent > 84;
  }

  buttons.forEach(button => button.addEventListener("click", () => {
    mode = button.dataset.scene;
    compareMode = mode;
    setPressed(buttons, button);
    rebuild();
  }));
  divider.addEventListener("input", repaint);
  issues.forEach(button => button.addEventListener("click", () => {
    issue = button.dataset.sceneIssue;
    setPressed(issues, button);
    rebuild();
  }));
  const moveDivider = event => {
    const bounds = viewport.getBoundingClientRect();
    divider.value = Math.round(clamp((event.clientX - bounds.left) / bounds.width) * 100);
    repaint();
  };
  viewport.addEventListener("pointerdown", event => {
    if (mode === "nbr" || event.button !== 0) return;
    viewport.setPointerCapture(event.pointerId);
    moveDivider(event);
  });
  viewport.addEventListener("pointermove", event => {
    if (viewport.hasPointerCapture(event.pointerId)) moveDivider(event);
  });
  rebuild();
  setupPixelView(scenes[0]);

  return step => {
    if (step !== 2 && step !== 3) return;
    const nextMode = step === 3 ? "nbr" : compareMode;
    const nextIssue = step === 3 ? issue : "clear";
    setPressed(issues, issues.find(button => button.dataset.sceneIssue === nextIssue));
    if (mode === nextMode && issue === nextIssue) return;
    mode = nextMode;
    issue = nextIssue;
    rebuild();
  };
}

function setupPixelView(scene) {
  const canvas = byId("pixel-canvas");
  const context = canvas.getContext("2d");
  const toggle = byId("pixel-grid-toggle");
  const original = document.createElement("canvas");
  const tiny = document.createElement("canvas");
  original.width = canvas.width;
  original.height = canvas.height;
  tiny.width = 15;
  tiny.height = 9;
  const sourceWidth = Math.round(scene.width * 0.74);
  const sourceHeight = Math.round(sourceWidth * tiny.height / tiny.width);
  original.getContext("2d").drawImage(scene, 0, 0, sourceWidth, sourceHeight, 0, 0, original.width, original.height);
  tiny.getContext("2d").drawImage(original, 0, 0, tiny.width, tiny.height);
  let showGrid = false;

  function draw() {
    context.imageSmoothingEnabled = !showGrid;
    context.drawImage(showGrid ? tiny : original, 0, 0, canvas.width, canvas.height);
    toggle.setAttribute("aria-pressed", String(showGrid));
    toggle.textContent = showGrid ? "Hide pixel grid" : "Show pixel grid";
    const caption = showGrid ? "The outlined square is one pixel. This example uses a coarse grid so you can see each square." : "Example image of a river and nearby land.";
    canvas.setAttribute("aria-label", caption);
    byId("pixel-caption").textContent = caption;
    if (!showGrid) return;
    const size = canvas.width / tiny.width;
    context.strokeStyle = "#ffffff48";
    context.lineWidth = 1;
    context.beginPath();
    for (let column = 1; column < tiny.width; column++) { context.moveTo(column * size, 0); context.lineTo(column * size, canvas.height); }
    for (let row = 1; row < tiny.height; row++) { context.moveTo(0, row * size); context.lineTo(canvas.width, row * size); }
    context.stroke();
    context.strokeStyle = "#fff";
    context.lineWidth = 3;
    context.strokeRect(size * 7, size * 4, size, size);
  }

  toggle.addEventListener("click", () => { showGrid = !showGrid; draw(); });
  draw();
}

function setupSatelliteGuide(showScene) {
  const steps = [
    ["What does a satellite see?", "A satellite travels around Earth. Its <strong>sensor</strong> is a tool that measures light bouncing off the ground. <strong>Landsat</strong> is a program that takes pictures of the same places over time."],
    ["What is a band?", "A <strong>band</strong> is one kind of light the sensor measures. Think of it as an image made using just that kind of light."],
    ["What changed at the same spot?", "Look at the same patch of ground on two dates. In this example, part of the forest becomes a clearing."],
    ["Can the picture fool us?", "Clouds can hide the ground. If an image shifts, the same square in each image can point to two different places."],
    ["Where do the answers come from?", "<strong>Hansen</strong> is a separate map of where trees were lost. We use it to give each spot we study a <strong>label</strong>, or an answer the model can learn from."],
  ];
  const back = byId("satellite-back"), next = byId("satellite-next"), finish = byId("satellite-finish");
  const parts = [...document.querySelectorAll("[data-satellite-steps]")];
  let step = 0;

  function render() {
    const [title, takeaway] = steps[step];
    byId("satellite-step-title").textContent = title;
    byId("satellite-takeaway").innerHTML = takeaway;
    byId("satellite-counter").textContent = `Step ${step + 1} of ${steps.length}`;
    byId("satellite-progress").value = step + 1;
    parts.forEach(part => { part.hidden = !part.dataset.satelliteSteps.split(" ").includes(String(step)); });
    back.disabled = step === 0;
    const last = step === steps.length - 1;
    const focusForward = document.activeElement === next || document.activeElement === finish;
    next.hidden = last;
    finish.hidden = !last;
    if (focusForward) (last ? finish : next).focus({ preventScroll: true });
    else if (step === 0 && document.activeElement === back) next.focus({ preventScroll: true });
    showScene(step);
  }

  back.addEventListener("click", () => { step--; render(); });
  next.addEventListener("click", () => { step++; render(); });
  render();
}

function setupSpectral() {
  const bands = [
    ["Red light", 0.05, 0.21, "Our eyes can see red light. Leaves absorb much of it, so bare ground can reflect more red than tree tops."],
    ["Near infrared", 0.54, 0.31, "Near infrared (NIR) is invisible to us. Leafy trees often reflect a lot of it, so a drop can help us spot a clearing."],
    ["Shortwave infrared", 0.12, 0.26, "Shortwave infrared (SWIR) is also invisible to us. Water in leaves absorbs some of it, so it can help us compare moist vegetation and drier ground."],
  ];
  const container = byId("band-options");
  const buttons = bands.map(([name], index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.addEventListener("click", () => show(index));
    container.append(button);
    return button;
  });

  function show(index) {
    const [, forest, clearing, note] = bands[index];
    const row = (label, value) => `<div class="band-row"><span>${label}</span><span class="band-track" aria-hidden="true"><i style="width:${value * 100}%"></i></span><b>${Math.round(value * 100)}%</b></div>`;
    setPressed(buttons, buttons[index]);
    byId("band-readout").innerHTML = `<p>${note}</p><div class="band-bars" aria-label="Example share of light reflected">${row("Tree tops", forest)}${row("Clearing", clearing)}</div><p class="mini-note">Example values. Longer bars mean more light bounced back.</p>`;
  }

  show(0);
}

function setupLabels() {
  const pixels = [
    { name: "Clearing", canopy: 64, year: 2018, valid: true },
    { name: "Standing forest", canopy: 46, year: null, valid: true },
    { name: "Few trees", canopy: 21, year: 2019, valid: true },
    { name: "River", canopy: 0, year: null, valid: false, reason: "Water is outside the forest area we're studying." },
  ];
  let selected = 0;
  const cutoff = byId("canopy-cutoff");
  const buttons = pixels.map((pixel, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = pixel.name;
    button.addEventListener("click", () => { selected = index; update(); });
    byId("label-pixels").append(button);
    return button;
  });

  function update() {
    const minimum = Number(cutoff.value);
    byId("canopy-readout").value = `${minimum}%`;
    setPressed(buttons, buttons[selected]);
    pixels.forEach((pixel, index) => {
      const eligible = pixel.valid && pixel.canopy >= minimum;
      const inPeriod = pixel.year >= 2016 && pixel.year <= 2020;
      const label = eligible ? String(Number(inPeriod)) : "ignore";
      const button = buttons[index];
      button.dataset.label = label;
      if (index !== selected) return;
      const status = { 1: "Label 1 · Loss", 0: "Label 0 · No loss reported", ignore: "Skip this spot" }[label];
      const reason = pixel.reason ?? (pixel.canopy < minimum ? `Trees covered ${pixel.canopy}% of this spot in 2000. That's below the ${minimum}% cutoff for this example.` : inPeriod ? `Hansen reports tree loss here in ${pixel.year}, inside our 2016–2020 window.` : "The spot qualifies as forest in this example. Hansen shows no loss here in this time window.");
      byId("label-readout").innerHTML = `<strong>${status}</strong><p>${reason}</p>`;
    });
  }

  cutoff.addEventListener("input", update);
  update();
}

function matrix(width, height, fn) {
  return Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => fn(x, y)));
}

function mapCells(field, fn) {
  return field.map((row, y) => row.map((value, x) => fn(value, x, y)));
}

function getCell(field, x, y) {
  return field[clamp(y, 0, field.length - 1)][clamp(x, 0, field[0].length - 1)];
}

function neighborhood(field, weights, dilation = 1) {
  return mapCells(field, (_, x, y) => weights.reduce((total, weight, index) => {
    const dx = (index % 3 - 1) * dilation;
    const dy = (Math.floor(index / 3) - 1) * dilation;
    return total + getCell(field, x + dx, y + dy) * weight;
  }, 0));
}

function maxPool(field) {
  return matrix(field[0].length / 2, field.length / 2, (x, y) => Math.max(...[0, 1, 2, 3].map(index => getCell(field, 2 * x + index % 2, 2 * y + Math.floor(index / 2)))));
}

function upsample(field) {
  return matrix(field[0].length * 2, field.length * 2, (x, y) => field[Math.floor(y / 2)][Math.floor(x / 2)]);
}

const toy = (() => {
  const before = matrix(12, 8, (x, y) => clamp(0.54 + noise(x * 0.32, y * 0.32, 4) * 0.30 - (x === 1 || x === 2 && y > 4 ? 0.45 : 0)));
  const after = mapCells(before, (value, x, y) => clamp(value - (x >= 6 && x <= 9 && y >= 2 && y <= 5 ? 0.50 : 0) - (x === 10 && y === 2 ? 0.39 : 0) + (hash(x, y, 2) - 0.5) * 0.10));
  const encode = field => mapCells(neighborhood(field, [0, 0.12, 0, 0.12, 0.52, 0.12, 0, 0.12, 0]), value => Math.max(0, value));
  const beforeFeatures = encode(before), afterFeatures = encode(after);
  const delta = mapCells(beforeFeatures, (value, x, y) => clamp(Math.abs(value - afterFeatures[y][x]) * 2.1));
  const edge = mapCells(neighborhood(delta, [0, -0.25, 0, -0.25, 1, -0.25, 0, -0.25, 0]), value => clamp(Math.abs(value) * 3.2));
  const texture = mapCells(delta, (value, x, y) => clamp(value * 0.31 + hash(x, y, 7) * 0.37));
  const maps = [delta, edge, texture];
  const channelWeights = [0.84, 0.67, 0.28];
  const channelMaps = maps.map((field, index) => mapCells(field, value => value * channelWeights[index]));
  const spatial = mapCells(neighborhood(channelMaps[0], Array(9).fill(1 / 9)), (value, x, y) => clamp(0.24 + value * 0.63 + channelMaps[1][y][x] * 0.24));
  const refined = channelMaps.map(field => mapCells(field, (value, x, y) => value * spatial[y][x]));
  const pooled = maxPool(delta);
  const coarse = upsample(pooled);
  const decoded = mapCells(delta, (value, x, y) => 0.72 * value + 0.28 * coarse[y][x]);
  const probability = mapCells(decoded, value => 1 / (1 + Math.exp(-(value * 8 - 4))));
  const classProbability = mapCells(after, value => 1 / (1 + Math.exp(-(value * 8 - 4))));
  const sar = mapCells(after, (value, x, y) => clamp(value * 0.62 + hash(x, y, 9) * 0.32));
  const sarBefore = mapCells(before, (value, x, y) => clamp(value * 0.62 + hash(x, y, 10) * 0.32));
  const encodedSarBefore = encode(sarBefore);
  const sarDelta = mapCells(encode(sar), (value, x, y) => clamp(1.9 * Math.abs(value - encodedSarBefore[y][x])));
  function displayRange(field, dilation) { return neighborhood(field, Array(9).fill(1 / 9), dilation); }
  return { before, after, beforeFeatures, afterFeatures, delta, edge, texture, maps, channelWeights, channelMaps, spatial, refined, pooled, decoded, probability, classProbability, sar, sarBefore, sarDelta, encode, displayRange };
})();

const palettes = {
  optical: [[27, 29, 34], [231, 233, 237]],
  feature: [[25, 33, 45], [211, 222, 237]],
  heat: [[25, 34, 48], [236, 241, 249]],
  radar: [[30, 32, 37], [219, 221, 224]],
};

function displayFields(container, fields) {
  container.replaceChildren(...fields.map(([title, field, palette = "feature"]) => {
    const figure = document.createElement("figure");
    const canvas = document.createElement("canvas");
    const caption = document.createElement("figcaption");
    caption.textContent = title;
    const width = field[0].length, height = field.length;
    canvas.width = width;
    canvas.height = height;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", `${title}, ${width} by ${height} example values. Lighter cells indicate higher values.`);
    const context = canvas.getContext("2d");
    const [low, high] = palettes[palette];
    const data = context.createImageData(width, height);
    field.forEach((row, y) => row.forEach((value, x) => {
      data.data.set([...low.map((channel, index) => mix(channel, high[index], clamp(value))), 255], (y * width + x) * 4);
    }));
    context.putImageData(data, 0, 0);
    figure.append(canvas, caption);
    return figure;
  }));
}

const before = ["Before · NIR", toy.before, "optical"];
const after = ["After · NIR", toy.after, "optical"];
const earlyFeatures = ["Earlier features", toy.beforeFeatures];
const lateFeatures = ["Later features", toy.afterFeatures];
const difference = ["|Before − after|", toy.delta, "heat"];
const coarseField = ["2 × 2 max pool", toy.pooled];
const localField = ["Dilation 1", toy.displayRange(toy.delta, 1), "heat"];
const broadField = ["Dilation 2", toy.displayRange(toy.delta, 2), "heat"];
const rawChange = ["Input channel", toy.delta];
const channelChange = ["After channel weight", toy.channelMaps[0]];
const spatialChange = ["After spatial weight", toy.refined[0], "heat"];
const singlePool = maxPool(toy.afterFeatures);
const singleUp = upsample(singlePool);

const stageViews = {
  before: [[before], "An example NIR band from the earlier image. The full model receives all six bands."],
  after: [[after], "An example NIR band from the later image. The rectangular clearing lowers NIR response."],
  pair: [[before, after], "The same grid is observed twice. One of six channels per date is shown."],
  stack: [[before, after], "These two maps occupy separate positions along the stacked channel axis. Pixel dimensions stay fixed."],
  encode: [[after, lateFeatures], "A fixed 3 × 3 filter and ReLU produce one example feature map. Training would learn many filters."],
  "encoded-before": [[before, earlyFeatures], "This date uses the same illustrative filter as the after branch."],
  "encoded-after": [[after, lateFeatures], "This date uses the same illustrative filter as the before branch."],
  pool: [[difference, coarseField, ["Second pooling", maxPool(toy.pooled)]], "Pooling summarizes each 2 × 2 window. Halving height and width leaves one quarter as many cells."],
  "single-pool": [[lateFeatures, ["2 × 2 max pool", singlePool], ["Second pooling", maxPool(singlePool)]], "Pooling compresses the single-date activations. Halving height and width leaves one quarter as many cells."],
  cbam: [[rawChange, channelChange, spatialChange], "One feature channel at three successive steps. The lab below exposes the example weights."],
  decode: [[coarseField, difference, ["Refined grid", toy.decoded]], "A nearest-neighbor upsample is blended with the high-resolution skip. Real decoders learn the blend."],
  "single-decode": [[["Coarse feature", singlePool], lateFeatures, ["Refined grid", mapCells(toy.afterFeatures, (value, x, y) => mix(value, singleUp[y][x], 0.28))]], "Upsampling restores the grid size. The skip contributes finer detail from the same date."],
  output: [[["Sigmoid scores", toy.probability, "heat"], ["Mask at 0.50", mapCells(toy.probability, value => Number(value >= 0.5)), "optical"]], "A toy logit of 8 × feature − 4 feeds sigmoid. Thresholding selects the positive class."],
  "class-mask": [[["Tree-cover scores", toy.classProbability], ["Mask at 0.50", mapCells(toy.classProbability, value => Number(value >= 0.5)), "optical"]], "A single-date example maps the observed tree-cover class."],
  multiscale: [[difference, localField, broadField], "The two example filters sample neighborhoods with different spacing. Real ASPP learns filters across multiple branches."],
  gate: [[rawChange, ["Example gate weights", toy.spatial, "heat"], ["Gated skip", mapCells(toy.delta, (value, x, y) => value * toy.spatial[y][x])]], "Multiply each location in the skip by an example gate weight. Learned gates depend on decoder and encoder features."],
  nested: [[coarseField, difference, ["Merged fine grid", toy.decoded]], "Coarse context and fine detail feed a new map. The full diagram shows how several merges connect."],
  channel: [[["Decoder level A", toy.delta], ["Decoder level B", toy.edge], ["Weighted example", toy.channelMaps[0], "heat"]], "Example channel weighting illustrates the role of attention across decoder levels."],
  "learned-fusion": [[earlyFeatures, lateFeatures, difference], "The third map illustrates feature differences. ChangeFormer learns each scale’s comparison from the ordered date features."],
  sar: [[["Earlier radar", toy.sarBefore, "radar"], ["Later radar", toy.sar, "radar"]], "Synthetic backscatter illustrates a second source of evidence aligned to the optical grid."],
  "encoded-sar": [[["Earlier radar features", toy.encode(toy.sarBefore), "radar"], ["Later radar features", toy.encode(toy.sar), "radar"]], "The same example filter is applied to each radar observation."],
  "sensor-fusion": [[difference, ["Radar feature difference", toy.sarDelta, "radar"], ["Example sensor blend", mapCells(toy.delta, (value, x, y) => mix(value, toy.sarDelta[y][x], 0.45)), "heat"]], "Two date comparisons feed a sensor fusion step. A trained fusion layer would learn how to combine them."],
};

function setupModels() {
  const select = byId("model-select");
  const panel = byId("model-panel");
  const diagramSection = byId("diagram-section");
  const diagram = byId("diagram");
  const levels = byId("diagram-levels");
  const nodes = byId("diagram-nodes");
  const viewport = byId("diagram-viewport");
  const edges = byId("diagram-edges");
  const back = byId("step-back"), next = byId("step-next"), play = byId("step-play");
  const visuals = byId("stage-visuals"), caption = byId("stage-caption");
  const modelLink = byId("model-paper");
  const progress = byId("model-progress");
  const glyph = byId("stage-glyph");
  const viewButtons = [...document.querySelectorAll("[data-model-view]")];
  const fusionRules = [
    { title: "Absolute difference", label: "Difference", fields: [difference], text: "C channels. The absolute difference keeps magnitude and drops direction." },
    { title: "Ordered concatenation", label: "Concatenate", fields: [earlyFeatures, lateFeatures], text: "2C channels. Keep the earlier channels first and the later channels second." },
    { title: "Combined fusion", label: "Combined", fields: [earlyFeatures, lateFeatures, difference], text: "3C channels. Preserve both dates and add their difference." },
  ];
  let model, step, buttons, positions;
  let timer = 0;
  let fusionRule = 2;
  const groups = new Map();
  modelCatalog.forEach(item => {
    if (!groups.has(item.group)) {
      const group = document.createElement("optgroup");
      group.label = item.group;
      select.append(group);
      groups.set(item.group, group);
    }
    groups.get(item.group).append(new Option(item.name, item.id));
  });
  const requestedModel = new URLSearchParams(window.location.search).get("model");
  select.value = modelCatalog.some(item => item.id === requestedModel) ? requestedModel : "siamese-cbam";

  function drawEdges() {
    if (!model || !diagram.clientWidth) return;
    const bounds = diagram.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    edges.width = Math.round(bounds.width * scale);
    edges.height = Math.round(bounds.height * scale);
    const context = edges.getContext("2d");
    context.scale(scale, scale);
    const rectangles = buttons.map(button => {
      const rect = button.getBoundingClientRect();
      return { left: rect.left - bounds.left, right: rect.right - bounds.left, top: rect.top - bounds.top, bottom: rect.bottom - bounds.top, x: (rect.left + rect.right) / 2 - bounds.left, y: (rect.top + rect.bottom) / 2 - bounds.top };
    });
    const selected = model.blocks[step].id;
    const connections = model.edges.slice().sort((a, b) => Number(a.includes(selected)) - Number(b.includes(selected)));
    const skipConnections = model.edges.filter(edge => edge[2] === "skip");
    for (const [source, target, type] of connections) {
      const a = rectangles[positions.get(source)], b = rectangles[positions.get(target)];
      const skip = type === "skip";
      const active = selected === target || selected === source;
      const color = skip ? (active ? "#344b6a" : "#6a778a") : (active ? "#273a53" : "#586373");
      context.strokeStyle = color;
      context.lineWidth = active ? 2.25 : 1.25;
      context.setLineDash(skip ? [4, 4] : []);
      context.beginPath();
      let tipX, tipY, angle;
      if (skip) {
        const entry = skipConnections.filter(edge => edge[1] === target);
        const exit = skipConnections.filter(edge => edge[0] === source);
        const ax = a.x + 13 * (exit.findIndex(edge => edge[1] === target) - (exit.length - 1) / 2);
        const bx = b.x + 13 * (entry.findIndex(edge => edge[0] === source) - (entry.length - 1) / 2);
        const fromRow = model.blocks[positions.get(source)].row;
        const toRow = model.blocks[positions.get(target)].row;
        const useTop = fromRow === toRow && (fromRow === 0 || model.resolutionRows);
        const from = useTop ? a.top - 2 : a.bottom + 3, to = useTop ? b.top - 3 : b.bottom + 4;
        const lane = useTop ? Math.min(from, to) - (fromRow === 0 ? 7 + Math.min(17, (b.x - a.x) / 34) : 7) : Math.min(bounds.height - 10, Math.max(from, to) + 12);
        context.moveTo(ax, from);
        context.bezierCurveTo(ax, lane, ax + 10, lane, ax + 20, lane);
        context.lineTo(bx - 20, lane);
        context.bezierCurveTo(bx - 10, lane, bx, lane, bx, to);
        [tipX, tipY, angle] = [bx, to, useTop ? Math.PI / 2 : -Math.PI / 2];
      } else if (Math.abs(b.x - a.x) < 10) {
        const down = a.y < b.y;
        const from = down ? a.bottom + 2 : a.top - 2, to = down ? b.top - 4 : b.bottom + 4;
        context.moveTo(a.x, from);
        context.lineTo(b.x, to);
        [tipX, tipY, angle] = [b.x, to, down ? Math.PI / 2 : -Math.PI / 2];
      } else {
        const center = (a.right + b.left) / 2;
        context.moveTo(a.right, a.y);
        context.bezierCurveTo(center, a.y, center, b.y, b.left - 4, b.y);
        [tipX, tipY, angle] = [b.left - 4, b.y, 0];
      }
      context.stroke();
      const length = active ? 7 : 5;
      context.setLineDash([]);
      context.fillStyle = color;
      context.beginPath();
      context.moveTo(tipX, tipY);
      context.lineTo(tipX - length * Math.cos(angle - 0.52), tipY - length * Math.sin(angle - 0.52));
      context.lineTo(tipX - length * Math.cos(angle + 0.52), tipY - length * Math.sin(angle + 0.52));
      context.fill();
    }
  }

  function renderFusion() {
    const controls = document.createElement("div");
    controls.className = "segments stage-tools";
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", "Temporal fusion operation");
    const options = fusionRules.map((rule, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = rule.label;
      button.setAttribute("aria-label", rule.title);
      button.addEventListener("click", () => { fusionRule = index; showRule(); });
      controls.append(button);
      return button;
    });
    visuals.before(controls);
    function showRule() {
      const rule = fusionRules[fusionRule];
      setPressed(options, options[fusionRule]);
      displayFields(visuals, rule.fields);
      caption.textContent = rule.text;
    }
    showRule();
  }

  function renderTokenAttention(view) {
    const windowed = view === "windows";
    const field = view === "transformer-before" ? toy.before : toy.after;
    const filtered = toy.displayRange(field, 1);
    const controls = document.createElement("div");
    controls.className = "segments stage-tools";
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", windowed ? "Attention window" : "Query token location");
    const options = (windowed ? ["Regular windows", "Shifted windows"] : ["Canopy query", "Clearing location"]).map((label, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => showOption(index));
      controls.append(button);
      return button;
    });
    visuals.before(controls);

    function showOption(index) {
      setPressed(options, options[index]);
      const [qx, qy] = windowed ? [4, 3] : index === 0 ? [3, 2] : [7, 3];
      const shift = index * 2;
      const sameWindow = (x, y) => Math.floor((x + shift) / 4) === Math.floor((qx + shift) / 4) && Math.floor((y + shift) / 4) === Math.floor((qy + shift) / 4);
      const embedding = (x, y) => [6 * (field[y][x] - 0.5), 4 * (filtered[y][x] - 0.5)];
      const [q1, q2] = embedding(qx, qy);
      const scores = mapCells(field, (_, x, y) => {
        if (windowed && !sameWindow(x, y)) return 0;
        const [k1, k2] = embedding(x, y);
        return Math.exp((q1 * k1 + q2 * k2) / Math.sqrt(2));
      });
      const sum = scores.flat().reduce((acc, value) => acc + value, 0);
      const weights = mapCells(scores, value => value / sum);
      const top = Math.max(...weights.flat());
      const query = mapCells(field, (value, x, y) => x === qx && y === qy ? 1 : 0.18 * value);
      const heat = mapCells(weights, weight => weight / top);
      displayFields(visuals, [[`Query · row ${qy + 1}, col ${qx + 1}`, query], ["Relative attention weights", heat, "heat"]]);
      caption.textContent = windowed
        ? "Shift the 4 × 4 partition and watch the same query gain access to different neighbors. The toy scores come from scaled dot products."
        : "Choose a query token. The toy example scores each key with a scaled dot product and normalizes the scores using softmax. Bright cells receive more weight.";
    }

    showOption(0);
  }

  function centerActiveLayer() {
    if (diagramSection.hidden) return;
    const viewRect = viewport.getBoundingClientRect();
    const rect = buttons[step].getBoundingClientRect();
    if (rect.left < viewRect.left || rect.right > viewRect.right) {
      viewport.scrollLeft += (rect.left + rect.right - viewRect.left - viewRect.right) / 2;
    }
  }

  function renderStep(index, pan = true) {
    step = index;
    const block = model.blocks[index];
    setPressed(buttons, buttons[index]);
    buttons.forEach((button, position) => { button.tabIndex = position === step ? 0 : -1; });
    byId("model-counter").textContent = `Step ${index + 1} of ${model.blocks.length}`;
    progress.value = index + 1;
    progress.max = model.blocks.length;
    panel.style.setProperty("--current-layer", layerTones[block.kind]);
    byId("stage-category").textContent = block.kind;
    byId("stage-title").textContent = block.title;
    byId("stage-takeaway").textContent = explainLayer(block);
    byId("stage-description").textContent = block.description;
    byId("stage-shape").textContent = block.shape;
    drawLayerGlyph(glyph, block, toy);
    visuals.parentElement.querySelector(".stage-tools")?.remove();
    if (block.view === "fusion") renderFusion();
    else if (block.view === "windows" || block.view.startsWith("transformer-")) renderTokenAttention(block.view);
    else {
      const [fields, note] = stageViews[block.view];
      displayFields(visuals, fields);
      caption.textContent = note;
    }
    back.disabled = index === 0;
    next.textContent = index === model.blocks.length - 1 ? "Start over" : "Next step";
    if (pan) centerActiveLayer();
    drawEdges();
  }

  function stop() {
    window.clearInterval(timer);
    timer = 0;
    play.textContent = "Play flow";
  }

  function selectModel() {
    stop();
    model = modelCatalog.find(item => item.id === select.value);
    byId("model-summary").textContent = model.description;
    modelLink.hidden = !model.paper;
    if (model.paper) modelLink.href = model.paper;
    else modelLink.removeAttribute("href");
    diagram.style.setProperty("--cols", Math.max(...model.blocks.map(block => block.column)) + 1);
    const rows = Math.max(...model.blocks.map(block => block.row)) + 1;
    diagram.style.setProperty("--rows", rows);
    diagram.classList.toggle("has-levels", Boolean(model.resolutionRows));
    levels.replaceChildren(...Array.from({ length: rows }, (_, row) => {
      const guide = document.createElement("div");
      if (model.resolutionRows) {
        const name = document.createElement("span");
        const shape = document.createElement("small");
        name.textContent = ["Full grid", "Half grid", "Quarter grid"][row];
        shape.textContent = ["H × W", "H/2 × W/2", "H/4 × W/4"][row];
        guide.append(name, shape);
      }
      return guide;
    }));
    byId("skip-key").hidden = !model.edges.some(edge => edge[2] === "skip");
    positions = new Map(model.blocks.map((block, index) => [block.id, index]));
    buttons = model.blocks.map((block, index) => {
      const button = document.createElement("button");
      const illustration = document.createElement("canvas");
      const title = document.createElement("span");
      const detail = document.createElement("small");
      button.type = "button";
      button.className = "graph-node";
      button.style.setProperty("--layer", layerTones[block.kind]);
      button.style.gridColumn = block.column + 1;
      button.style.gridRow = block.row + 1;
      illustration.className = "layer-glyph";
      illustration.setAttribute("aria-hidden", "true");
      drawLayerGlyph(illustration, block, toy);
      title.textContent = block.title;
      detail.textContent = block.tag.replace("same θ · ", "Shared · ");
      button.setAttribute("aria-label", `${block.title}, ${block.kind}, ${detail.textContent}`);
      button.append(illustration, title, detail);
      button.addEventListener("click", () => { stop(); renderStep(index); });
      return button;
    });
    nodes.replaceChildren(...buttons);
    viewport.scrollLeft = 0;
    renderStep(0, false);
  }

  function setView(view) {
    stop();
    panel.dataset.view = view;
    diagramSection.hidden = view === "step";
    setPressed(viewButtons, viewButtons.find(button => button.dataset.modelView === view));
    centerActiveLayer();
    drawEdges();
  }

  viewButtons.forEach(button => button.addEventListener("click", () => setView(button.dataset.modelView)));
  nodes.addEventListener("keydown", event => {
    const move = { ArrowLeft: step - 1, ArrowRight: step + 1, Home: 0, End: model.blocks.length - 1 }[event.key];
    if (move === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    stop();
    renderStep(clamp(move, 0, model.blocks.length - 1));
    buttons[step].focus({ preventScroll: true });
  });
  back.addEventListener("click", () => { stop(); renderStep(step - 1); });
  next.addEventListener("click", () => { stop(); renderStep((step + 1) % model.blocks.length); });
  play.addEventListener("click", () => {
    if (timer) { stop(); return; }
    if (step === model.blocks.length - 1) renderStep(0);
    play.textContent = "Pause flow";
    timer = window.setInterval(() => {
      renderStep(step + 1);
      if (step === model.blocks.length - 1) stop();
    }, 3600);
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  select.addEventListener("change", selectModel);
  new ResizeObserver(() => { centerActiveLayer(); drawEdges(); }).observe(diagram);
  selectModel();
  setView("step");
}

function setupConvolution() {
  const values = [1, 1, 1, 4, 5, 1, 2, 2, 5, 5, 1, 2, 3, 5, 6, 1, 2, 3, 6, 6, 2, 2, 3, 5, 6];
  const kernels = {
    edge: [-1, 0, 1, -1, 0, 1, -1, 0, 1],
    average: Array(9).fill(1 / 9),
    identity: [0, 0, 0, 0, 1, 0, 0, 0, 0],
  };
  const controls = [...document.querySelectorAll("[data-kernel]")];
  let kernel = "edge";
  let active = 4;

  function createGrid(title, width, interactive = false) {
    const figure = document.createElement("figure");
    const caption = document.createElement("figcaption");
    caption.textContent = title;
    const grid = document.createElement("div");
    grid.className = "number-grid";
    grid.style.setProperty("--n", width);
    if (interactive) {
      grid.setAttribute("role", "group");
      grid.setAttribute("aria-label", "Select an output cell to move the kernel");
    }
    const cells = Array.from({ length: width * width }, (_, index) => {
      const cell = document.createElement(interactive ? "button" : "span");
      if (interactive) {
        cell.type = "button";
        cell.addEventListener("click", () => { active = index; render(); });
      }
      return cell;
    });
    grid.append(...cells);
    figure.append(caption, grid);
    byId("kernel-grids").append(figure);
    return cells;
  }

  const input = createGrid("Input · 5 × 5", 5);
  const weights = createGrid("Kernel · 3 × 3", 3);
  const outputs = createGrid("Output · 3 × 3", 3, true);
  const format = number => Number(number.toFixed(1));
  const response = (x, y) => kernels[kernel].reduce((sum, weight, index) => sum + weight * values[(y + Math.floor(index / 3)) * 5 + x + index % 3], 0);

  function render() {
    const x = active % 3, y = Math.floor(active / 3);
    input.forEach((cell, index) => {
      cell.textContent = values[index];
      const ix = index % 5, iy = Math.floor(index / 5);
      cell.classList.toggle("covered", ix >= x && ix < x + 3 && iy >= y && iy < y + 3);
    });
    weights.forEach((cell, index) => { cell.textContent = kernel === "average" ? "⅑" : kernels[kernel][index]; });
    outputs.forEach((cell, index) => {
      const value = format(response(index % 3, Math.floor(index / 3)));
      cell.textContent = value;
      cell.setAttribute("aria-label", `Row ${Math.floor(index / 3) + 1}, column ${index % 3 + 1}, activation ${value}`);
    });
    setPressed(outputs, outputs[active]);
    const notes = {
      edge: "Positive response reveals a brighter right edge in this example.",
      average: "Each cell in the window contributes one ninth of its value.",
      identity: "Only the center cell contributes to the output.",
    };
    byId("kernel-readout").textContent = `Selected activation ${format(response(x, y))}. ${notes[kernel]}`;
  }

  controls.forEach(button => button.addEventListener("click", () => {
    kernel = button.dataset.kernel;
    setPressed(controls, button);
    render();
  }));
  render();
}

function setupCbam() {
  const buttons = [...document.querySelectorAll("[data-attention]")];
  const channel = byId("cbam-channel");
  const maps = byId("cbam-maps");
  let stage = "raw";
  function render() {
    const index = Number(channel.value);
    const weight = toy.channelWeights[index];
    const notes = {
      raw: "Pick a feature channel and compare it before and after weighting. The toy lab uses example weights. In CBAM a shared MLP computes channel weights from pooled features.",
      channel: `Every cell in this channel is multiplied by ${weight.toFixed(2)}. The same weight applies across the whole channel.`,
      spatial: "A spatial weight varies by cell and applies to every already-weighted channel at that position. CBAM learns this map using average and max across channels followed by a convolution.",
    };
    const visuals = {
      raw: [["Selected input channel", toy.maps[index]]],
      channel: [["Input", toy.maps[index]], ["Channel-weighted", toy.channelMaps[index]]],
      spatial: [["Channel-weighted", toy.channelMaps[index]], ["Spatial weights", toy.spatial, "heat"], ["Refined feature", toy.refined[index]]],
    };
    displayFields(maps, visuals[stage]);
    byId("cbam-readout").textContent = notes[stage];
  }
  channel.addEventListener("change", render);
  buttons.forEach(button => button.addEventListener("click", () => {
    stage = button.dataset.attention;
    setPressed(buttons, button);
    render();
  }));
  render();
}

function setupEvaluation() {
  const width = 48, height = 32;
  const scenery = {
    source: { name: "Kalimantan", seed: 3, signal: 0.72, noise: 0.27, note: "The illustrative source landscape has one broad opening and several small patches. Use source validation to select a threshold in a real experiment." },
    target: { name: "Sumatra", seed: 7, signal: 0.48, noise: 0.48, note: "The toy Sumatra scene has fragmented clearings and stronger confounders. Hold the threshold fixed when comparing this region with the source." },
    papua: { name: "Papua", seed: 12, signal: 0.5, noise: 0.40, note: "The toy Papua scene mixes dispersed losses with noisier optical observations. A second held-out region can reveal whether an effect transfers consistently." },
  };
  const styles = {
    TP: ["#344b6a", "Detected loss"],
    FP: ["#a7b6c9", "False alarm", "#465872", "dot"],
    FN: ["#f6f7f8", "Missed loss", "#465872", "outline"],
    TN: ["#e3e6ea", "No loss"],
    ignore: ["#8b8f97", "Skipped"],
  };
  const scenes = Object.fromEntries(Object.entries(scenery).map(([key, region]) => [key, matrix(width, height, (ix, iy) => {
    const x = ix / width, y = iy / height;
    const large = insidePatch(x, y, key === "source" ? 0.57 : 0.44, 0.43, key === "source" ? 0.15 : 0.065, key === "source" ? 0.16 : 0.095, region.seed);
    const fragments = [[0.24, 0.35], [0.76, 0.65], [0.33, 0.73], [0.81, 0.29], [0.59, 0.78]].slice(0, key === "source" ? 3 : 5);
    const small = fragments.some(([px, py], index) => insidePatch(x, y, px, py, 0.027 + index * 0.002, 0.062 - index * 0.004, region.seed + index));
    const ignore = Math.abs(x - 0.12 - 0.035 * Math.sin(y * 12 + 1)) < 0.026 || (y < 0.14 && x > 0.74);
    const band = Math.max(0, 1 - Math.hypot((x - 0.66) / 0.23, (y - 0.40) / 0.28));
    const score = clamp(0.06 + hash(ix, iy, region.seed) * region.noise * 0.44 + noise(x * 15, y * 14, region.seed) * region.noise * 0.45 + band * region.noise * 0.85 + (large ? region.signal - hash(ix, iy, 15) * 0.24 : small ? region.signal - 0.21 - hash(ix, iy, 15) * 0.21 : 0));
    return { loss: large || small, ignore, score };
  })]));
  const buttons = [...document.querySelectorAll("[data-region]")];
  const slider = byId("threshold");
  const canvas = byId("evaluation-map"), context = canvas.getContext("2d");
  let region = "source";

  byId("error-legend").innerHTML = Object.values(styles).map(([color, label, ink, mark]) => `<span><i style="--swatch:${color};--swatch-ink:${ink ?? color}" data-mark="${mark ?? "solid"}" aria-hidden="true"></i>${label}</span>`).join("");

  function tally(scene, threshold, paint) {
    const counts = { TP: 0, FP: 0, FN: 0, TN: 0, ignore: 0 };
    scene.forEach((row, y) => row.forEach((pixel, x) => {
      const detected = pixel.score >= threshold;
      const key = pixel.ignore ? "ignore" : pixel.loss ? (detected ? "TP" : "FN") : (detected ? "FP" : "TN");
      counts[key]++;
      if (paint) {
        const [background, , ink, mark] = styles[key];
        context.fillStyle = background;
        const left = Math.round(x * canvas.width / width), top = Math.round(y * canvas.height / height);
        const cellWidth = Math.round((x + 1) * canvas.width / width) - left;
        const cellHeight = Math.round((y + 1) * canvas.height / height) - top;
        context.fillRect(left, top, cellWidth, cellHeight);
        if (mark === "dot") { context.fillStyle = ink; context.fillRect(left + 3, top + 3, 3, 3); }
        if (mark === "outline") { context.strokeStyle = ink; context.strokeRect(left + 2.5, top + 2.5, cellWidth - 5, cellHeight - 5); }
      }
    }));
    return counts;
  }

  function render() {
    const threshold = Number(slider.value) / 100;
    byId("threshold-readout").value = threshold.toFixed(2);
    const { TP, FP, FN, TN, ignore } = tally(scenes[region], threshold, true);
    const percent = (numerator, denominator) => denominator ? `${(100 * numerator / denominator).toFixed(1)}%` : "—";
    const metrics = [
      ["Precision", percent(TP, TP + FP)],
      ["Recall", percent(TP, TP + FN)],
      ["F1 / Dice", percent(2 * TP, 2 * TP + FP + FN)],
      ["IoU", percent(TP, TP + FP + FN)],
    ];
    byId("metrics").innerHTML = metrics.map(([name, value]) => `<div class="metric"><strong>${value}</strong><span>${name}</span></div>`).join("");
    canvas.setAttribute("aria-label", `${scenery[region].name} simulated error map. ${TP} detected loss, ${FP} false alarms, ${FN} missed loss, ${TN} correct no-loss and ${ignore} ignored pixels.`);
    const source = tally(scenes.source, threshold, false);
    const gap = 100 * (source.TP / (source.TP + source.FP + source.FN) - TP / (TP + FP + FN));
    const sign = gap > 0 ? "+" : gap < 0 ? "−" : "";
    byId("region-gap").textContent = region === "source" ? "The transfer gap uses this source IoU minus the target IoU at the same threshold." : `Source − target IoU at this threshold: ${sign}${Math.abs(gap).toFixed(1)} percentage points.`;
    byId("region-note").textContent = `${scenery[region].note} ${TP} detected loss · ${FP} false alarms · ${FN} missed loss · ${ignore} ignored.`;
  }

  slider.addEventListener("input", render);
  buttons.forEach(button => button.addEventListener("click", () => {
    region = button.dataset.region;
    setPressed(buttons, button);
    render();
  }));
  render();
}

function setupReview() {
  const questions = [
    ["Hansen marks a spot as loss in 2018. What does that tell you?", ["The land became a farm", "The map reported trees lost at that spot", "Trees will be lost there in the future"], 1, "The map gives a location and year. The cause and what happened to the land afterward need more evidence."],
    ["Why line up the two satellite images?", ["So matching squares show the same spot on the ground", "So the satellite can see new kinds of light", "So both images were taken on the same day"], 0, "If the images shift, a river pixel in one image can land on a forest pixel in the other."],
    ["What makes an encoder Siamese in this project?", ["Each date gets independently trained filters", "The decoder runs twice", "Both dates go through the same encoder weights"], 2, "Using the same feature extractor gives both dates a shared representation before comparison."],
    ["What order does CBAM use?", ["Spatial weighting, then pooling forever", "Channel weighting, then spatial weighting", "Time weighting, then input stacking"], 1, "CBAM first applies one weight per feature channel, then weights positions in those refined maps."],
    ["Which protocol measures unseen-region transfer?", ["Tune with Sumatra labels, then test on those labels", "Randomly split overlapping tiles from the same landscape", "Tune on a separate Kalimantan block, then score the frozen model on Sumatra"], 2, "The external region stays out of training and model selection. This measures transfer to held-out geography."],
    ["Which metric measures the overlap of loss pixels divided by their union?", ["IoU", "Recall", "Overall accuracy"], 0, "IoU divides true positive pixels by true positives, false positives, and false negatives."],
  ];
  const next = byId("quiz-next"), choices = byId("quiz-options"), feedback = byId("quiz-feedback"), question = byId("quiz-question");
  let current = 0, correct = 0;

  function renderQuiz() {
    if (current === questions.length) {
      byId("quiz-counter").textContent = "Complete";
      question.textContent = `You answered ${correct} of ${questions.length} correctly.`;
      choices.replaceChildren();
      feedback.textContent = "Revisit any lab, or run through the questions again.";
      next.textContent = "Restart quiz";
      next.disabled = false;
      return;
    }
    const [prompt, options, answer, explanation] = questions[current];
    byId("quiz-counter").textContent = `${current + 1} / ${questions.length}`;
    question.textContent = prompt;
    feedback.textContent = "";
    next.textContent = current === questions.length - 1 ? "See score" : "Next question";
    next.disabled = true;
    const buttons = options.map((text, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.addEventListener("click", () => {
        const matched = index === answer;
        correct += Number(matched);
        buttons.forEach(option => { option.disabled = true; });
        if (!matched) button.dataset.answer = "incorrect";
        buttons[answer].dataset.answer = "correct";
        feedback.textContent = `${matched ? "Correct." : "Try this distinction."} ${explanation}`;
        next.disabled = false;
      });
      return button;
    });
    choices.replaceChildren(...buttons);
  }

  next.addEventListener("click", () => {
    if (current === questions.length) { current = 0; correct = 0; }
    else current++;
    renderQuiz();
    (choices.querySelector("button") || next).focus({ preventScroll: true });
  });
  renderQuiz();

  const terms = [
    ["Satellite", "A machine that travels around Earth. Landsat satellites carry instruments that measure light from the ground."],
    ["Pixel", "One square in an image grid. In the Landsat bands used here, one pixel is about 30 metres wide on the ground."],
    ["Band", "An image layer made from one kind of light, such as red light or near infrared."],
    ["Near infrared (NIR)", "A kind of light invisible to our eyes. Leafy trees often reflect a lot of it."],
    ["Shortwave infrared (SWIR)", "Another kind of invisible light. It can help distinguish moist leaves from drier ground."],
    ["Hansen", "A map that reports where tree cover was lost and the year of reported loss."],
    ["Canopy cover", "How much of a ground patch is covered by tree tops when viewed from above."],
    ["Label", "The example answer used to teach the model. Here, 1 means loss, 0 means no loss reported in the time window, and skipped pixels are left out."],
    ["Loss mask", "A grid marking the places that the model or reference data identifies as loss."],
    ["Ablation", "A controlled comparison that adds, removes, or swaps one model component."],
    ["Backpropagation", "Computes gradients of the training loss so an optimizer can update the model’s weights."],
    ["Co-registration", "Alignment so matching raster cells refer to the same ground location."],
    ["Composite", "An image constructed by combining suitable observations over a date window."],
    ["Convolution", "A shared filter applied to local neighborhoods to produce an activation map."],
    ["Cross-region generalization", "Performance on geographic regions held out from training and model selection."],
    ["Domain adaptation", "Using target-domain information to adjust a model for the target."],
    ["Domain shift", "A difference in data distributions between source and target regions."],
    ["Feature map", "A grid of responses computed by a network layer. Each channel captures a different response."],
    ["Ignore mask", "Pixels excluded from loss and scoring, such as invalid observations or areas outside the study target."],
    ["IoU", "Intersection over union of the positive prediction mask and reference mask."],
    ["Multispectral", "Measuring several wavelength bands, including wavelengths outside visible light."],
    ["PR-AUC", "Area under the precision–recall curve across thresholds. Useful when loss pixels are uncommon."],
    ["Receptive field", "The input neighborhood that can affect a feature cell."],
    ["Segmentation", "Assigning a class or score to every pixel or spatial cell."],
    ["Siamese encoder", "The same encoder applied separately to two inputs, sharing its learned parameters."],
    ["Skip connection", "A path that delivers earlier features directly to a later layer."],
    ["Surface reflectance", "An estimate of reflected light relative to incoming light, corrected for atmospheric effects."],
    ["Tensor", "A multidimensional numeric array. An image can be represented by height, width, and channels."],
    ["Tree-cover loss", "A mapped stand-replacement disturbance. The cause and subsequent land use require further evidence."],
  ];
  const container = byId("terms"), search = byId("glossary-search");
  function renderGlossary() {
    const query = search.value.trim().toLowerCase();
    const matches = terms.filter(term => term.join(" ").toLowerCase().includes(query));
    container.innerHTML = matches.map(([name, definition]) => `<div class="term"><dt>${name}</dt><dd>${definition}</dd></div>`).join("");
    byId("glossary-empty").hidden = matches.length > 0;
  }
  search.addEventListener("input", renderGlossary);
  renderGlossary();
}

setupSatelliteGuide(setupSatellite());
setupSpectral();
setupLabels();
setupModels();
setupConvolution();
setupCbam();
setupEvaluation();
setupReview();
