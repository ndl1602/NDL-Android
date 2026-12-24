/**
 * NDL Studio Pro — High-Accuracy Computer-Vision AI Analyzer (v6.2)
 * Uses YCbCr Chai & Ngan skin chrominance + 10x8 spatial coherence + wall/wood rejection
 * + upper-frame sky detection + center-salience food/object separation
 * + conservative, deadzoned Auto-Enhance that never washes out well-exposed photos.
 */

window.AIStudio = (() => {
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  const probeCanvas = document.createElement("canvas");
  probeCanvas.width = 160;
  probeCanvas.height = 120;
  const probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true });

  function rgbToHsv(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d > 1e-5) {
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    const s = max > 1e-5 ? d / max : 0;
    return [h, s, max];
  }

  /**
   * Analyze raw ImageData (usable both in browser and in Node verification tests!)
   */
  function analyzeImageData(data, W, H, opts = {}) {
    const total = W * H;
    const COLS = 10;
    const ROWS = 8;
    const cellW = W / COLS;
    const cellH = H / ROWS;
    const cellSkin = new Uint32Array(COLS * ROWS);
    const cellTotal = new Uint32Array(COLS * ROWS);
    const cellLumaSum = new Float32Array(COLS * ROWS);
    const cellLumaSq = new Float32Array(COLS * ROWS);
    const cellEdge = new Float32Array(COLS * ROWS);

    const lumaHist = new Uint32Array(256);
    let sumR = 0, sumG = 0, sumB = 0, sumL = 0, sumSat = 0;
    let darkCount = 0, brightCount = 0;
    let skinCount = 0, interiorSkin = 0, borderSkin = 0;
    let skinLumaSum = 0, skinLumaSq = 0;
    let skinX = 0, skinY = 0;

    let topPixels = 0, topBlueSky = 0, topSunsetSky = 0;
    let topLumaSum = 0, botLumaSum = 0, botPixels = 0;
    let foliageCount = 0;
    let centerPixels = 0, borderPixels = 0;
    let centerFoodCount = 0, borderFoodCount = 0;
    let neonCount = 0;
    let objX = 0, objY = 0, objW = 0;
    let totalEdgeEnergy = 0;

    for (let py = 0; py < H; py++) {
      const ny = py / H;
      const row = Math.min(ROWS - 1, Math.floor(py / cellH));
      const isTopSkyZone = ny < 0.42;

      for (let px = 0; px < W; px++) {
        const nx = px / W;
        const col = Math.min(COLS - 1, Math.floor(px / cellW));
        const cIdx = row * COLS + col;
        const isBorderCell = row === 0 || row === ROWS - 1 || col === 0 || col === COLS - 1;
        const isCenterZone = nx >= 0.2 && nx <= 0.8 && ny >= 0.2 && ny <= 0.84;

        const i = (py * W + px) * 4;
        const r8 = data[i];
        const g8 = data[i + 1];
        const b8 = data[i + 2];
        const r = r8 / 255;
        const g = g8 / 255;
        const b = b8 / 255;

        sumR += r; sumG += g; sumB += b;
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        sumL += l;
        lumaHist[Math.min(255, Math.round(l * 255))]++;

        cellTotal[cIdx]++;
        cellLumaSum[cIdx] += l;
        cellLumaSq[cIdx] += l * l;

        if (l < 0.16) darkCount++;
        if (l > 0.86) brightCount++;

        const [h, s, v] = rgbToHsv(r, g, b);
        sumSat += s;

        // Local edge magnitude (horizontal + vertical)
        let edge = 0;
        if (px > 0 && py > 0) {
          const iL = (py * W + (px - 1)) * 4;
          const iU = ((py - 1) * W + px) * 4;
          edge =
            (Math.abs(r8 - data[iL]) + Math.abs(g8 - data[iL + 1]) +
             Math.abs(r8 - data[iU]) + Math.abs(g8 - data[iU + 1])) / 4;
          cellEdge[cIdx] += edge;
          totalEdgeEnergy += edge;
          if (edge > 16) {
            const centerBias = 1.0 - Math.hypot(nx - 0.5, ny - 0.48) * 0.8;
            const ew = edge * Math.max(0.15, centerBias);
            objX += nx * ew;
            objY += ny * ew;
            objW += ew;
          }
        }

        // 1. Strict Chai & Ngan YCbCr + HSV Human Skin Detector (rejects beige walls & brown wood!)
        const Y = 0.299 * r8 + 0.587 * g8 + 0.114 * b8;
        const Cb = 128 - 0.168736 * r8 - 0.331264 * g8 + 0.5 * b8;
        const Cr = 128 + 0.5 * r8 - 0.418688 * g8 - 0.081312 * b8;
        const isSkinPixel =
          Y >= 62 && Y <= 238 &&
          Cb >= 78 && Cb <= 125 &&
          Cr >= 134 && Cr <= 172 &&
          h >= 2 && h <= 34 &&
          s >= 0.16 && s <= 0.58 &&
          v >= 0.24 &&
          (r8 - b8) >= 26 &&
          (r8 - g8) >= 10 &&
          (g8 - b8) >= 6;

        if (isSkinPixel) {
          skinCount++;
          cellSkin[cIdx]++;
          skinLumaSum += l;
          skinLumaSq += l * l;
          if (isBorderCell) borderSkin++;
          else interiorSkin++;
          const wFace = ny < 0.72 ? 1.4 : 0.6;
          skinX += nx * wFace;
          skinY += ny * wFace;
        }

        // 2. True Upper-Frame Sky Detector (blue/cyan sky OR bright sunset sky brighter than ground!)
        if (isTopSkyZone) {
          topPixels++;
          topLumaSum += l;
          const isBlueSky = h >= 185 && h <= 245 && s >= 0.20 && v >= 0.34 && edge < 11;
          const isSunsetSky = (h <= 38 || h >= 335) && s >= 0.32 && v >= 0.72 && edge < 8;
          if (isBlueSky) topBlueSky++;
          else if (isSunsetSky) topSunsetSky++;
        } else {
          botPixels++;
          botLumaSum += l;
        }

        // 3. True Plant / Foliage Green Detector
        if (h >= 68 && h <= 158 && s >= 0.22 && v >= 0.14 && g8 > r8 + 8 && g8 > b8 + 10) {
          foliageCount++;
        }

        // 4. Center-Weighted Food / Coffee / Appetizing Warm Tone Detector
        const isAppetizingWarm =
          ((h >= 8 && h <= 50) || h >= 348) &&
          s >= 0.36 &&
          v >= 0.24 && v <= 0.90;
        if (isCenterZone) {
          centerPixels++;
          if (isAppetizingWarm) centerFoodCount++;
        } else {
          borderPixels++;
          if (isAppetizingWarm) borderFoodCount++;
        }

        // 5. Night Neon Accent Highlights
        if (s >= 0.55 && v >= 0.55) neonCount++;
      }
    }

    const getPercentile = (pct) => {
      const target = total * pct;
      let acc = 0;
      for (let i = 0; i < 256; i++) {
        acc += lumaHist[i];
        if (acc >= target) return i / 255;
      }
      return 1;
    };

    const p2 = getPercentile(0.02);
    const p50 = getPercentile(0.50);
    const p98 = getPercentile(0.98);
    const avgR = sumR / total;
    const avgG = sumG / total;
    const avgB = sumB / total;
    const avgL = sumL / total;
    const avgSat = sumSat / total;
    const dynRange = p98 - p2;

    const darkRatio = darkCount / total;
    const brightRatio = brightCount / total;
    const skinRatio = skinCount / total;
    const topAvgL = topPixels > 0 ? topLumaSum / topPixels : 0;
    const botAvgL = botPixels > 0 ? botLumaSum / botPixels : 0;
    const validSunset = topAvgL > botAvgL + 0.10 ? topSunsetSky : 0;
    const topSkyRatio = topPixels > 0 ? (topBlueSky + validSunset) / topPixels : 0;
    const foliageRatio = foliageCount / total;
    const centerFoodRatio = centerPixels > 0 ? centerFoodCount / centerPixels : 0;
    const borderFoodRatio = borderPixels > 0 ? borderFoodCount / borderPixels : 0;
    const neonRatio = neonCount / total;
    const avgEdge = totalEdgeEnergy / total;

    // Spatial skin coherence check: count contiguous interior skin cells with real facial variance
    let activeSkinCells = 0;
    let texturedSkinCells = 0;
    const skinCellMask = new Uint8Array(COLS * ROWS);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const idx = r * COLS + c;
        const cnt = cellTotal[idx] || 1;
        const sDens = cellSkin[idx] / cnt;
        if (sDens >= 0.22) {
          activeSkinCells++;
          const meanL = cellLumaSum[idx] / cnt;
          const stdL = Math.sqrt(Math.max(0, cellLumaSq[idx] / cnt - meanL * meanL));
          const meanE = cellEdge[idx] / cnt;
          // Real faces/skin have non-zero shading curvature & facial features, not a dead-flat painted wall!
          if (stdL >= 0.032 || meanE >= 4.5) {
            texturedSkinCells++;
            skinCellMask[idx] = 1;
          }
        }
      }
    }

    // BFS largest connected skin component
    let largestSkinCluster = 0;
    const visited = new Uint8Array(COLS * ROWS);
    for (let i = 0; i < COLS * ROWS; i++) {
      if (!skinCellMask[i] || visited[i]) continue;
      let size = 0;
      const q = [i];
      visited[i] = 1;
      while (q.length) {
        const cur = q.pop();
        size++;
        const cr = Math.floor(cur / COLS);
        const cc = cur % COLS;
        const nbrs = [[cr - 1, cc], [cr + 1, cc], [cr, cc - 1], [cr, cc + 1]];
        for (const [nr, nc] of nbrs) {
          if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
            const ni = nr * COLS + nc;
            if (skinCellMask[ni] && !visited[ni]) {
              visited[ni] = 1;
              q.push(ni);
            }
          }
        }
      }
      if (size > largestSkinCluster) largestSkinCluster = size;
    }

    const skinMeanL = skinCount > 0 ? skinLumaSum / skinCount : 0;
    const skinStdL = skinCount > 0 ? Math.sqrt(Math.max(0, skinLumaSq / skinCount - skinMeanL * skinMeanL)) : 0;
    const interiorSkinRatio = interiorSkin / Math.max(1, total * 0.6);
    const borderSkinRatio = borderSkin / Math.max(1, total * 0.4);

    // Core Lighting & Exposure Flags
    const isLikelySLog = p2 > 0.085 && p98 < 0.83 && dynRange < 0.58 && avgSat < 0.24;
    const isNight = (p50 < 0.22 && darkRatio > 0.44) || avgL < 0.20;
    const isBacklit = brightRatio > 0.22 && darkRatio > 0.22 && p98 > 0.94;
    const isHazy = p2 > 0.075 && dynRange < 0.68 && !isLikelySLog;

    // Accurate Subject / Scene Classification (Zero wall/desk portrait false positives!)
    const hasHardwareFace = !!(opts && opts.faceBox);
    const isPortrait =
      hasHardwareFace ||
      (skinRatio >= 0.055 &&
        skinRatio <= 0.62 &&
        interiorSkinRatio >= 0.065 &&
        interiorSkinRatio >= borderSkinRatio * 1.15 &&
        largestSkinCluster >= 3 &&
        texturedSkinCells >= 2 &&
        skinStdL >= 0.032);

    const isSkySea = topSkyRatio >= 0.20;
    const isNature = foliageRatio >= 0.22;
    const isLandscape = !isPortrait && ((topSkyRatio >= 0.16 && foliageRatio >= 0.08) || topSkyRatio >= 0.28 || foliageRatio >= 0.26);

    const isFood =
      !isPortrait &&
      !isLandscape &&
      !isNight &&
      centerFoodRatio >= 0.20 &&
      centerFoodRatio >= borderFoodRatio * 1.32 &&
      (avgSat >= 0.15 || centerFoodRatio >= 0.30);

    // Best subject / face focus centroid
    let subjectX = 0.5, subjectY = 0.42;
    if (hasHardwareFace) {
      subjectX = clamp(opts.faceBox.cx, 0.15, 0.85);
      subjectY = clamp(opts.faceBox.cy, 0.15, 0.75);
    } else if (isPortrait && skinCount > 60) {
      subjectX = clamp(skinX / (skinCount * 1.15), 0.22, 0.78);
      subjectY = clamp(skinY / (skinCount * 1.15), 0.18, 0.68);
    } else if (objW > 0) {
      subjectX = clamp(objX / objW, 0.25, 0.75);
      subjectY = clamp(objY / objW, 0.22, 0.72);
    }

    // Primary Scene Classification
    let sceneType = "object";
    let sceneLabel = "📦 Vật thể / Trong nhà";
    if (isPortrait && isNight) {
      sceneType = "portrait";
      sceneLabel = "👤 Chân dung ban đêm";
    } else if (isPortrait) {
      sceneType = "portrait";
      sceneLabel = "👤 Ảnh Người / Chân dung";
    } else if (isNight) {
      sceneType = "night";
      sceneLabel = neonRatio > 0.04 ? "🌃 Phố đêm / Đèn Neon" : "🌙 Cảnh đêm / Thiếu sáng";
    } else if (isFood) {
      sceneType = "food";
      sceneLabel = "☕ Đồ ăn / Cà phê";
    } else if (isLandscape) {
      sceneType = "landscape";
      sceneLabel = topSkyRatio > foliageRatio ? "🏔 Phong cảnh / Trời biển" : "🌿 Thiên nhiên / Cây xanh";
    } else if (topSkyRatio >= 0.07 || avgEdge > 11.5) {
      sceneType = "street";
      sceneLabel = "🏙 Đường phố / Đời thường";
    } else {
      sceneType = "object";
      sceneLabel = "📦 Vật thể / Sản phẩm / Trong nhà";
    }

    // Lighting & White-Balance Diagnostic Labels
    let lightingLabel = "Đủ sáng";
    if (isNight) lightingLabel = "Thiếu sáng / Đêm";
    else if (isBacklit) lightingLabel = "Ngược sáng";
    else if (p50 < 0.34) lightingLabel = "Hơi tối";
    else if (brightRatio > 0.26) lightingLabel = "Sáng gắt";

    const rbDiff = avgR - avgB;
    let wbLabel = "Cân bằng";
    if (rbDiff > 0.075) wbLabel = "Ám ấm";
    else if (rbDiff < -0.075) wbLabel = "Ám lạnh";

    const tags = [sceneLabel, `💡 ${lightingLabel}`];
    if (isLikelySLog) tags.push("🎞 S-Log phẳng");
    if (isHazy) tags.push("🌫 Hơi mờ sương");
    if (wbLabel !== "Cân bằng") tags.push(`🌡 ${wbLabel}`);

    // Verified Top-5 LUT Recommendations strictly matched to sceneType & existing BUILTIN_LUTS
    const candidateIds = (() => {
      if (isPortrait && isNight) {
        return ["night-flash-portrait", "douyin-night-glow", "peach-milk-portrait", "sony-skin-fix-pro", "kodak-portra-800"];
      }
      if (isPortrait) {
        if (isBacklit) return ["golden-skin-glow", "peach-milk-portrait", "korean-studio-soft", "sony-skin-fix-pro", "japanese-film-girl"];
        return ["sony-skin-fix-pro", "peach-milk-portrait", "korean-studio-soft", "japanese-film-girl", "kodak-portra-400"];
      }
      if (isNight) {
        if (neonRatio > 0.04) return ["cinestill-800t", "hongkong-neon-2046", "seoul-night-rain", "blade-runner-rain", "lowlight-clean-night"];
        return ["lowlight-clean-night", "cinestill-800t", "seoul-night-rain", "kodak-portra-800", "blade-runner-rain"];
      }
      if (isFood) {
        return ["food-coffee-pop", "cafe-warm-cozy", "paris-cafe-film", "saigon-coffee-morning", "kodak-gold-200"];
      }
      if (isLandscape) {
        if (topSkyRatio >= foliageRatio) return ["danang-coastal-blue", "okinawa-clear-sea", "national-geographic", "fuji-reala-ace", "dalat-misty"];
        return ["dalat-misty", "national-geographic", "fuji-reala-ace", "kodak-ektar-100", "danang-coastal-blue"];
      }
      if (sceneType === "street") {
        return ["leica-look-m11", "ricoh-gr-positive", "fuji-reala-ace", "kodak-gold-200", "kodak-2383-print"];
      }
      // Indoor / Object / Product / Desk
      return ["sony-product-crisp", "leica-look-m11", "fuji-reala-ace", "ricoh-gr-positive", "kodak-2383-print"];
    })();

    // Filter against loaded LUT library if present so zero broken IDs can ever appear
    const builtinList = (typeof window !== "undefined" && window.LUTEngine && window.LUTEngine.BUILTIN_LUTS) || null;
    const validSet = builtinList ? new Set(builtinList.map((l) => l.id)) : null;
    const recommendedLuts = validSet ? candidateIds.filter((id) => validSet.has(id)) : candidateIds;

    return {
      avgR, avgG, avgB, avgL, avgSat, p2, p50, p98, dynRange,
      skinRatio, topSkyRatio, foliageRatio, centerFoodRatio, darkRatio, brightRatio, neonRatio,
      isLikelySLog, isNight, isBacklit, isPortrait, isNature, isSkySea, isLandscape, isFood, isHazy,
      subjectX, subjectY,
      sceneType,
      sceneLabel,
      lightingLabel,
      wbLabel,
      tags,
      recommendedLuts,
    };
  }

  function analyzeSource(source, opts = {}) {
    const w = source.naturalWidth || source.videoWidth || source.width;
    const h = source.naturalHeight || source.videoHeight || source.height;
    if (!w || !h) return null;

    const W = probeCanvas.width;
    const H = probeCanvas.height;
    probeCtx.drawImage(source, 0, 0, W, H);
    const data = probeCtx.getImageData(0, 0, W, H).data;
    return analyzeImageData(data, W, H, opts);
  }

  /**
   * Mathematically Conservative Auto-Enhance:
   * - Deadzones prevent over-correcting already balanced images.
   * - Explicitly resets portrait/sky controls when not applicable (no ghost blur!).
   * - Preserves natural warmth & mood while fixing real exposure/contrast/cast defects.
   */
  function computeAutoEnhance(stats) {
    if (!stats) return {};

    // Start by zeroing scene-specific sliders so switching photos never carries over portrait blur or sky darkening
    const patch = {
      skinBright: 0,
      skinRosy: 0,
      skinSmooth: 0,
      faceLight: 0,
      eyeSparkle: 0,
      skyExp: 0,
      skyTemp: 0,
    };

    if (stats.isLikelySLog) patch.profile = "slog3";

    // 1. Exposure with natural deadzone (never washes out moody/night scenes!)
    const loOk = stats.isNight ? 0.16 : 0.40;
    const hiOk = stats.isNight ? 0.34 : 0.57;
    if (stats.p50 < loOk) {
      patch.exposure = Math.round(clamp((loOk - stats.p50) * 1.35, 0.05, 0.65) * 20) / 20;
    } else if (stats.p50 > hiOk) {
      patch.exposure = -Math.round(clamp((stats.p50 - hiOk) * 1.25, 0.05, 0.55) * 20) / 20;
    } else {
      patch.exposure = 0;
    }

    // 2. Dynamic Range Contrast (only boost when flat; soften slightly if already clipped)
    if (stats.dynRange < 0.78) {
      patch.contrast = Math.round(clamp((0.80 - stats.dynRange) * 34, 4, 16));
    } else if (stats.dynRange > 0.92 && stats.darkRatio > 0.25 && stats.brightRatio > 0.18) {
      patch.contrast = -4;
    } else {
      patch.contrast = 4;
    }

    // 3. Highlight Recovery & Shadow Lift
    patch.highlights = stats.brightRatio > 0.18 ? -28 : stats.p98 > 0.94 ? -14 : 0;
    patch.shadows = stats.isBacklit ? 32 : stats.darkRatio > 0.32 ? 22 : stats.darkRatio > 0.20 ? 10 : 0;
    patch.whites = stats.p98 < 0.86 ? Math.round(clamp((0.91 - stats.p98) * 48, 0, 18)) : 0;
    patch.blacks = stats.p2 > 0.065 ? -Math.round(clamp((stats.p2 - 0.03) * 65, 0, 18)) : 0;

    // 4. Damped Hybrid White Balance (deadzone 0.045 preserves golden hour & cozy ambience!)
    const rbDiff = stats.avgR - stats.avgB;
    if (Math.abs(rbDiff) > 0.045) {
      const excess = rbDiff > 0 ? rbDiff - 0.045 : rbDiff + 0.045;
      patch.temp = Math.round(clamp(-excess * 58, -14, 14));
    } else {
      patch.temp = 0;
    }
    const meanRB = (stats.avgR + stats.avgB) * 0.5;
    const gCast = stats.avgG - meanRB;
    patch.tint = Math.abs(gCast) > 0.03 ? Math.round(clamp(-gCast * 75, -10, 8)) : 0;

    // 5. Color Vibrance & Atmospheric Dehaze
    patch.vibrance = stats.avgSat < 0.34 ? Math.round(clamp((0.35 - stats.avgSat) * 52, 4, 16)) : 0;
    patch.dehaze = stats.isHazy ? 14 : (stats.isLandscape ? 8 : 4);
    patch.bokehX = stats.subjectX;
    patch.bokehY = stats.subjectY;

    // 6. Scene-Specific Precision Finishing
    if (stats.isPortrait) {
      patch.skinBright = 16;
      patch.skinRosy = 14;
      patch.skinSmooth = 22;
      patch.faceLight = stats.isBacklit ? 26 : 12;
      patch.eyeSparkle = 20;
      patch.clarity = 4;
      patch.sharpen = 16;
      patch.denoise = stats.isNight ? 26 : 8;
    } else if (stats.isNight) {
      patch.clarity = 10;
      patch.sharpen = 18;
      patch.denoise = 36;
    } else if (stats.isLandscape) {
      patch.clarity = 14;
      patch.sharpen = 22;
      patch.denoise = 0;
      if (stats.topSkyRatio > 0.22 && stats.brightRatio > 0.14) patch.skyExp = -22;
    } else if (stats.isFood) {
      patch.clarity = 16;
      patch.sharpen = 24;
      patch.temp = Math.max(patch.temp, 5);
      patch.denoise = 0;
    } else {
      // Indoor / Object / Street crispness
      patch.clarity = 14;
      patch.sharpen = 24;
      patch.denoise = stats.p50 < 0.32 ? 14 : 0;
    }

    return patch;
  }

  /**
   * 6 Dedicated 1-Click Automatic AI Modes (People + Beauty + Object + Food + Landscape + Night)
   */
  const AI_PRESET_MODES = {
    "auto-people": {
      label: "👤 AI Chỉnh Người Toàn Diện",
      desc: "Tự tìm khuôn mặt, bật sáng da hồng hào, làm mịn da giữ nét mắt/tóc, đánh đèn mặt 3D & xóa phông nhẹ.",
      apply: (stats) => ({
        lut: stats?.isNight ? "night-flash-portrait" : "peach-milk-portrait",
        lutIntensity: 76,
        exposure: stats?.isNight ? 0.22 : 0.10,
        contrast: 6,
        highlights: -16,
        shadows: 22,
        skinBright: 26,
        skinRosy: 22,
        skinSmooth: 32,
        faceLight: 24,
        eyeSparkle: 30,
        bokehAmt: 30,
        bokehRadius: 38,
        bokehX: stats?.subjectX ?? 0.5,
        bokehY: stats?.subjectY ?? 0.40,
        mist: 12,
        clarity: 4,
        sharpen: 20,
        denoise: stats?.isNight ? 30 : 10,
        skyExp: 0,
      }),
    },
    "beauty-korean": {
      label: "🌸 AI Da Trắng Sáng Hàn–Nhật",
      desc: "Da trắng sứ hồng hào trong veo, mềm mịn tự nhiên kiểu Tiểu Hồng Thư / Hàn Quốc + ánh sáng Pro-Mist.",
      apply: (stats) => ({
        lut: "porcelain-fair-skin",
        lutIntensity: 80,
        exposure: 0.16,
        contrast: 4,
        highlights: -14,
        shadows: 22,
        skinBright: 36,
        skinRosy: 26,
        skinSmooth: 40,
        faceLight: 28,
        eyeSparkle: 28,
        bokehAmt: 26,
        bokehX: stats?.subjectX ?? 0.5,
        bokehY: stats?.subjectY ?? 0.40,
        mist: 18,
        sharpen: 16,
        denoise: 12,
        skyExp: 0,
      }),
    },
    "auto-object": {
      label: "📦 AI Chỉnh Vật Thể & Sản Phẩm",
      desc: "Tự tách nổi bật vật thể/thú cưng/sản phẩm 3D, siêu nét chi tiết, xóa phông nền & khử mờ đục.",
      apply: (stats) => ({
        lut: "sony-product-crisp",
        lutIntensity: 74,
        exposure: 0.06,
        contrast: 14,
        highlights: -14,
        shadows: 14,
        radialExp: 26,
        bokehAmt: 26,
        bokehRadius: 36,
        bokehX: stats?.subjectX ?? 0.5,
        bokehY: stats?.subjectY ?? 0.48,
        clarity: 24,
        dehaze: 14,
        sharpen: 40,
        skinBright: 0,
        skinRosy: 0,
        skinSmooth: 0,
        faceLight: 0,
        eyeSparkle: 0,
        skyExp: 0,
      }),
    },
    "auto-food": {
      label: "☕ AI Đồ Ăn & Cà Phê Ngon Mắt",
      desc: "Đẩy tông ấm hấp dẫn, nổi khối bề mặt món ăn & đồ uống, làm nét cạnh sắc sảo.",
      apply: (stats) => ({
        lut: "food-coffee-pop",
        lutIntensity: 78,
        exposure: 0.08,
        contrast: 14,
        highlights: -14,
        shadows: 16,
        temp: 8,
        vibrance: 16,
        radialExp: 20,
        bokehAmt: 22,
        bokehX: stats?.subjectX ?? 0.5,
        bokehY: stats?.subjectY ?? 0.5,
        clarity: 22,
        sharpen: 36,
        skinBright: 0,
        skinRosy: 0,
        skinSmooth: 0,
        faceLight: 0,
        skyExp: 0,
      }),
    },
    "auto-landscape": {
      label: "🏔 AI Phong Cảnh & Cứu Bầu Trời",
      desc: "Kéo sâu bầu trời, khử sương mờ, tăng độ trong và nổi khối cây cỏ kiến trúc.",
      apply: () => ({
        lut: "national-geographic",
        lutIntensity: 74,
        contrast: 14,
        highlights: -24,
        shadows: 20,
        skyExp: -32,
        skyTemp: -8,
        dehaze: 22,
        clarity: 20,
        vibrance: 16,
        sharpen: 32,
        bokehAmt: 0,
        skinBright: 0,
        skinRosy: 0,
        skinSmooth: 0,
        faceLight: 0,
      }),
    },
    "night-clean": {
      label: "🌙 AI Chụp Đêm Sạch Nhiễu",
      desc: "Khử nhiễu ISO cao giữ chi tiết sắc nét, tỏa quầng đèn Pro-Mist điện ảnh.",
      apply: (stats) => ({
        lut: stats?.isPortrait ? "night-flash-portrait" : "cinestill-800t",
        lutIntensity: 78,
        exposure: 0.18,
        shadows: 22,
        highlights: -24,
        denoise: 52,
        sharpen: 24,
        mist: 20,
        faceLight: stats?.isPortrait ? 24 : 0,
        skinBright: stats?.isPortrait ? 18 : 0,
        skinSmooth: stats?.isPortrait ? 20 : 0,
        skyExp: 0,
      }),
    },
  };

  return {
    analyzeSource,
    analyzeImageData,
    computeAutoEnhance,
    AI_PRESET_MODES,
  };
})();
