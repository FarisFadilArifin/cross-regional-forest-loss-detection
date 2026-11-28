"use strict";

const modelCatalog = (() => {
  const papers = {
    unet: "https://arxiv.org/abs/1505.04597",
    siamese: "https://arxiv.org/abs/1810.08462",
    cbam: "https://arxiv.org/abs/1807.06521",
    attention: "https://arxiv.org/abs/1804.03999",
    nested: "https://arxiv.org/abs/1807.10165",
    snunet: "https://doi.org/10.1109/LGRS.2021.3056416",
    changeformer: "https://arxiv.org/abs/2201.01293",
    deeplab: "https://arxiv.org/abs/1802.02611",
    swin: "https://arxiv.org/abs/2105.05537",
  };

  const block = (id, column, row, title, kind, view, shape, description, tag = "") => ({
    id, column, row, title, kind, view, shape, description, tag,
  });
  const route = (id, name, group, description, paper, blocks, edges) => ({ id, name, group, description, paper, blocks, edges });
  const input = (id, column, row, date) => block(id, column, row, date === "pair" ? "Image pair" : `${date === "before" ? "Before" : "After"} image`, "Input", date,
    date === "pair" ? "2 × [H, W, 6]" : "[H, W, 6]",
    date === "pair" ? "Two co-registered multispectral scenes provide observations of the same grid at different dates." : `Six reflectance bands describe each ${date === "before" ? "earlier" : "later"} pixel. A Landsat 8/9 example uses blue, green, red, NIR, SWIR1, and SWIR2.`, date === "pair" ? "two dates" : "6 bands");
  const stack = (column, row) => block("stack", column, row, "Stack dates", "Temporal fusion", "stack", "[H, W, 6] + [H, W, 6] → [H, W, 12]", "Place the six before bands and the six after bands side by side along the channel axis. A single encoder can learn temporal contrasts from this stack.", "12 channels");
  const shallow = (column, row) => block("shallow", column, row, "Shallow encoder", "Encoder", "encode", "[H, W, C₀]", "Learn local features with convolution and nonlinear activation. Send this high-resolution feature map to the decoder through a skip connection.", "fine detail");
  const deep = (column, row) => block("deep", column, row, "Deep encoder", "Encoder", "pool", "[H/2, W/2, C₁]", "Downsample the representation and extract deeper features. Smaller maps summarize larger neighborhoods while losing some exact pixel detail.", "downsample");
  const bottleneck = (column, row) => block("bottleneck", column, row, "Bottleneck", "Context", "pool", "[H/4, W/4, C₂]", "The deepest features summarize broad context. The decoder uses these together with earlier spatial detail.", "coarse context");
  const decode = (id, column, row, title = "U-Net decoder") => block(id, column, row, title, "Decoder", "decode", "Lower-resolution features + skips → finer grid", "Upsample deeper features, merge them with matching-resolution skips, and refine the result. The skips carry local detail that pooling can discard.", "upsample + skip");
  const output = (column, row) => block("output", column, row, "Loss mask", "Output", "output", "[H, W, 1] → sigmoid → threshold", "A binary change head maps the final features to one logit per pixel. Sigmoid produces a score, and a threshold yields a mask. Ignored reference pixels are excluded from training and scoring.", "1 score / pixel");
  const share = (id, column, row, date) => block(id, column, row, "Shared CNN", "Encoder", `encoded-${date}`, "Eθ(X) → feature pyramid {F₀, F₁, …}", `Encode the ${date} scene at several resolutions. Both date branches call the same encoder Eθ with the same learned filters, so their features share a representation.`, `same θ · ${date}`);
  const fuse = (column, row) => block("fusion", column, row, "Temporal fusion", "Temporal fusion", "fusion", "At each scale: C → C, 2C, or 3C", "Align corresponding before and after feature maps. Absolute difference gives C channels and discards the sign of change. Ordered concatenation keeps both dates (2C). Combined fusion retains both dates and the difference (3C).", "compare dates");
  const cbam = (column, row) => block("cbam", column, row, "CBAM", "Attention", "cbam", "[H′, W′, C] → [H′, W′, C]", "Pool each channel over space with average and max, run both through a shared MLP, then apply sigmoid channel weights. On the reweighted tensor, pool over channels, apply a convolution and sigmoid, and multiply by the spatial weights.", "channel → spatial");
  const multi = (id, column, row, title = "Multi-scale block") => block(id, column, row, title, "Context", "multiscale", "Parallel receptive fields → merged features", "View the same input through different receptive fields. Local features preserve small changes and boundaries. Wider context can help interpret large or fragmented clearings. This example illustrates an atrous block with parallel dilation rates.", "local + broad");
  const nested = (id, column, row, title) => block(id, column, row, title, "Decoder", "nested", "Same-scale features + upsampled deeper features", "Merge earlier nodes on this row with an upsampled node from the next coarser level. Dense intermediate pathways progressively refine the fine-resolution representation.", "dense skip");
  const transformer = (id, column, row, date, shifted = false) => block(id, column, row, shifted ? "Window encoder" : "Shared transformer", "Encoder", shifted ? "windows" : `transformer-${date}`,
    "Tokens → hierarchical feature maps",
    shifted ? "Embed image patches as tokens. Alternate regular and shifted attention windows so neighboring windows can exchange information across blocks. Patch merging makes later maps coarser." : `Embed the ${date} image as tokens and build hierarchical features. Attention mixes spatial context. The two ChangeFormer branches use shared parameters.`, shifted ? "regular + shifted" : `same θ · ${date}`);

  function unetRoute(id, name, description, paired = false, attention = false) {
    const offset = Number(paired);
    const blocks = [input("input", 0, 0, paired ? "pair" : "after")];
    const edges = [];
    if (paired) {
      blocks.push(stack(1, 0));
      edges.push(["input", "stack"]);
    }
    blocks.push(shallow(1 + offset, 0), deep(2 + offset, 1), bottleneck(3 + offset, 2));
    if (attention) blocks.push(cbam(4 + offset, 2));
    const extra = Number(attention);
    blocks.push(decode("mid", 4 + offset + extra, 1, "Decoder · coarse"), decode("decode", 5 + offset + extra, 0, "Decoder · fine"), output(6 + offset + extra, 0));
    edges.push([paired ? "stack" : "input", "shallow"], ["shallow", "deep"], ["deep", "bottleneck"]);
    if (attention) edges.push(["bottleneck", "cbam"]);
    edges.push([attention ? "cbam" : "bottleneck", "mid"], ["mid", "decode"], ["decode", "output"], ["deep", "mid", "skip"], ["shallow", "decode", "skip"]);
    return { ...route(id, name, paired ? "Core comparisons" : "Other architectures", description, attention ? papers.cbam : paired ? papers.siamese : papers.unet, blocks, edges), resolutionRows: true };
  }

  function siameseRoute(id, name, description, withAttention = false, withScale = false) {
    const blocks = [input("before", 0, 0, "before"), input("after", 0, 2, "after"), share("encode-b", 1, 0, "before"), share("encode-a", 1, 2, "after"), fuse(2, 1)];
    const edges = [["before", "encode-b"], ["after", "encode-a"], ["encode-b", "fusion"], ["encode-a", "fusion"]];
    let previous = "fusion";
    let column = 3;
    if (withScale) {
      blocks.push(multi("multi", column++, 1));
      edges.push([previous, "multi"]);
      previous = "multi";
    }
    if (withAttention) {
      blocks.push(cbam(column++, 1));
      edges.push([previous, "cbam"]);
      previous = "cbam";
    }
    blocks.push(decode("decode", column, 1), output(column + 1, 1));
    edges.push([previous, "decode"], ["decode", "output"], ["fusion", "decode", "skip"]);
    return route(id, name, "Core comparisons", description, withAttention ? papers.cbam : papers.siamese, blocks, edges);
  }

  function denseRoute(siamese = false) {
    const blocks = siamese
      ? [input("before", 0, 0, "before"), input("after", 0, 2, "after"), share("encode-b", 1, 0, "before"), share("encode-a", 1, 2, "after"), fuse(2, 1)]
      : [input("input", 0, 0, "pair"), stack(1, 0), shallow(2, 0), deep(3, 1), bottleneck(4, 2)];
    const start = siamese ? 2 : 3;
    const edges = siamese
      ? [["before", "encode-b"], ["after", "encode-a"], ["encode-b", "fusion"], ["encode-a", "fusion"]]
      : [["input", "stack"], ["stack", "shallow"], ["shallow", "deep"], ["deep", "bottleneck"]];
    blocks.push(nested("fine-a", start + 1, 0, "Nested · fine"), nested("mid", start + 2, 1, "Nested · mid"), nested("fine-b", start + 3, 0, "Nested · refine"));
    const high = siamese ? "fusion" : "shallow";
    const lower = siamese ? "fusion" : "deep";
    edges.push([high, "fine-a", "skip"], [lower, "fine-a"], [siamese ? "fusion" : "bottleneck", "mid"], ["mid", "fine-b"], ["fine-a", "fine-b", "skip"], [high, "fine-b", "skip"]);
    if (!siamese) edges.push(["deep", "mid", "skip"]);
    if (siamese) {
      blocks.push(block("ecam", start + 4, 0, "ECAM", "Attention", "channel", "Multiple decoder outputs → reweighted channels", "The Ensemble Channel Attention Module combines features from several decoder depths and emphasizes useful channels before final classification.", "ensemble attention"));
      edges.push(["fine-a", "ecam", "skip"], ["fine-b", "ecam"]);
    }
    blocks.push(output(start + (siamese ? 5 : 4), 0));
    edges.push([siamese ? "ecam" : "fine-b", "output"]);
    const model = route(siamese ? "snunet" : "unet-plus", siamese ? "SNUNet-CD" : "U-Net++", "Other architectures",
      siamese ? "A remote-sensing change detector with shared encoders, dense nested connections, and ensemble channel attention (ECAM)." : "A paired-input adaptation of U-Net++ that uses nested, dense skip pathways to progressively fuse encoder and decoder features.", siamese ? papers.snunet : papers.nested, blocks, edges);
    return { ...model, resolutionRows: !siamese };
  }

  return [
    unetRoute("early", "Early-fusion U-Net", "Stack the two dates into 12 channels and let one encoder learn temporal contrast. This is the simplest paired-image baseline.", true),
    unetRoute("early-cbam", "Early-fusion U-Net + CBAM", "Keep the early-fusion baseline and add channel-then-spatial attention. This example places CBAM at the bottleneck.", true, true),
    siameseRoute("siamese", "Siamese U-Net", "Apply the same CNN to both dates and compare their features at matching resolutions. Fused features supply detail to the change decoder."),
    siameseRoute("siamese-cbam", "Siamese U-Net + CBAM", "Encode the two dates with shared weights, compare their features, and use CBAM to refine selected fused features before decoding.", true),
    siameseRoute("multiscale", "Multi-scale Siamese U-Net + CBAM", "Add an explicit block for multiple receptive fields. This proposed variant tests whether different sizes of clearing benefit from extra context.", true, true),
    unetRoute("unet", "Standard U-Net", "One image enters a U-shaped encoder and decoder. In this example the output is a single-date class mask, such as tree cover."),
    route("attention", "Attention U-Net", "Other architectures", "Stacked date inputs enter an adapted Attention U-Net. A decoder-conditioned gate filters an encoder skip before the skip is merged.", papers.attention,
      [input("input", 0, 0, "pair"), stack(1, 0), shallow(2, 0), deep(3, 2), block("gate", 4, 0, "Skip gate", "Attention", "gate", "Encoder skip × decoder-conditioned spatial weights", "Combine the encoder feature with a coarser gating signal from the decoder side, then weight positions in the skip before passing it into the decoder.", "gated detail"), decode("decode", 5, 1), output(6, 1)],
      [["input", "stack"], ["stack", "shallow"], ["shallow", "deep"], ["shallow", "gate", "skip"], ["deep", "gate"], ["gate", "decode", "skip"], ["deep", "decode"], ["decode", "output"]]),
    denseRoute(),
    denseRoute(true),
    route("changeformer", "ChangeFormer", "Other architectures", "Two shared hierarchical transformer encoders feed learnable feature-difference modules. A lightweight MLP decoder combines the resulting scales.", papers.changeformer,
      [input("before", 0, 0, "before"), input("after", 0, 2, "after"), transformer("encode-b", 1, 0, "before"), transformer("encode-a", 1, 2, "after"), block("fusion", 2, 1, "Learned difference", "Temporal fusion", "learned-fusion", "{F_before, F_after} → learned change features at each scale", "Concatenate same-level features from the two dates and pass them through learnable difference modules. The fixed absolute difference shown here is a small comparison example.", "learned at each scale"), block("decode", 3, 1, "MLP decoder", "Decoder", "multiscale", "Projected feature maps → common resolution → mask grid", "Project and resize the change features to a common resolution, then fuse them to produce a fine change map.", "project + resize"), output(4, 1)],
      [["before", "encode-b"], ["after", "encode-a"], ["encode-b", "fusion"], ["encode-a", "fusion"], ["fusion", "decode"], ["decode", "output"]]),
    route("deeplab", "DeepLabV3+", "Other architectures", "A paired-input adaptation with atrous spatial pyramid pooling (ASPP) and a lightweight decoder that restores boundaries.", papers.deeplab,
      [input("input", 0, 0, "pair"), stack(1, 0), shallow(2, 0), deep(3, 1), multi("aspp", 4, 2, "ASPP"), decode("decode", 5, 1, "Boundary decoder"), output(6, 1)],
      [["input", "stack"], ["stack", "shallow"], ["shallow", "deep"], ["deep", "aspp"], ["aspp", "decode"], ["shallow", "decode", "skip"], ["decode", "output"]]),
    route("swin", "Swin-UNet", "Other architectures", "An early-fused adaptation of Swin-Unet. Shifted-window attention forms a hierarchical U-shaped transformer with resolution-matched skips.", papers.swin,
      [input("input", 0, 0, "pair"), stack(1, 0), transformer("swin", 2, 0, "pair", true), block("merge", 3, 2, "Patch merging", "Context", "pool", "[H′, W′, C] → [H′/2, W′/2, C′]", "Merge adjacent patch tokens into coarser representations for deeper transformer stages.", "larger context"), block("decode", 4, 0, "Patch expanding", "Decoder", "decode", "Coarse tokens + encoder skips → fine grid", "Expand token resolution, fuse the finer encoder features and use Swin blocks to refine the decoder features before pixelwise prediction.", "expand + refine"), output(5, 0)],
      [["input", "stack"], ["stack", "swin"], ["swin", "merge"], ["merge", "decode"], ["swin", "decode", "skip"], ["decode", "output"]]),
    route("multimodal", "Multi-modal Siamese U-Net", "Other architectures", "An illustrative optical + SAR design. Each modality shares weights across time, then the date comparisons from both modalities are combined.", "",
      [block("optical", 0, 0, "Optical pair", "Input", "pair", "2 × [H, W, 6]", "Optical images measure reflected sunlight. Cloud cover and shadows can reduce valid observations.", "Landsat reflectance"), block("sar", 0, 2, "SAR pair", "Input", "sar", "2 × [H, W, C_SAR]", "Radar measures backscatter, which is influenced by geometry, surface moisture, and structure. Align the radar grids and dates with the optical observations.", "radar backscatter"), block("enc-optical", 1, 0, "Optical Siamese", "Encoder", "encoded-before", "E_opt(X_before), E_opt(X_after)", "Apply identical optical encoder weights to both dates. The radar pathway uses its own set of weights.", "share across dates"), block("enc-sar", 1, 2, "Radar Siamese", "Encoder", "encoded-sar", "E_sar(X_before), E_sar(X_after)", "Apply the same radar encoder to both radar dates. The encoder handles a different physical measurement from optical reflectance.", "share across dates"), block("fusion", 2, 1, "Temporal + sensor fusion", "Temporal fusion", "sensor-fusion", "Compare dates within each sensor → combine sensors", "Compare the two dates within each modality, then merge optical and radar evidence at compatible scales. The order of fusion is a design choice.", "combine modalities"), cbam(3, 1), decode("decode", 4, 1), output(5, 1)],
      [["optical", "enc-optical"], ["sar", "enc-sar"], ["enc-optical", "fusion"], ["enc-sar", "fusion"], ["fusion", "cbam"], ["cbam", "decode"], ["decode", "output"], ["fusion", "decode", "skip"]]),
  ].map(model => {
    if (model.id === "unet") {
      model.blocks.find(item => item.id === "deep").view = "single-pool";
      model.blocks.find(item => item.id === "bottleneck").view = "single-pool";
      model.blocks.filter(item => item.kind === "Decoder").forEach(item => { item.view = "single-decode"; });
      const mask = model.blocks.at(-1);
      mask.title = "Class mask";
      mask.view = "class-mask";
      mask.description = "Predict a class for each pixel from one date, such as tree cover versus other cover. Paired inputs are needed to frame the task as observed change detection.";
    }
    return model;
  });
})();
