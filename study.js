"use strict";

const byId = (id) => document.getElementById(id);
const lessonIds = ["satellite", "network", "training", "evidence", "build"];
const lessonLinks = [...document.querySelectorAll(".course-nav a")];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const number = new Intl.NumberFormat("en");
const mediaPath = "assets/study/dumai-";
const evaluationPath = "forest_data/evaluation/d4a96ef804f8933e/";

function readProgress(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "[]");
    return new Set(Array.isArray(saved) ? saved : []);
  } catch {
    return new Set();
  }
}

function saveProgress(key, values) {
  try {
    localStorage.setItem(key, JSON.stringify([...values]));
  } catch {
    // Browsers may block storage when the page is opened as a local file.
  }
}

function pressOnly(buttons, active) {
  buttons.forEach((button) => button.setAttribute("aria-pressed", String(button === active)));
}

function choices(selector, select) {
  const buttons = [...document.querySelectorAll(selector)];
  buttons.forEach((button) => button.addEventListener("click", () => {
    pressOnly(buttons, button);
    select(button);
  }));
}

const completedLessons = readProgress("forest-study-practice");
function showProgress() {
  lessonLinks.forEach((link, index) => {
    link.dataset.done = completedLessons.has(lessonIds[index]);
  });
  const count = lessonIds.filter((id) => completedLessons.has(id)).length;
  byId("course-progress-bar").value = count;
  byId("course-count").value = count + " / " + lessonIds.length;
}

