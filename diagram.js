"use strict";

const layerTones = {
  Input: "#4c5665",
  Encoder: "#3a5270",
  "Temporal fusion": "#344b6a",
  Context: "#545b6c",
  Attention: "#344b6a",
  Decoder: "#3d526a",
  Output: "#2d3746",
};

const layerTakeaways = {
  before: "Start with the earlier image. Every pixel has six band measurements.",
  after: "Read the later image on the same grid so each location can be compared.",
  pair: "Start with two dates of the same place, lined up pixel for pixel.",
  sar: "Add two radar observations. They give the model a second view of the ground.",
  stack: "Put the six bands from each date into one stack. Each pixel now has 12 values.",
  encode: "Scan the image for local patterns and keep their positions in a feature map.",
  "encoded-before": "Extract patterns from the earlier image using the same filters as the later branch.",
  "encoded-after": "Extract patterns from the later image using the same filters as the earlier branch.",
  "encoded-sar": "Use one radar encoder for both dates so their patterns can be compared.",
  pool: "Shrink the grid to summarize wider neighborhoods.",
  "single-pool": "Shrink the grid to summarize wider neighborhoods.",
  fusion: "Compare patterns from the two dates at the same scale.",
  "learned-fusion": "Learn which differences between date-specific patterns point to change.",
  "sensor-fusion": "Combine evidence of change from optical imagery and radar.",
  cbam: "Weight useful features first, then weight the locations that matter in those features.",
  gate: "Use broader context to decide which fine detail can pass through the skip connection.",
  channel: "Give more weight to useful feature channels from different decoder stages.",
  multiscale: "Check nearby and wider neighborhoods to capture both small changes and broad clearings.",
  decode: "Make the grid larger again and add back detail from the encoder.",
  "single-decode": "Make the grid larger again and add back detail from the encoder.",
  nested: "Bring together earlier fine detail and upsampled context. Each merge refines the map.",
  output: "Give each pixel a loss score, then use a cutoff to mark predicted loss.",
  "class-mask": "Give each pixel a tree-cover score, then apply a cutoff to make a map.",
  "transformer-before": "Turn the earlier image into patch tokens. Each token gathers context from others.",
  "transformer-after": "Turn the later image into patch tokens using the same encoder as the earlier image.",
  windows: "Let patches compare within windows, then shift the windows to reach new neighbors.",
};

function explainLayer(block) {
  if (block.id === "bottleneck") return "Carry the coarsest feature map, where each cell summarizes a wide area of the original image.";
  if (block.id === "merge") return "Combine neighboring tokens into a coarser grid so later layers can see a wider area.";
  if (block.title === "MLP decoder") return "Bring change features onto the same grid, then combine them into one map.";
  return layerTakeaways[block.view];
}

