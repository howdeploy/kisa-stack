uniform float snow_time;
uniform float snow_wind;
uniform float snow_gust;
uniform float snow_opacity;
uniform vec2 snow_extent;
uniform vec2 snow_scroll;
uniform vec4 snow_pointer;
uniform float snow_win_count;
uniform float snow_puff_count;
uniform vec4 snow_win_rect[8];
uniform vec4 snow_win_cap0[8];
uniform vec4 snow_win_cap1[8];
uniform vec4 snow_floor[8];
uniform vec4 snow_puffs[32];

const float SNOW_TAU = 6.28318530718;
const float WIN_RADIUS = 10.0;

vec2 snowHash2(vec2 p) {
    vec3 h = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    h += dot(h, h.yzx + 33.33);
    return fract((h.xx + h.yz) * h.zy);
}

// Signed distance to a rounded window box (negative inside).
float sdRoundedBox(vec2 p, vec4 rect, float r) {
    vec2 halfSize = rect.zw * 0.5;
    vec2 center = rect.xy + halfSize;
    float radius = min(r, min(halfSize.x, halfSize.y));
    vec2 q = abs(p - center) - (halfSize - vec2(radius));
    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

// GLES 2.0-safe 32-bin floor height lookup (constant loop index only).
float sampleFloorHeight(float u) {
    float pos = clamp(u, 0.0, 1.0) * 31.0;
    float i0 = floor(pos);
    float i1 = min(31.0, i0 + 1.0);
    float frac = pos - i0;
    float h0 = 0.0;
    float h1 = 0.0;
    for (int i = 0; i < 8; i++) {
        float base = float(i) * 4.0;
        vec4 v = snow_floor[i];
        vec4 idx = vec4(base, base + 1.0, base + 2.0, base + 3.0);
        vec4 m0 = 1.0 - step(0.5, abs(idx - i0));
        vec4 m1 = 1.0 - step(0.5, abs(idx - i1));
        h0 += dot(v, m0);
        h1 += dot(v, m1);
    }
    float s = frac * frac * (3.0 - 2.0 * frac);
    return mix(h0, h1, s);
}

// Smooth 8-segment snowcap lookup along a window's top edge (t in 0..1).
float sampleWindowCap(float t, vec4 c0, vec4 c1) {
    float pos = clamp(t, 0.0, 1.0) * 7.0;
    float i0 = floor(pos);
    float i1 = min(7.0, i0 + 1.0);
    float frac = pos - i0;
    vec4 idx0 = vec4(0.0, 1.0, 2.0, 3.0);
    vec4 idx1 = vec4(4.0, 5.0, 6.0, 7.0);
    float h0 = dot(c0, 1.0 - step(0.5, abs(idx0 - i0)))
             + dot(c1, 1.0 - step(0.5, abs(idx1 - i0)));
    float h1 = dot(c0, 1.0 - step(0.5, abs(idx0 - i1)))
             + dot(c1, 1.0 - step(0.5, abs(idx1 - i1)));
    float s = frac * frac * (3.0 - 2.0 * frac);
    return mix(h0, h1, s);
}

// Single-cell falling snow layer: jitter stays inside [0.22, 0.78], no 3x3 neighbor loop needed.
float fallingLayer(vec2 p, float cellSize, float fallScale, float windScale,
                   float minR, float maxR, float density, float seedOffset, float softPx) {
    vec2 flow = vec2(snow_scroll.x * windScale, snow_scroll.y * fallScale);
    vec2 q = (p - flow) / cellSize;
    vec2 cell = floor(q);
    vec2 seed = snowHash2(cell + vec2(seedOffset, seedOffset * 1.37));
    if (seed.x > density) return 0.0;

    float sway = 0.14 * sin(snow_time * (1.1 + seed.y * 0.9) + seed.x * SNOW_TAU);
    vec2 center = vec2(
        clamp(0.28 + seed.x * 0.44 + sway, 0.22, 0.78),
        0.26 + seed.y * 0.48
    );
    vec2 delta = (fract(q) - center) * cellSize;
    float radius = mix(minR, maxR, fract(seed.x * 19.3 + seed.y * 7.1));
    float dist = length(delta);
    float core = 1.0 - smoothstep(radius - softPx, radius + softPx, dist);
    float shimmer = 0.85 + 0.15 * sin(snow_time * 2.4 + seed.y * 23.0);
    return core * shimmer;
}

// Crisp wind-swept spindrift grains (hash-based individual particles, zero periodic stripes).
float spindriftGrains(vec2 p, float cellX, float cellY, float speedMul, float density, float seedOffset) {
    float dir = snow_wind >= 0.0 ? 1.0 : -1.0;
    float driftX = snow_scroll.x * speedMul + dir * snow_time * (65.0 + snow_gust * 190.0);
    float driftY = -snow_time * 12.0;
    vec2 q = vec2((p.x - driftX) / cellX, (p.y - driftY) / cellY);
    vec2 cell = floor(q);
    vec2 seed = snowHash2(cell + vec2(seedOffset, seedOffset * 2.13));
    if (seed.x > density) return 0.0;

    vec2 center = vec2(0.22 + seed.x * 0.56, 0.25 + seed.y * 0.50);
    vec2 d = (fract(q) - center) * vec2(cellX, cellY);
    // Elongate slightly along horizontal wind direction so grains look fast & powdery.
    float stretchX = 0.34 + 0.18 * (1.0 - snow_gust);
    vec2 sd = vec2(d.x * stretchX, d.y * 1.15);
    float r = mix(1.0, 2.0, seed.y);
    return (1.0 - smoothstep(r - 0.65, r + 0.65, length(sd))) * mix(0.55, 1.0, fract(seed.x * 31.7));
}

vec4 shader_main(EffectContext effect) {
    vec2 extent = max(snow_extent, vec2(1.0));
    vec2 p = (effect.texture_uv * effect.texture_size_px - effect.content_rect_px.xy)
        / max(effect.content_rect_px.zw, vec2(1.0)) * extent;

    float opacity = clamp(snow_opacity, 0.0, 1.0);
    if (opacity <= 0.001) {
        return vec4(0.0);
    }

    // Subtle cursor breeze displaces nearby falling flakes.
    vec2 toCursor = p - snow_pointer.xy;
    float cursorDist2 = dot(toCursor, toCursor);
    vec2 breeze = vec2(0.0);
    if (cursorDist2 < 14400.0 && cursorDist2 > 1.0) {
        float push = 1.0 - sqrt(cursorDist2) / 120.0;
        breeze = normalize(toCursor) * (push * push * 14.0)
               + snow_pointer.zw * (push * 0.025);
    }

    // Front-to-back window pass: rounded-corner occlusion + curved top-edge snowcaps.
    float occluded = 0.0;
    float capAlpha = 0.0;
    float capShade = 0.0;
    float capShadow = 0.0;

    for (int i = 0; i < 8; i++) {
        if (float(i) >= snow_win_count) break;
        vec4 rect = snow_win_rect[i];
        if (rect.z <= 2.0 || rect.w <= 2.0) continue;

        float isEdgeToEdge = step(extent.x - 2.0, rect.z) * step(rect.x, 2.0) * step(rect.y, 2.0);
        float radius = mix(WIN_RADIUS, 0.0, isEdgeToEdge);
        radius = min(radius, min(rect.z, rect.w) * 0.5);

        // Evaluate curved snowcap in the thin band around this window's top edge (and rounded shoulders).
        if (occluded < 0.5 && p.x >= rect.x - 2.0 && p.x <= rect.x + rect.z + 2.0
            && p.y >= rect.y - 20.0 && p.y <= rect.y + radius + 8.0) {
            float edgePx = min(p.x - rect.x, rect.x + rect.z - p.x);
            // Exact circular arc drop of the window's rounded top corners.
            float cx = max(0.0, radius - max(edgePx, 0.0));
            float cornerDrop = radius > 0.5
                ? (radius - sqrt(max(0.0, radius * radius - cx * cx)))
                : 0.0;
            float surfaceY = rect.y + cornerDrop;

            float t = clamp((p.x - rect.x) / rect.z, 0.0, 1.0);
            float h = sampleWindowCap(t, snow_win_cap0[i], snow_win_cap1[i]);
            if (h > 0.25) {
                // Smoothly taper along the rounded corner shoulder so snow never overhangs into air.
                float endTaper = smoothstep(0.0, radius + 5.0, edgePx);
                float ripple = 0.85 * sin(p.x * 0.065 + float(i) * 1.9)
                             + 0.45 * sin(p.x * 0.17 - float(i) * 3.1);
                float topH = max(0.0, (h + ripple * clamp(h * 0.12, 0.0, 1.0)) * endTaper);
                float lip = min(2.4, topH * 0.28);

                float dy = surfaceY - p.y; // > 0 above curved top edge, < 0 onto top border
                float topMask = 1.0 - smoothstep(topH - 1.4, topH + 1.1, dy);
                float botMask = smoothstep(-lip - 1.3, -lip + 0.9, dy);
                float mask = topMask * botMask * smoothstep(0.15, 0.85, topH);

                if (mask > capAlpha) {
                    capAlpha = mask;
                    capShade = clamp((dy + lip) / max(topH + lip, 1.0), 0.0, 1.0);
                }

                // Contact shadow clipped cleanly to the rounded window interior.
                float boxSdf = sdRoundedBox(p, rect, radius);
                float insideWin = 1.0 - smoothstep(-0.75, 0.75, boxSdf);
                float sh = exp(-max(0.0, -(dy + lip * 0.5)) * 0.55)
                         * step(dy, 0.5) * smoothstep(0.5, 3.0, topH) * endTaper * insideWin * 0.16;
                capShadow = max(capShadow, sh);
            }
        }

        // Exact rounded-box occlusion for lower-z windows and far background snow.
        if (p.x >= rect.x && p.x <= rect.x + rect.z
            && p.y >= rect.y && p.y <= rect.y + rect.w) {
            if (sdRoundedBox(p, rect, radius) <= 0.0) {
                occluded = 1.0;
            }
        }
    }

    // Falling snow: 3 lightweight single-cell layers.
    vec2 sp = p - breeze;
    float fall = 0.0;
    if (occluded < 0.5) {
        fall += fallingLayer(p, 58.0, 0.45, 0.35, 1.0, 1.8, 0.42, 11.3, 0.75) * 0.44;
    }
    float mid = fallingLayer(sp, 86.0, 0.78, 0.72, 1.5, 2.7, 0.35, 37.9, 0.95);
    float near = fallingLayer(sp, 148.0, 1.18, 1.15, 2.3, 4.1, 0.23, 71.1, 1.45);
    float overWinScale = mix(1.0, 0.42, occluded);
    fall += (mid * 0.68 + near * 0.78) * overWinScale;
    fall = clamp(fall, 0.0, 0.92);

    // Bottom-of-monitor snowbank + crisp hash-based windblown spindrift grains (no stripes!).
    float floorAlpha = 0.0;
    float floorShade = 0.0;
    float spindrift = 0.0;
    float fromBottom = extent.y - p.y;
    if (fromBottom <= 54.0) {
        float u = p.x / extent.x;
        float fh = sampleFloorHeight(u);
        float micro = 1.1 * sin(p.x * 0.032 + 0.7)
                    + 0.55 * sin(p.x * 0.089 - snow_wind * 0.6);
        float driftH = max(0.0, fh + micro * clamp(fh * 0.08, 0.0, 1.0));
        if (driftH > 0.25) {
            floorAlpha = (1.0 - smoothstep(driftH - 1.6, driftH + 1.3, fromBottom))
                       * smoothstep(0.15, 1.0, driftH);
            floorShade = clamp(fromBottom / max(driftH, 1.0), 0.0, 1.0);
        }

        // Individual wind-swept snow grains skimming off the crest during wind/gusts.
        float windAmp = clamp(abs(snow_wind) * 0.35 + snow_gust * 0.95, 0.0, 1.0);
        if (windAmp > 0.12 && driftH > 2.5) {
            float lift = fromBottom - driftH;
            if (lift > -2.0 && lift < 28.0) {
                float band = exp(-max(0.0, lift) * 0.13) * smoothstep(-2.0, 1.5, lift);
                float g1 = spindriftGrains(p, 46.0, 12.0, 3.8, 0.52, 13.7);
                float g2 = spindriftGrains(p, 74.0, 18.0, 5.4, 0.42, 41.3);
                spindrift = band * clamp(g1 * 0.75 + g2 * 0.65, 0.0, 1.0)
                          * windAmp * smoothstep(2.5, 10.0, driftH) * 0.85;
            }
        }
    }

    // Cursor-brushed, window-shed, and wind-lifted snow particle clusters (32 slots x 5 flakes).
    float puffAlpha = 0.0;
    for (int i = 0; i < 32; i++) {
        if (float(i) >= snow_puff_count) break;
        vec4 puff = snow_puffs[i];
        if (puff.w <= 0.01) continue;
        vec2 d = p - puff.xy;
        float spread = puff.z;
        if (abs(d.x) > spread * 1.8 || abs(d.y) > spread * 1.8) continue;

        float fi = float(i);
        float spin = snow_time * (2.2 + mod(fi, 4.0) * 0.55) + fi * 1.7;
        float c = cos(spin), s = sin(spin);
        mat2 rot = mat2(c, -s, s, c);

        // 5 distinct bright flakes scattered around the falling cluster center.
        vec2 o0 = vec2(0.0, 0.0);
        vec2 o1 = rot * vec2(0.52, 0.24) * spread;
        vec2 o2 = rot * vec2(-0.48, 0.36) * spread;
        vec2 o3 = rot * vec2(0.18, -0.58) * spread;
        vec2 o4 = rot * vec2(-0.56, -0.34) * spread;

        float fr = clamp(spread * 0.26, 1.6, 3.8);
        float f0 = 1.0 - smoothstep(fr * 0.45, fr * 1.15, length(d - o0));
        float f1 = 1.0 - smoothstep(fr * 0.35, fr * 0.95, length(d - o1));
        float f2 = 1.0 - smoothstep(fr * 0.35, fr * 0.90, length(d - o2));
        float f3 = 1.0 - smoothstep(fr * 0.30, fr * 0.85, length(d - o3));
        float f4 = 1.0 - smoothstep(fr * 0.30, fr * 0.80, length(d - o4));

        float cluster = max(f0, max(max(f1, f2), max(f3 * 0.9, f4 * 0.85)));
        puffAlpha = max(puffAlpha, cluster * puff.w);
    }

    // Combine layers with crisp snow color + subtle cool ice shading on drifts.
    vec3 snowBase = vec3(0.89, 0.935, 0.99);
    vec3 snowTop  = vec3(0.995, 0.998, 1.0);
    vec3 flakeCol = vec3(0.985, 0.995, 1.0);

    vec3 rgb = vec3(0.0);
    float a = 0.0;

    // 1. Falling snow + spindrift grains + brushed/shed snow clusters.
    float airA = clamp(fall + spindrift + puffAlpha * 0.95, 0.0, 0.98);
    rgb = flakeCol * airA;
    a = airA;

    // 2. Contact shadow under window snowcap.
    if (capShadow > 0.001) {
        vec3 shCol = vec3(0.10, 0.16, 0.26);
        rgb = shCol * capShadow + rgb * (1.0 - capShadow);
        a = capShadow + a * (1.0 - capShadow);
    }

    // 3. Window snowcap.
    if (capAlpha > 0.001) {
        vec3 cCol = mix(snowBase, snowTop, smoothstep(0.15, 0.92, capShade));
        float ca = capAlpha * 0.94;
        rgb = cCol * ca + rgb * (1.0 - ca);
        a = ca + a * (1.0 - ca);
    }

    // 4. Monitor bottom snowbank.
    if (floorAlpha > 0.001) {
        vec3 fCol = mix(snowBase, snowTop, smoothstep(0.20, 0.95, floorShade));
        float fa = floorAlpha * 0.95;
        rgb = fCol * fa + rgb * (1.0 - fa);
        a = fa + a * (1.0 - fa);
    }

    // ShojiWM's shaderInput wrapper premultiplies color.rgb *= color.a automatically,
    // so return straight (non-premultiplied) RGBA here.
    float outAlpha = clamp(a * opacity, 0.0, 1.0);
    vec3 straightRgb = a > 0.0001 ? clamp(rgb / a, 0.0, 1.0) : vec3(0.0);
    return vec4(straightRgb, outAlpha);
}