function openLesson(moveFocus = false) {
  const page = location.hash.slice(1);
  if (page === "study-main") return;
  const visible = lessonIds.includes(page) ? page : lessonIds[0];
  lessonIds.forEach((id, index) => {
    byId(id).hidden = id !== visible;
    if (id === visible) lessonLinks[index].setAttribute("aria-current", "step");
    else lessonLinks[index].removeAttribute("aria-current");
  });
  if (visible !== "network") stopPlayback();
  if (moveFocus) {
    byId(visible + "-heading").focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

const questions = {
  satellite: {
    prompt: "A road edge appears to “change” along its entire length. What would you check first?",
    options: ["The grids line up", "The model needs more channels", "The clearing happened after 2022"],
    correct: 0,
    explanations: [
      "A shift can make stable edges look like change. Check that the same pixel covers the same ground in both dates.",
      "More channels can add information, but they cannot fix a road that moved one pixel because the grids are misaligned.",
      "Check alignment first. A displaced edge can look like a strip of loss even where the road stayed the same.",
    ],
  },
  network: {
    prompt: "The decoder knows a clearing is nearby, but its boundary is blurry. Which input helps recover the outline?",
    options: ["An earlier, finer feature map", "A higher loss cutoff", "The final 1 × 1 convolution alone"],
    correct: 0,
    explanations: [
      "A skip provides detail from the matching finer resolution. Upsampling gives the decoder more cells, and the skip helps it place the boundary.",
      "A cutoff changes which scores are flagged. It cannot supply the fine-scale image features lost in downsampling.",
      "The 1 × 1 head mixes channels at each pixel. Give the decoder a finer feature map first so those channels carry boundary information.",
    ],
  },
  training: {
    prompt: "With the weights fixed, what happens to the loss mask when you lower the cutoff?",
    options: ["It can only add flagged pixels", "It can only remove flagged pixels", "The learned filters change"],
    correct: 0,
    explanations: [
      "Every pixel above the old cutoff also clears the lower cutoff. Recall can improve, and false alarms can increase.",
      "Lowering the cutoff makes it easier to flag loss. Try it with the grid and watch the missed and false alarm cells.",
      "The saved filter weights and pixel scores stay the same. The cutoff changes which scores become a loss label.",
    ],
  },
  evidence: {
    prompt: "You want to tune the model after seeing low small-loss recall. Where should you compare new settings?",
    options: ["On the same external test areas", "On validation areas", "On the training patches alone"],
    correct: 1,
    explanations: [
      "Repeatedly choosing settings on test results turns the test into another validation set. Compare settings on validation areas.",
      "Use validation for choices such as sampling or cutoffs. Reserve a test set for assessing the resulting decision on unseen areas.",
      "Training patches can reveal basic bugs. Separate validation areas tell you whether the change works beyond the patches you fit.",
    ],
  },
  build: {
    prompt: "Your tiny model misses a large, obvious clearing even on the two patches it trains on. What do you do first?",
    options: ["Add an attention block", "Increase the geographic test set", "Check the inputs, target, and loss"],
    correct: 2,
    explanations: [
      "A more complex model makes basic bugs harder to isolate. Check the input–label pairing and confirm the loss can decrease.",
      "A new test area will not explain why the model fails on the two patches it already saw. Debug those first.",
      "Overlay the label, verify the channel order and ignored pixels, then check whether gradients reach the model weights.",
    ],
  },
};

document.querySelectorAll("[data-question]").forEach((practice) => {
  const id = practice.dataset.question;
  const quiz = questions[id];
  practice.innerHTML = '<h2>Think it through</h2><p>' + quiz.prompt + '</p><div class="practice-options" role="group" aria-label="Choose an answer"></div><p class="answer" aria-live="polite"></p>';
  const options = practice.querySelector(".practice-options");
  const answer = practice.querySelector(".answer");
  const buttons = quiz.options.map((option) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.textContent = option;
    button.setAttribute("aria-pressed", "false");
    options.append(button);
    return button;
  });
  buttons.forEach((button, index) => button.addEventListener("click", () => {
    pressOnly(buttons, button);
    const correct = index === quiz.correct;
    answer.innerHTML = "<strong>" + (correct ? "Correct." : "Try again.") + "</strong> " + quiz.explanations[index];
    if (correct) {
      completedLessons.add(id);
      saveProgress("forest-study-practice", completedLessons);
      showProgress();
    }
  }));
});

const wipe = byId("image-wipe");
function updateWipe() {
  byId("scene-map").style.setProperty("--split", wipe.value + "%");
  wipe.setAttribute("aria-valuetext", wipe.value + "% before, " + (100 - Number(wipe.value)) + "% after");
}
wipe.addEventListener("input", updateWipe);
updateWipe();
choices("[data-band]", (button) => {
  const kind = button.dataset.band;
  byId("earlier-scene").src = mediaPath + "before-" + kind + ".webp";
  byId("later-scene").src = mediaPath + "after-" + kind + ".webp";
  byId("band-note").textContent = kind === "rgb"
    ? "Natural color displays the red, green, and blue bands."
    : "False color displays near infrared in red. Bright red often marks leafy vegetation.";
});
byId("reference-toggle").addEventListener("change", ({ target }) => {
  byId("reference-scene").hidden = !target.checked;
  byId("scene-help").textContent = target.checked
    ? "Blue shows recorded 2020–2021 loss. Darkened pixels are ignored."
    : "Drag the divider or use ← and →.";
  if (target.checked && Number(wipe.value) > 55) {
    wipe.value = 52;
    updateWipe();
  }
});

const networkStages = [
  { name: "Pair", title: "Stack the dates", size: "128² × 12", channels: 2, x: 42, y: 70, side: 42,
    shape: "[B, 6, 128, 128] × 2 → [B, 12, 128, 128]",
    note: "Place the six before bands and six after bands on the channel axis. The first convolution can learn from the two dates together." },
  { name: "Full", title: "Encode fine detail", size: "128² × 32", channels: 3, x: 131, y: 70, side: 48,
    shape: "[B, 32, 128, 128]",
    note: "Two padded convolutions preserve the 128 × 128 grid. They help extract local patterns such as edges and texture. A skip passes these maps to the final decoder block." },
  { name: "Half", title: "Look at a wider neighborhood", size: "64² × 64", channels: 4, x: 216, y: 116, side: 35,
    shape: "[B, 64, 64, 64]",
    note: "2 × 2 max pooling takes the largest value from each block of four cells, separately per channel. Width and height halve. A new convolution block learns 64 feature channels." },
  { name: "Quarter", title: "Gather more context", size: "32² × 128", channels: 5, x: 302, y: 157, side: 27,
    shape: "[B, 128, 32, 32]",
    note: "Another pooling step yields one quarter of the original width and height, or one sixteenth as many locations. Deeper features combine evidence from broader patches of ground." },
  { name: "Bridge", title: "Summarize the patch", size: "16² × 256", channels: 6, x: 390, y: 191, side: 21,
    shape: "[B, 256, 16, 16]",
    note: "The smallest grid has the most feature channels. It holds broad context. The model will use the earlier maps to fill in details about where the change occurred." },
  { name: "Up 1", title: "Merge coarse and fine", size: "32² × 128", channels: 5, x: 478, y: 157, side: 27,
    shape: "256 upsampled + 128 skip → 128 channels",
    note: "Bilinear interpolation expands 16 × 16 to 32 × 32. Concatenate the matching encoder maps, then use convolutions to blend information across both inputs." },
  { name: "Up 2", title: "Restore more detail", size: "64² × 64", channels: 4, x: 564, y: 116, side: 35,
    shape: "128 upsampled + 64 skip → 64 channels",
    note: "Upsample to 64 × 64 and merge with the half-grid encoder skip. The decoder learns to use both the broader context and the smaller spatial cues." },
  { name: "Up 3", title: "Return to the original grid", size: "128² × 32", channels: 3, x: 649, y: 70, side: 48,
    shape: "64 upsampled + 32 skip → 32 channels",
    note: "Upsample to 128 × 128 and combine with the full-resolution skip. This stage produces a feature vector at each original pixel position." },
  { name: "Mask", title: "Score each pixel", size: "128² × 1", channels: 1, x: 738, y: 70, side: 42,
    shape: "32 channels → 1 logit → sigmoid → cutoff",
    note: "A 1 × 1 convolution mixes the 32 features at each pixel into one logit. Sigmoid turns it into a 0–1 score. Applying a cutoff gives a binary mask." },
];

const playNetwork = byId("play-network");
let activeStage = 0;
let timer = null;
let playbackEnabled = false;

function stopPlayback() {
  clearTimeout(timer);
  timer = null;
  playbackEnabled = false;
  byId("network-map").classList.remove("playing");
  playNetwork.innerHTML = '<span aria-hidden="true">▷</span> ' + (
    activeStage === networkStages.length - 1 ? "Replay forward pass"
      : activeStage === 0 ? "Play forward pass" : "Resume forward pass"
  );
}

function tensorGraphic(stage, index) {
  const { x, y, side, channels } = stage;
  const offset = side / 2;
  const rect = (dx, dy, cls) => '<rect class="' + cls + '" x="' + (x - offset + dx) + '" y="' + (y - offset + dy) + '" width="' + side + '" height="' + side + '" rx="2"/>';
  const stack = Array.from({ length: channels - 1 }, (_, i) => rect((channels - i - 1) * 4, -(channels - i - 1) * 4, "slab"));
  const lines = Array.from({ length: 4 }, (_, i) => {
    const tick = side * (i + 1) / 5;
    return "M" + (x - offset + tick) + " " + (y - offset) + "v" + side
      + "M" + (x - offset) + " " + (y - offset + tick) + "h" + side;
  }).join("");
  const maskBits = index === 8
    ? '<path class="mask-bit" d="M730 65h17v8h-8v9h-17v-9h8z"/>'
    : "";
  return '<g data-stage-art="' + index + '">' + stack.join("") + rect(0, 0, "tile")
    + '<path class="gridline" d="' + lines + '"/>' + maskBits
    + '<text x="' + x + '" y="' + (y + offset + 18) + '" class="stage-label">' + stage.name + '</text>'
    + '<text x="' + x + '" y="' + (y + offset + 34) + '" class="size-label">' + stage.size + "</text></g>";
}

function setupNetwork() {
  const edges = networkStages.slice(0, -1).map((item, index) => {
    const next = networkStages[index + 1];
    const x1 = item.x + item.side / 2 + 7;
    const x2 = next.x - next.side / 2 - 9;
    const mid = (x1 + x2) / 2;
    return '<path class="edge" data-to="' + (index + 1) + '" marker-end="url(#flow-arrow)" d="M' + x1 + " " + item.y + " C" + mid + " " + item.y + " " + mid + " " + next.y + " " + x2 + " " + next.y + '"/>';
  });
  const skipEdges = [[1, 7, 24], [2, 6, 52], [3, 5, 98]].map(([from, to, arc]) => {
    const start = networkStages[from];
    const end = networkStages[to];
    const y1 = start.y - start.side / 2 - 5;
    const y2 = end.y - end.side / 2 - 7;
    return '<path class="edge skip-edge" data-to="' + to + '" marker-end="url(#flow-arrow)" d="M' + start.x + " " + y1 + " V" + (arc + 5) + " Q" + start.x + " " + arc + " " + (start.x + 7) + " " + arc + " H" + (end.x - 7) + " Q" + end.x + " " + arc + " " + end.x + " " + (arc + 5) + " V" + y2 + '"/>';
  });
  byId("network-map").innerHTML = '<svg viewBox="0 0 780 247" text-anchor="middle" role="img" aria-labelledby="network-svg-title"><title id="network-svg-title">Wide U-Net. Two dates feed progressively smaller encoder grids. Three skip connections bridge to matching decoder grids. The network finishes with a full-size mask.</title>'
    + '<defs><marker id="flow-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1L8 5L1 9" stroke="#667fa8" stroke-width="1.65" fill="none"/></marker></defs>'
    + skipEdges.join("") + edges.join("") + networkStages.map(tensorGraphic).join("") + "</svg>";
  const nav = byId("stage-nav");
  networkStages.forEach((stage, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.textContent = stage.name;
    button.setAttribute("aria-label", stage.name + " · " + stage.title);
    button.addEventListener("click", () => {
      showStage(i);
      stopPlayback();
    });
    nav.append(button);
  });
  showStage(0);
}

function showStage(i) {
  const stage = networkStages[i];
  activeStage = i;
  const nav = [...byId("stage-nav").children];
  pressOnly(nav, nav[i]);
  byId("network-map").querySelectorAll("[data-stage-art]").forEach((art) => {
    art.classList.toggle("active-stage", Number(art.dataset.stageArt) === i);
  });
  byId("network-map").querySelectorAll("[data-to]").forEach((edge) => {
    edge.classList.toggle("active-edge", Number(edge.dataset.to) === i);
  });
  byId("stage-description").innerHTML = "<div><h3>" + stage.title + "</h3><code>" + stage.shape + "</code></div><p>" + stage.note + "</p>";
}

function advancePlayback() {
  if (activeStage === networkStages.length - 1) {
    stopPlayback();
    return;
  }
  timer = setTimeout(() => {
    showStage(activeStage + 1);
    advancePlayback();
  }, reduceMotion.matches ? 1900 : 1450);
}

playNetwork.addEventListener("click", () => {
  if (playbackEnabled) {
    stopPlayback();
    return;
  }
  playbackEnabled = true;
  if (activeStage === networkStages.length - 1) showStage(0);
  byId("network-map").classList.add("playing");
  playNetwork.innerHTML = '<span aria-hidden="true">Ⅱ</span> Pause forward pass';
  advancePlayback();
});
setupNetwork();

const inputCells = [1, 1, 4, 4, 4, 1, 1, 4, 4, 4, 1, 1, 4, 2, 2, 1, 1, 4, 2, 2, 1, 1, 4, 2, 2];
const weights = [-1, 0, 1, -1, 0, 1, -1, 0, 1];
const windows = [[0, 0, "Left edge"], [0, 2, "Flat area"], [2, 2, "Right edge"]];
let kernelPosition = 0;

function drawKernel() {
  const [row, col] = windows[kernelPosition];
  const relu = byId("relu-toggle").checked;
  let total = 0;
  byId("kernel-input").innerHTML = inputCells.map((value, index) => {
    const r = Math.floor(index / 5) - row;
    const c = index % 5 - col;
    const inside = r >= 0 && r < 3 && c >= 0 && c < 3;
    if (inside) total += value * weights[3 * r + c];
    return '<span class="' + (inside ? "in-window" : "") + '">' + value + "</span>";
  }).join("");
  const output = relu ? Math.max(0, total) : total;
  byId("kernel-result").innerHTML = '<p>Weighted sum <strong>' + total + "</strong></p><p>Output <strong>" + output + "</strong></p>";
}

byId("kernel-weights").innerHTML = weights.map((weight) => "<span>" + weight + "</span>").join("");
byId("kernel-positions").innerHTML = windows.map(([, , name], i) => '<button type="button" data-kernel-position="' + i + '" aria-pressed="' + (i === 0) + '">' + name + "</button>").join("");
choices("[data-kernel-position]", (button) => {
  kernelPosition = Number(button.dataset.kernelPosition);
  drawKernel();
});
byId("relu-toggle").addEventListener("change", drawKernel);
drawKernel();

const modelAlternatives = {
  siamese: ["Compare like with like", "Before → shared CNN ← After · compare features → decoder",
    "Run both dates through the same encoder weights. Combine the features at matching locations. Useful when you want a direct comparison of learned patterns. An absolute difference drops the direction of change, so consider preserving the ordered inputs."],
  attention: ["Reweight channels and locations", "Features → channel weights → spatial weights → refined features",
    "CBAM learns which feature channels to emphasize, then which locations to emphasize. It can highlight informative changes, but it may also amplify a shortcut such as cloud patterns. Test it on the same split."],
  multiscale: ["Look nearby and further away", "Features → parallel receptive fields → merge → decoder",
    "Parallel filters with different receptive fields can capture small clearings and their wider surroundings. Validate recall by loss size to see whether either group benefits."],
  index: ["Make a baseline before training", "Before NBR − After NBR → cutoff → mask",
    "NBR combines near and shortwave infrared. Threshold the before-to-after change using validation data. A simple spectral baseline helps measure the value added by learning. It can also respond to seasonal or moisture changes."],
};
function showAlternative(key) {
  const [name, route, description] = modelAlternatives[key];
  byId("model-alternative").innerHTML = "<h3>" + name + '</h3><p class="route">' + route + "</p><p>" + description + "</p>";
}
choices("[data-model]", (button) => showAlternative(button.dataset.model));
showAlternative("siamese");

const toyScores = [
  [8, 8, 10, 12, 14, 14, 12, 10], [9, 12, 15, 38, 56, 22, 12, 9],
  [13, 25, 81, 89, 79, 45, 17, 11], [11, 24, 88, 97, 83, 62, 33, 15],
  [12, 14, 53, 78, 72, 47, 22, 26], [7, 11, 23, 38, 52, 27, 24, 28],
].flat();
const toyLabels = [
  "0000000?", "00011000", "00111100", "00111100", "00011100", "0000100?",
].join("").split("");
const cutoff = byId("cutoff");
const scoreButton = byId("reveal-scores");
const predictionGrid = byId("prediction-grid");
const rating = (numerator, denominator) => denominator ? (100 * numerator / denominator).toFixed(1) + "%" : "—";
const toyCellNodes = toyScores.map(() => {
  const span = document.createElement("span");
  predictionGrid.append(span);
  return span;
});

function evaluateToy() {
  const min = Number(cutoff.value);
  const showScores = scoreButton.getAttribute("aria-pressed") === "true";
  let correct = 0;
  let falseAlarm = 0;
  let missed = 0;
  const value = (min / 100).toFixed(2);
  byId("cutoff-value").value = value;
  cutoff.setAttribute("aria-valuetext", value);
  toyScores.forEach((score, index) => {
    const label = toyLabels[index];
    const flagged = score >= min;
    let type = "background";
    if (label === "?") type = "ignore";
    else if (flagged && label === "1") { type = "hit"; correct++; }
    else if (flagged) { type = "false"; falseAlarm++; }
    else if (label === "1") { type = "miss"; missed++; }
    const cell = toyCellNodes[index];
    cell.className = type;
    cell.textContent = showScores && label !== "?" ? (score / 100).toFixed(2) : "";
  });
  predictionGrid.setAttribute("aria-label", "Toy prediction mask. " + correct + " correct loss pixels, " + falseAlarm + " false alarms, and " + missed + " missed loss pixels.");
  const stats = [
    ["Correct loss", correct], ["False alarms", falseAlarm], ["Missed loss", missed],
    ["Precision", rating(correct, correct + falseAlarm)], ["Recall", rating(correct, correct + missed)],
    ["IoU", rating(correct, correct + falseAlarm + missed)],
  ];
  byId("toy-metrics").innerHTML = stats.map(([name, result]) => "<div><span>" + name + "</span><b>" + result + "</b></div>").join("");
}

cutoff.addEventListener("input", evaluateToy);
scoreButton.addEventListener("click", () => {
  const show = scoreButton.getAttribute("aria-pressed") !== "true";
  scoreButton.setAttribute("aria-pressed", String(show));
  scoreButton.textContent = show ? "Hide pixel scores" : "Show pixel scores";
  evaluateToy();
});
evaluateToy();

const charts = {
  regions: {
    subtitle: "Wide U-Net · six held-out sites · cutoff 0.25",
    source: evaluationPath + "wide_unet/test/metrics_by_region_and_period.csv",
    choice: "Time window",
    unit: "IoU",
    series: [
      { period: "2019–2022", values: [["Kalimantan", .6860623], ["Sumatra", .4909582]],
        summary: "The model’s masks overlap the reference less in Sumatra for this period. Change the time window to see whether that pattern holds." },
      { period: "2022–2025", values: [["Kalimantan", .4753760], ["Sumatra", .6244069]],
        summary: "The ordering flips in the later period. A transfer gap depends on the sites and dates you compare." },
    ],
  },
  sizes: {
    subtitle: "Wide U-Net · six held-out sites · cutoff 0.25",
    source: evaluationPath + "wide_unet/recall_by_loss_component_size.csv",
    choice: "Time window",
    unit: "Loss pixels found",
    series: [
      { period: "2019–2022", values: [["1–16 pixels", .37599495], ["17–99 pixels", .61499664], ["100+ pixels", .87696754]],
        summary: "The model picked up about 38% of recorded loss pixels in small connected clusters and 88% in large ones. These percentages count pixels within clusters." },
      { period: "2022–2025", values: [["1–16 pixels", .48455753], ["17–99 pixels", .70242100], ["100+ pixels", .89326567]],
        summary: "The small clusters remain the hardest in the later period. An overall recall score blends these sizes together." },
    ],
  },
  sampling: {
    subtitle: "Same validation areas · one run per setting · cutoff 0.25",
    source: evaluationPath + "wide_unet_small_loss_sampling/comparison_at_fixed_cutoff.csv",
    choice: "Metric",
    series: [
      { period: "Small-loss recall", unit: "Loss pixels found", values: [["Original", .396168427], ["1.6× sampling", .395653134]],
        summary: "The 1.6× run repeated patches rich in small loss. It found 28 fewer small-loss pixels overall out of 54,338 recorded in validation." },
      { period: "Precision", unit: "Precision", values: [["Original", .765719977], ["1.6× sampling", .745945633]],
        summary: "Precision fell by about 2 percentage points. At the same cutoff, the new run added 11,585 false-positive pixels." },
      { period: "IoU", unit: "IoU", values: [["Original", .596081840], ["1.6× sampling", .590929750]],
        summary: "The original masks overlapped the reference slightly better. This run gave us little reason to adopt the new sampling policy." },
    ],
  },
};

const chartSelect = byId("chart-choice");
const chart = byId("results-chart");
let chartType = "regions";

function drawChart() {
  const data = charts[chartType];
  const view = data.series[Number(chartSelect.value)];
  const unit = view.unit || data.unit;
  const labels = unit === "IoU" ? ["0", "0.25", "0.50", "0.75", "1"] : ["0%", "25%", "50%", "75%", "100%"];
  if (!chart.children.length) {
    chart.innerHTML = '<div class="chart-ticks"><span></span><span></span><span></span></div>'
      + '<div class="chart-row"><span></span><div class="bar-track" aria-hidden="true"><i class="bar"></i></div><output></output></div>'.repeat(3);
  }
  chart.setAttribute("aria-label", unit + " bar chart for " + view.period);
  chart.firstElementChild.firstElementChild.textContent = unit;
  chart.firstElementChild.children[1].innerHTML = labels.map((label) => "<span>" + label + "</span>").join("");
  [...chart.children].slice(1).forEach((row, i) => {
    const datum = view.values[i];
    row.hidden = !datum;
    if (datum) {
      const [name, result] = datum;
      row.firstElementChild.textContent = name;
      row.querySelector(".bar").style.setProperty("--bar-width", 100 * result + "%");
      row.lastElementChild.value = unit === "IoU" ? result.toFixed(3) : rating(result, 1);
    }
  });
  byId("chart-summary").textContent = view.summary;
}

function loadChart(key) {
  chartType = key;
  const data = charts[key];
  byId("chart-subtitle").textContent = data.subtitle;
  byId("chart-source").href = data.source;
  byId("chart-choice-label").textContent = data.choice;
  chartSelect.replaceChildren(...data.series.map((series, index) => new Option(series.period, index)));
  drawChart();
}

choices("[data-chart]", (button) => loadChart(button.dataset.chart));
chartSelect.addEventListener("change", drawChart);
loadChart("regions");

choices("[data-overlay]", (button) => {
  const key = button.dataset.overlay;
  const overlay = byId("error-overlay");
  const descriptions = {
    scene: "Sentinel‑2 2022 composite.",
    reference: "Blue = recorded loss. Darkened = ignored.",
    errors: "Blue = correct loss. Orange = false alarm. Pink = missed loss. Darkened = ignored.",
  };
  overlay.hidden = key === "scene";
  if (!overlay.hidden) {
    overlay.src = mediaPath + key + ".png";
    overlay.alt = descriptions[key];
  }
  byId("overlay-caption").textContent = descriptions[key];
});

const buildSteps = [
  { tab: "Arrays", title: "1. Make a mask by hand",
    task: "Create two 5 × 5 arrays. Change a 2 × 2 block in the later one. Write its four label pixels and mark one unrelated pixel ignored.",
    check: "Count true positives, false positives, and misses by hand. Change the cutoff and verify the numbers against Lesson 3." },
  { tab: "Image pairs", title: "2. Make a real image pair",
    task: "Start with one small site. Mask cloudy pixels, select the same seasonal windows, and render the two dates on the same grid. Cut a 128 × 128 patch with its label.",
    check: "Overlay the same river or road at both dates. Inspect loss, no loss, and ignored pixels. Check that the image tensors are [6, 128, 128] and the label is [1, 128, 128]." },
  { tab: "Tiny CNN", title: "3. Overfit two patches",
    task: "Stack the dates into 12 channels. Use the small PyTorch model below to predict logits. Train with masked binary cross-entropy. Plot predictions beside labels.",
    check: "Loss decreases and the tiny training masks become recognizable. Verify that changing ignored pixels cannot change the loss." },
  { tab: "Small U-Net", title: "4. Add one down-and-up level",
    task: "Save a full-grid feature map, max-pool it, run a deeper block, upsample it, concatenate the saved map, and use a 1 × 1 output head. Print the shape at every step.",
    check: "A [B, 12, 128, 128] input yields [B, 1, 128, 128] logits. Compare with the tiny CNN on the same validation areas." },
  { tab: "Transfer", title: "5. Test on a different site",
    task: "Split by site before making patches. Pick the checkpoint and cutoff on validation, freeze both, and test in a new place. Report IoU, precision, and small-loss recall.",
    check: "You can show one hit, one false alarm, and one miss on a held-out map and explain what experiment each error suggests." },
];
const completedBuild = readProgress("forest-study-build");
const buildNav = byId("build-nav");
buildSteps.forEach((step, index) => {
  const button = document.createElement("button");
  button.className = "secondary";
  button.type = "button";
  button.addEventListener("click", () => openBuildStep(index));
  buildNav.append(button);
});

function updateBuildCount() {
  [...buildNav.children].forEach((button, i) => {
    const done = completedBuild.has(i);
    button.innerHTML = '<span aria-hidden="true">' + (done ? "✓" : "0" + (i + 1)) + "</span>" + buildSteps[i].tab;
    button.setAttribute("aria-label", buildSteps[i].tab + (done ? ", completed" : ""));
  });
  byId("build-count").value = buildSteps.filter((_, i) => completedBuild.has(i)).length + " / " + buildSteps.length + " done";
}

function openBuildStep(index) {
  const step = buildSteps[index];
  const panel = byId("build-detail");
  pressOnly([...buildNav.children], buildNav.children[index]);
  panel.innerHTML = "<h3>" + step.title + "</h3><p>" + step.task + "</p><p><strong>Check your work.</strong> " + step.check + '</p><label class="check"><input type="checkbox"> I can do this step</label>';
  const check = panel.querySelector("input");
  check.checked = completedBuild.has(index);
  check.addEventListener("change", () => {
    if (check.checked) completedBuild.add(index);
    else completedBuild.delete(index);
    saveProgress("forest-study-build", completedBuild);
    updateBuildCount();
  });
}

updateBuildCount();
openBuildStep(0);
showProgress();
openLesson();
window.addEventListener("hashchange", () => openLesson(true));