function drawLayerGlyph(canvas, block, fields) {
  canvas.width = 312;
  canvas.height = 186;
  const ctx = canvas.getContext("2d");
  ctx.scale(3, 3);
  const tone = layerTones[block.kind];
  const { id, kind, view, row } = block;

  function path(points, color, width = 1.1, fill = false) {
    ctx.beginPath();
    points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  }

  function tile(cx, y, w, h, cells, field, color = tone) {
    const origin = cx - w / 2;
    const project = (u, v) => [origin + w * (u * 0.70 + v * 0.30), y + h * (0.49 - u * 0.49 + v * 0.51)];
    const corners = [project(0, 0), project(1, 0), project(1, 1), project(0, 1)];
    const bottom = corners.map(([x, yy]) => [x, yy + 3]);
    path([corners[3], corners[2], bottom[2], bottom[3]], color + "60", 1, true);
    path([corners[0], corners[3], bottom[3], bottom[0]], color + "38", 1, true);
    path(corners, "#f3f5f8", 1, true);

    for (let b = 0; b < cells; b++) for (let a = 0; a < cells; a++) {
      const value = field ? field[Math.floor(b * field.length / cells)][Math.floor(a * field[0].length / cells)] : (a * 5 + b * 3) % 7 / 10;
      const alpha = Math.round(15 + 200 * Math.max(0, Math.min(value, 1))).toString(16).padStart(2, "0");
      path([project(a / cells, b / cells), project((a + 0.94) / cells, b / cells), project((a + 0.94) / cells, (b + 0.94) / cells), project(a / cells, (b + 0.94) / cells)], color + alpha, 1, true);
    }
    path([...corners, corners[0]], color + "d6", 0.9);
  }

  function stack(cx, y, w, h, cells, count, field) {
    for (let layer = count - 1; layer >= 0; layer--) tile(cx, y + layer * 5, w, h, cells, field);
  }

  function arrow(x, y, tx, ty) {
    const angle = Math.atan2(ty - y, tx - x);
    const wing = offset => [tx - 4 * Math.cos(angle + offset), ty - 4 * Math.sin(angle + offset)];
    path([[x, y], [tx, ty]], tone + "bb");
    path([wing(-0.64), [tx, ty], wing(0.64)], tone);
  }

  function windows(shifted) {
    const active = shifted ? [1, 1] : [3, 1];
    for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 6; xx++) {
      const inWindow = xx >= active[0] && xx < active[0] + 3 && yy >= active[1];
      ctx.fillStyle = inWindow ? tone + "bd" : tone + "39";
      ctx.fillRect(25 + xx * 9, 12 + yy * 9, 6, 6);
    }
    ctx.strokeStyle = tone;
    ctx.lineWidth = 1.15;
    ctx.strokeRect(22 + active[0] * 9, 9 + active[1] * 9, 28, 28);
  }

  if (kind === "Input") {
    if (view === "pair" || view === "sar") {
      const radar = view === "sar";
      tile(42, 11, 54, 29, 7, radar ? fields.sarBefore : fields.before, tone);
      tile(63, 26, 54, 29, 7, radar ? fields.sar : fields.after, "#566b85");
    } else tile(52, 13, 77, 40, 8, view === "before" ? fields.before : fields.after);
  } else if (view === "stack") {
    ["#515966", "#6a7382", "#435974", "#344b6a"].forEach((color, index) => tile(52, 9 + (3 - index) * 6, 68, 29, 6, index < 2 ? fields.after : fields.before, color));
  } else if (kind === "Temporal fusion") {
    tile(25, 6, 32, 21, 4, fields.before, "#3c4c64");
    tile(25, 35, 32, 21, 4, view === "sensor-fusion" ? fields.sar : fields.after, "#687485");
    arrow(39, 20, 55, 29);
    arrow(39, 43, 55, 34);
    tile(77, 20, 44, 31, 5, fields.delta);
  } else if (kind === "Output") {
    const mask = view === "class-mask" ? fields.classProbability : fields.probability;
    mask.forEach((line, y) => line.forEach((value, x) => {
      ctx.fillStyle = value >= 0.5 ? tone : "#dbe1e9";
      ctx.fillRect(17 + x * 6, 7 + y * 6, 5.3, 5.3);
    }));
    ctx.strokeStyle = tone;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(14, 4, 77, 54);
  } else if (kind === "Attention") {
    if (view === "gate") {
      path([[12, 16], [58, 16], [75, 31], [58, 46], [12, 46], [29, 31], [12, 16]], tone, 1.5);
      tile(81, 20, 39, 23, 5, fields.spatial);
      arrow(34, 31, 60, 31);
    } else {
      [27, 18, 12].forEach((w, index) => {
        ctx.fillStyle = tone + "32";
        ctx.fillRect(10, 15 + index * 12, 31, 6);
        ctx.fillStyle = tone;
        ctx.fillRect(10, 15 + index * 12, w, 6);
      });
      arrow(46, 31, 59, 31);
      tile(78, 17, 47, 29, 5, view === "channel" ? fields.edge : fields.spatial);
    }
  } else if (view === "windows" || view.startsWith("transformer-")) {
    windows(view === "windows");
  } else if (kind === "Context" && view === "multiscale") {
    [3, 6, 10].forEach((stride, index) => {
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        ctx.fillStyle = x === 0 && y === 0 ? tone : tone + "9a";
        ctx.fillRect(19 + index * 31 + x * stride, 27 + y * stride, 3.2, 3.2);
      }
      ctx.strokeStyle = tone + "66";
      ctx.strokeRect(17 + index * 31 - stride, 25 - stride, stride * 2 + 7, stride * 2 + 7);
    });
  } else if (kind === "Decoder" && view === "nested" && id === "fine-b") {
    [3, 21, 39].forEach((top, index) => {
      tile(24, top, 30, 17, index === 2 ? 3 : 5, index === 2 ? fields.pooled : fields.delta);
      arrow(39, top + 8, 55, 31);
    });
    tile(76, 17, 50, 34, 7, fields.decoded);
  } else if (kind === "Decoder") {
    tile(22, 9, 28, 19, 3, fields.pooled);
    if (view === "nested") {
      tile(28, 34, 35, 22, 4, fields.delta, "#687485");
      arrow(43, 44, 57, 36);
    }
    arrow(35, 24, 55, 31);
    const fine = row === 0 || id === "decode";
    tile(72, fine ? 19 : 23, fine ? 56 : 45, fine ? 34 : 26, fine ? 7 : 4, fields.decoded);
  } else {
    const deep = ["pool", "single-pool"].includes(view);
    const coarse = id === "bottleneck" || id === "merge";
    const shared = view.startsWith("encoded-");
    const field = view === "encoded-before" ? fields.beforeFeatures : fields.afterFeatures;
    if (shared) {
      stack(34, 13, 47, 32, 6, 3, field);
      stack(76, 22, 27, 21, 3, 3, field);
    } else {
      const width = coarse ? 42 : deep ? 56 : 73;
      stack(52, 12 + (deep ? 4 : 0), width, width * 0.51, coarse ? 2 : deep ? 4 : 7, deep ? 4 : 3, field);
    }
  }
}
