/* ============================================================================
 * NDLPro Cam — Frontier AI Auto-Director (429 LUTs + Vision AI)
 * - 0ms On-Device Perceptual Analyzer & Full-Catalog 429-LUT Scorer
 * - Live Cloud Vision AI Upgrade (Gemini Helium / Gemini 4 Neon / Llama 4 Scout)
 * - 3 Instant 1-Tap Look Variants + Continuous Auto-Scene Adaptation
 * ============================================================================ */
(function (global) {
  "use strict";

  var API_ENDPOINT = "https://ndlstudio.ndl16022001.workers.dev/api/ai/grade";
  var LS_GEMINI_KEY = "ndl_gemini_key";

  function clamp(v, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) return 0;
    return v < lo ? lo : v > hi ? hi : v;
  }

  function getLuts() {
    return (global.LUTEngine && Array.isArray(global.LUTEngine.BUILTIN_LUTS))
      ? global.LUTEngine.BUILTIN_LUTS
      : [];
  }

  function findLut(id) {
    var list = getLuts();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  // ---------------- 1. On-Device Pixel Analyzer (<4ms) ----------------
  function analyzePixels(rgba, width, height) {
    var total = Math.max(1, (width * height) | 0);
    var hist = new Uint32Array(256);
    var sumR = 0, sumG = 0, sumB = 0, sumL = 0, sumSat = 0;
    var skinPx = 0, skyPx = 0, foliagePx = 0, warmFoodPx = 0, neonPx = 0;
    var darkPx = 0, brightPx = 0;
    var topL = 0, topN = 0, midL = 0, midN = 0;

    var halfH = (height * 0.42) | 0;
    var x0 = (width * 0.25) | 0, x1 = (width * 0.75) | 0;
    var y0 = (height * 0.25) | 0, y1 = (height * 0.78) | 0;

    for (var y = 0; y < height; y++) {
      for (var x = 0; x < width; x++) {
        var idx = (y * width + x) * 4;
        var r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2];
        var l = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
        hist[l]++;
        sumR += r; sumG += g; sumB += b; sumL += l;

        var mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
        var mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
        var sat = mx > 0 ? (mx - mn) / mx : 0;
        sumSat += sat;

        if (l < 35) darkPx++;
        if (l > 228) brightPx++;
        if (y < halfH) { topL += l; topN++; }
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) { midL += l; midN++; }

        // Skin tone (YCbCr heuristic)
        var cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        var cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        if (r > 70 && g > 40 && b > 25 && r > g && r > b && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
          skinPx++;
        }
        // Sky (upper frame blue/cyan)
        if (y < halfH && b > 105 && b > r + 14 && g >= r - 10) {
          skyPx++;
        }
        // Foliage / nature green
        if (g > 55 && g > r * 1.06 && g > b * 1.12 && sat > 0.16) {
          foliagePx++;
        }
        // Warm food / coffee / golden tones
        if (r > 110 && g > 65 && b < g * 0.85 && r > g * 1.05 && sat > 0.24) {
          warmFoodPx++;
        }
        // Night neon / cyan-magenta-amber highlights
        if (sat > 0.52 && mx > 130 && (b > r + 35 || (r > 160 && b > 120) || (r > 180 && g > 90 && b < 70))) {
          neonPx++;
        }
      }
    }

    function pct(p) {
      var target = total * p, acc = 0;
      for (var i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= target) return i;
      }
      return 255;
    }

    var p05 = pct(0.05), p50 = pct(0.5), p95 = pct(0.95);
    var avgR = sumR / total, avgG = sumG / total, avgB = sumB / total;
    var avgL = sumL / total, avgSat = sumSat / total;
    var skinRatio = skinPx / total;
    var skyRatio = skyPx / Math.max(1, topN);
    var foliageRatio = foliagePx / total;
    var warmFoodRatio = warmFoodPx / total;
    var neonRatio = neonPx / total;
    var darkRatio = darkPx / total;
    var brightRatio = brightPx / total;
    var topAvgL = topL / Math.max(1, topN);
    var midAvgL = midL / Math.max(1, midN);
    var backlit = (topAvgL - midAvgL > 42 && midAvgL < 125 && brightRatio > 0.08);
    var warmBias = (avgR - avgB) / 255; // >0 warm, <0 cool

    // Classify scene
    var scene = "street";
    var sceneVi = "Đường phố / Đời thường";
    if (avgL < 66 || (darkRatio > 0.44 && avgL < 92)) {
      if (neonRatio > 0.035) {
        scene = "night_neon";
        sceneVi = "Đêm thành phố / Neon";
      } else {
        scene = "night";
        sceneVi = "Thiếu sáng / Ban đêm";
      }
    } else if (skinRatio > 0.085) {
      if (backlit) {
        scene = "portrait_backlit";
        sceneVi = "Chân dung ngược sáng";
      } else if (warmBias > 0.14) {
        scene = "portrait_golden";
        sceneVi = "Chân dung nắng ấm / Trong nhà";
      } else {
        scene = "portrait";
        sceneVi = "Chân dung da đẹp";
      }
    } else if (skyRatio > 0.28 && foliageRatio > 0.14) {
      scene = "landscape_nature";
      sceneVi = "Phong cảnh thiên nhiên";
    } else if (skyRatio > 0.30) {
      scene = "landscape_sky";
      sceneVi = "Bầu trời / Biển / Du lịch";
    } else if (foliageRatio > 0.24) {
      scene = "nature_forest";
      sceneVi = "Cây xanh / Rừng / Đà Lạt";
    } else if (warmFoodRatio > 0.26 && skyRatio < 0.08) {
      scene = "food_cafe";
      sceneVi = "Ẩm thực / Quán cà phê";
    } else if (brightRatio > 0.24 && avgL > 158) {
      scene = "bright_airy";
      sceneVi = "Ánh sáng gắt / Ngoài trời sáng";
    }

    return {
      avgL: Math.round(avgL),
      p05: p05,
      p50: p50,
      p95: p95,
      dynRange: p95 - p05,
      avgR: Math.round(avgR),
      avgG: Math.round(avgG),
      avgB: Math.round(avgB),
      avgSat: Number(avgSat.toFixed(3)),
      warmBias: Number(warmBias.toFixed(3)),
      skinRatio: Number(skinRatio.toFixed(3)),
      skyRatio: Number(skyRatio.toFixed(3)),
      foliageRatio: Number(foliageRatio.toFixed(3)),
      warmFoodRatio: Number(warmFoodRatio.toFixed(3)),
      neonRatio: Number(neonRatio.toFixed(3)),
      darkRatio: Number(darkRatio.toFixed(3)),
      brightRatio: Number(brightRatio.toFixed(3)),
      backlit: backlit,
      scene: scene,
      sceneVi: sceneVi,
    };
  }

  var sampleCanvas = null, sampleCtx = null;
  function analyzeSource(source) {
    if (!source) return null;
    var sw = source.videoWidth || source.width || 0;
    var sh = source.videoHeight || source.height || 0;
    if (!sw || !sh) return null;
    var w = 128, h = Math.max(48, Math.round(128 * sh / sw));
    if (h > 128) { h = 128; w = Math.max(48, Math.round(128 * sw / sh)); }
    if (!sampleCanvas) {
      sampleCanvas = document.createElement("canvas");
      sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
    }
    if (sampleCanvas.width !== w || sampleCanvas.height !== h) {
      sampleCanvas.width = w;
      sampleCanvas.height = h;
    }
    sampleCtx.drawImage(source, 0, 0, w, h);
    var img = sampleCtx.getImageData(0, 0, w, h);
    return analyzePixels(img.data, w, h);
  }

  function captureJpegBase64(source, maxDim) {
    if (!source) return "";
    var sw = source.videoWidth || source.width || 0;
    var sh = source.videoHeight || source.height || 0;
    if (!sw || !sh) return "";
    var lim = maxDim || 384;
    var scale = Math.min(1, lim / Math.max(sw, sh));
    var w = Math.max(64, Math.round(sw * scale));
    var h = Math.max(64, Math.round(sh * scale));
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d").drawImage(source, 0, 0, w, h);
    try {
      var uri = c.toDataURL("image/jpeg", 0.78);
      return uri.split(",")[1] || "";
    } catch (e) {
      return "";
    }
  }

  // ---------------- 2. Full-Catalog 429-LUT Scorer ----------------
  var SCENE_KEYWORDS = {
    portrait: [
      ["chan-dung", 28], ["chân dung", 28], ["da ", 22], ["hồng hào", 26], ["hàn quốc", 22],
      ["portra", 26], ["pro-400h", 20], ["soft-skin", 24], ["nàng thơ", 24], ["trong trẻo", 22],
      ["pastel", 16], ["nhật", 18], ["classic-neg", 14], ["leica", 12], ["cưới", 18]
    ],
    portrait_backlit: [
      ["nắng", 24], ["ngược sáng", 28], ["trong trẻo", 24], ["portra", 24], ["nàng thơ", 24],
      ["hồng hào", 22], ["hàn quốc", 20], ["golden", 20], ["pastel", 18], ["hoàng hôn", 18]
    ],
    portrait_golden: [
      ["hoàng hôn", 26], ["nắng chiều", 26], ["nắng vàng", 24], ["portra", 24], ["gold", 22],
      ["ấm", 18], ["cà phê", 16], ["điện ảnh", 14], ["nàng thơ", 20], ["chân dung", 22]
    ],
    night_neon: [
      ["neon", 30], ["đêm", 28], ["cinestill", 28], ["800t", 28], ["cyber", 26], ["phố đêm", 28],
      ["sài gòn", 22], ["tokyo", 22], ["teal", 20], ["điện ảnh", 18], ["blade", 20], ["2383", 18]
    ],
    night: [
      ["đêm", 28], ["cinestill", 26], ["800t", 26], ["điện ảnh", 22], ["phố đêm", 24],
      ["2383", 20], ["noir", 16], ["moody", 18], ["trầm", 18], ["leica", 18], ["đường phố", 16]
    ],
    landscape_nature: [
      ["phong cảnh", 28], ["thiên nhiên", 26], ["đà lạt", 24], ["rừng", 24], ["velvia", 22],
      ["provia", 22], ["ektar", 22], ["du lịch", 22], ["núi", 20], ["xanh", 16], ["fuji", 16]
    ],
    landscape_sky: [
      ["biển", 26], ["trời", 24], ["du lịch", 26], ["nhật", 22], ["trong trẻo", 24],
      ["classic-chrome", 22], ["provia", 20], ["phong cảnh", 24], ["hè", 20], ["xanh biếc", 24]
    ],
    nature_forest: [
      ["rừng", 28], ["đà lạt", 28], ["sương", 24], ["thiên nhiên", 26], ["xanh lá", 24],
      ["cổ tích", 20], ["mộc", 20], ["velvia", 20], ["classic-neg", 18], ["film", 14]
    ],
    food_cafe: [
      ["ẩm thực", 30], ["cà phê", 30], ["cafe", 28], ["bánh", 26], ["trà", 22], ["ấm áp", 20],
      ["gỗ", 20], ["mộc", 18], ["gold", 18], ["kodak", 16], ["nâu", 18], ["cổ điển", 16]
    ],
    bright_airy: [
      ["nhật", 24], ["trong trẻo", 26], ["sáng trong", 26], ["hàn quốc", 22], ["mây", 20],
      ["pastel", 20], ["biển", 18], ["classic-chrome", 18], ["portra", 18], ["du lịch", 18]
    ],
    street: [
      ["đường phố", 28], ["street", 24], ["classic-chrome", 24], ["ricoh", 24], ["leica", 24],
      ["điện ảnh", 20], ["film", 18], ["sài gòn", 22], ["hà nội", 22], ["2383", 18], ["kodak", 16]
    ],
  };

  function rankAllLuts(stats) {
    var list = getLuts();
    var kw = SCENE_KEYWORDS[stats.scene] || SCENE_KEYWORDS.street;
    var scored = [];

    for (var i = 0; i < list.length; i++) {
      var l = list[i];
      if (!l || !l.id || l.id === "none") continue;
      var hay = ((l.id || "") + " " + (l.name || "") + " " + (l.group || "") + " " + (l.desc || "") + " " + (l.cat || "")).toLowerCase();
      var score = 10;

      // Avoid B&W as default unless deliberately chosen
      var isBw = hay.indexOf("trắng đen") >= 0 || hay.indexOf("đen trắng") >= 0 || hay.indexOf("b&w") >= 0 || hay.indexOf("monochrome") >= 0 || hay.indexOf("tri-x") >= 0 || hay.indexOf("hp5") >= 0 || hay.indexOf("acros") >= 0;
      if (isBw) score -= 24;

      // Prefer rich Vietnamese pack & flagship LUTs slightly
      if (l.id.indexOf("vn-") === 0) score += 5;

      for (var k = 0; k < kw.length; k++) {
        if (hay.indexOf(kw[k][0]) >= 0) score += kw[k][1];
      }

      // Contrast & warmth balance bonus
      if (stats.warmBias > 0.14 && (hay.indexOf("mát") >= 0 || hay.indexOf("trong") >= 0 || hay.indexOf("nhật") >= 0 || hay.indexOf("cyan") >= 0)) {
        score += 8;
      }
      if (stats.warmBias < -0.10 && (hay.indexOf("ấm") >= 0 || hay.indexOf("vàng") >= 0 || hay.indexOf("gold") >= 0 || hay.indexOf("portra") >= 0)) {
        score += 8;
      }
      if (stats.dynRange < 120 && (hay.indexOf("điện ảnh") >= 0 || hay.indexOf("leica") >= 0 || hay.indexOf("2383") >= 0)) {
        score += 6;
      }

      // Tag style buckets for 3 distinct variants
      var isFilm = hay.indexOf("film") >= 0 || hay.indexOf("điện ảnh") >= 0 || hay.indexOf("cine") >= 0 || hay.indexOf("kodak") >= 0 || hay.indexOf("2383") >= 0 || hay.indexOf("hoài cổ") >= 0 || hay.indexOf("vintage") >= 0 || hay.indexOf("800t") >= 0;
      var isBright = hay.indexOf("trong trẻo") >= 0 || hay.indexOf("sáng") >= 0 || hay.indexOf("nhật") >= 0 || hay.indexOf("hàn") >= 0 || hay.indexOf("pastel") >= 0 || hay.indexOf("biển") >= 0 || hay.indexOf("rực") >= 0 || hay.indexOf("neon") >= 0;

      scored.push({ lut: l, score: score, isFilm: isFilm, isBright: isBright, isBw: isBw });
    }

    scored.sort(function (a, b) { return b.score - a.score; });
    return scored;
  }

  function computeBaseSliders(stats, isPro) {
    // Exposure (-20..20 -> /10 EV)
    var targetL = stats.scene.indexOf("night") === 0 ? 88 : (stats.scene.indexOf("portrait") === 0 ? 132 : 124);
    var expEv = (targetL - stats.avgL) / 95;
    if (stats.backlit) expEv += 0.35;
    if (stats.brightRatio > 0.22) expEv -= 0.28;
    var exposure = Math.round(clamp(expEv * 10, -10, 11));

    // White balance Temp (-100..100): gently neutralize strong cast while keeping mood
    var temp = Math.round(clamp(-stats.warmBias * 105, -36, 36));
    if (stats.scene === "portrait" || stats.scene === "portrait_backlit") {
      temp = Math.round(clamp(temp + 5, -28, 28));
    } else if (stats.scene === "food_cafe") {
      temp = Math.round(clamp(temp + 8, -20, 32));
    } else if (stats.scene === "night_neon") {
      temp = Math.round(clamp(temp - 10, -38, 16));
    }

    // Contrast (-50..50)
    var contrast = 6;
    if (stats.dynRange < 110) contrast = 16;
    else if (stats.dynRange > 210) contrast = -8;
    if (stats.backlit) contrast -= 8;
    contrast = Math.round(clamp(contrast, -22, 24));

    // Saturation (-100..100)
    var sat = 6;
    if (stats.avgSat < 0.16) sat = 16;
    else if (stats.avgSat > 0.44) sat = -10;
    if (stats.skinRatio > 0.12) sat = Math.min(sat, 8);
    sat = Math.round(clamp(sat, -22, 24));

    var vignette = stats.scene.indexOf("night") === 0 ? 22 : (stats.scene.indexOf("portrait") === 0 ? 12 : 8);
    var grain = isPro ? (stats.scene.indexOf("night") === 0 ? 16 : 8) : 0;
    var bloom = isPro ? (stats.scene === "night_neon" ? 26 : (stats.backlit ? 18 : 6)) : 0;

    return {
      intensity: 78,
      exposure: exposure,
      temp: temp,
      contrast: contrast,
      sat: sat,
      vignette: vignette,
      grain: grain,
      bloom: bloom,
    };
  }

  function buildLocalDirector(stats, isPro) {
    var ranked = rankAllLuts(stats);
    var base = computeBaseSliders(stats, isPro);

    var best = ranked[0] ? ranked[0].lut : { id: "kodak-portra-400", name: "Kodak Portra 400" };
    var filmPick = null, brightPick = null;
    for (var i = 0; i < ranked.length; i++) {
      var item = ranked[i];
      if (!filmPick && item.lut.id !== best.id && item.isFilm && !item.isBw) filmPick = item.lut;
      if (!brightPick && item.lut.id !== best.id && (!filmPick || item.lut.id !== filmPick.id) && item.isBright && !item.isBw) brightPick = item.lut;
      if (filmPick && brightPick) break;
    }
    if (!filmPick) filmPick = (ranked[1] && ranked[1].lut) || best;
    if (!brightPick) brightPick = (ranked[2] && ranked[2].lut) || best;

    var variants = [
      {
        label: "1. Tự nhiên chuẩn",
        lut: best.id,
        lutName: best.name,
        intensity: 76,
        exposure: base.exposure,
        temp: base.temp,
        contrast: base.contrast,
        sat: base.sat,
        vignette: Math.max(0, base.vignette - 4),
        grain: isPro ? Math.min(8, base.grain) : 0,
        bloom: isPro ? Math.min(10, base.bloom) : 0,
      },
      {
        label: "2. Film / Điện ảnh",
        lut: filmPick.id,
        lutName: filmPick.name,
        intensity: 88,
        exposure: clamp(base.exposure - 1, -14, 14),
        temp: clamp(base.temp + 6, -45, 45),
        contrast: clamp(base.contrast + 7, -30, 32),
        sat: clamp(base.sat - 2, -30, 30),
        vignette: clamp(base.vignette + 14, 0, 48),
        grain: isPro ? clamp(base.grain + 12, 0, 30) : 0,
        bloom: isPro ? clamp(base.bloom + 14, 0, 38) : 0,
      },
      {
        label: "3. Sáng trong nổi bật",
        lut: brightPick.id,
        lutName: brightPick.name,
        intensity: 84,
        exposure: clamp(base.exposure + 2, -14, 14),
        temp: clamp(base.temp - 4, -45, 45),
        contrast: clamp(base.contrast + 4, -30, 32),
        sat: clamp(base.sat + 10, -30, 34),
        vignette: Math.max(0, base.vignette - 6),
        grain: 0,
        bloom: isPro ? clamp(base.bloom + 8, 0, 30) : 0,
      },
    ];

    return {
      source: "local",
      model: "On-Device AI (429 LUTs)",
      scene: stats.sceneVi,
      reason: "Tự động phân tích khung hình " + stats.sceneVi.toLowerCase() + " & chọn LUT tối ưu từ 429 màu.",
      topCandidates: ranked.slice(0, 36).map(function (r) {
        return { id: r.lut.id, name: r.lut.name, group: r.lut.group || r.lut.cat || "" };
      }),
      active: variants[0],
      variants: variants,
    };
  }

  // ---------------- 3. Cloud Vision AI Mapping ----------------
  function mapOneCloudLook(g, fallback, isPro, labelOverride) {
    if (!g || typeof g !== "object") return fallback;
    var lutId = (g.lutId && findLut(g.lutId)) ? g.lutId : (g.lut && findLut(g.lut) ? g.lut : fallback.lut);
    var lutObj = findLut(lutId);
    var expVal = (typeof g.exposure === "number")
      ? Math.round(clamp(g.exposure * 10, -14, 14))
      : fallback.exposure;
    var tempRaw = (typeof g.temp === "number") ? g.temp : (typeof g.temperature === "number" ? g.temperature : null);
    var tempVal = (tempRaw !== null)
      ? Math.round(clamp(tempRaw * 1.4, -65, 65))
      : fallback.temp;
    var conVal = (typeof g.contrast === "number")
      ? Math.round(clamp(g.contrast * 0.65, -35, 35))
      : fallback.contrast;
    var satRaw = (typeof g.saturation === "number" ? g.saturation : 0) + (typeof g.vibrance === "number" ? g.vibrance * 0.55 : 0);
    var satVal = (typeof g.saturation === "number" || typeof g.vibrance === "number")
      ? Math.round(clamp(satRaw, -40, 42))
      : fallback.sat;
    var vigVal = (typeof g.vignette === "number")
      ? Math.round(clamp(g.vignette, 0, 52))
      : fallback.vignette;
    var grainVal = isPro
      ? ((typeof g.grain === "number") ? Math.round(clamp(g.grain, 0, 32)) : fallback.grain)
      : 0;
    var bloomVal = isPro
      ? ((typeof g.halation === "number") ? Math.round(clamp(g.halation * 0.7, 0, 38)) : ((typeof g.mist === "number") ? Math.round(clamp(g.mist * 0.65, 0, 34)) : fallback.bloom))
      : 0;
    var intensityVal = (typeof g.lutIntensity === "number")
      ? Math.round(clamp(g.lutIntensity, 35, 100))
      : fallback.intensity;

    return {
      label: labelOverride || g.label || g.name || fallback.label,
      lut: lutId,
      lutName: lutObj ? lutObj.name : fallback.lutName,
      intensity: intensityVal,
      exposure: expVal,
      temp: tempVal,
      contrast: conVal,
      sat: satVal,
      vignette: vigVal,
      grain: grainVal,
      bloom: bloomVal,
    };
  }

  function mapCloudGradeToCam(cloudData, localResult, isPro) {
    if (!cloudData || !cloudData.grade) return localResult;
    var g = cloudData.grade;
    var primary = mapOneCloudLook(g, localResult.variants[0], isPro, "1. AI Chuẩn đẹp");
    var outVariants = [primary];

    if (Array.isArray(g.variants) && g.variants.length) {
      for (var i = 0; i < Math.min(3, g.variants.length); i++) {
        var fb = localResult.variants[i] || localResult.variants[0];
        var mergedVar = Object.assign({}, g, g.variants[i]);
        var mapped = mapOneCloudLook(mergedVar, fb, isPro);
        if (i === 0) outVariants[0] = mapped;
        else outVariants.push(mapped);
      }
    }
    while (outVariants.length < 3) {
      outVariants.push(localResult.variants[outVariants.length]);
    }

    return {
      source: "cloud",
      model: cloudData.model || "Cloud Vision AI",
      scene: g.scene || localResult.scene,
      reason: g.reason || localResult.reason,
      active: outVariants[0],
      variants: outVariants.slice(0, 3),
    };
  }

  function getSavedGeminiKey() {
    try { return (localStorage.getItem(LS_GEMINI_KEY) || "").trim(); } catch (e) { return ""; }
  }

  function requestCloudVision(source, stats, localResult, isPro) {
    var imageBase64 = captureJpegBase64(source, 384);
    if (!imageBase64 || typeof fetch !== "function") {
      return Promise.resolve(localResult);
    }

    var headers = { "Content-Type": "application/json" };
    var key = getSavedGeminiKey();
    if (key) headers["X-Gemini-Key"] = key;

    var payload = {
      prompt: "Tự động phân tích khung hình camera trực tiếp và chọn LUT đẹp nhất cùng toàn bộ thông số phơi sáng, nhiệt độ màu, tương phản, bão hoà và 3 biến thể màu cho NDLPro Cam.",
      imageBase64: imageBase64,
      env: stats,
      lutCatalog: localResult.topCandidates || [],
      cameraHint: "NDLPro Cam Android",
    };

    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 12000) : 0;

    return fetch(API_ENDPOINT, {
      method: "POST",
      headers: headers,
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined,
    })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.ok || !data.grade) return localResult;
        return mapCloudGradeToCam(data, localResult, isPro);
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        return localResult;
      });
  }

  // ---------------- 4. Main Entry ----------------
  function optimizeFrame(source, opts) {
    opts = opts || {};
    var isPro = opts.isPro !== false;
    var stats = analyzeSource(source);
    if (!stats) {
      return Promise.reject(new Error("Camera chưa sẵn sàng"));
    }
    var localResult = buildLocalDirector(stats, isPro);
    if (typeof opts.onInstant === "function") {
      try { opts.onInstant(localResult); } catch (e) {}
    }
    if (opts.useCloud === false) {
      return Promise.resolve(localResult);
    }
    return requestCloudVision(source, stats, localResult, isPro);
  }

  global.NDLProCamAI = {
    analyzePixels: analyzePixels,
    analyzeSource: analyzeSource,
    rankAllLuts: rankAllLuts,
    buildLocalDirector: buildLocalDirector,
    mapCloudGradeToCam: mapCloudGradeToCam,
    optimizeFrame: optimizeFrame,
    API_ENDPOINT: API_ENDPOINT,
  };
})(typeof window !== "undefined" ? window : globalThis);
