uniform vec2 snow_cap_extent;
uniform vec4 snow_cap0;
uniform vec4 snow_cap1;

const float WIN_RADIUS = 10.0;
const float PADDING = 24.0;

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

vec4 shader_main(EffectContext effect) {
    vec4 base = texture2D(tex, effect.texture_uv);
    vec2 winSize = max(snow_cap_extent, vec2(1.0));
    vec2 dragExtent = winSize + vec2(PADDING * 2.0);
    vec2 scale = max(effect.content_rect_px.zw, vec2(1.0)) / dragExtent;
    vec2 p = (effect.texture_uv * effect.texture_size_px - effect.content_rect_px.xy)
           / scale - vec2(PADDING);

    float radius = min(WIN_RADIUS, min(winSize.x, winSize.y) * 0.5);
    if (p.x < -2.0 || p.x > winSize.x + 2.0 || p.y < -20.0 || p.y > radius + 8.0) {
        return base;
    }

    float edgePx = min(p.x, winSize.x - p.x);
    float cx = max(0.0, radius - max(edgePx, 0.0));
    float cornerDrop = radius > 0.5
        ? (radius - sqrt(max(0.0, radius * radius - cx * cx)))
        : 0.0;
    float surfaceY = cornerDrop;

    float t = clamp(p.x / winSize.x, 0.0, 1.0);
    float h = sampleWindowCap(t, snow_cap0, snow_cap1);
    if (h <= 0.25) {
        return base;
    }

    float endTaper = smoothstep(0.0, radius + 5.0, edgePx);
    float ripple = 0.85 * sin(p.x * 0.065)
                 + 0.45 * sin(p.x * 0.17);
    float topH = max(0.0, (h + ripple * clamp(h * 0.12, 0.0, 1.0)) * endTaper);
    float lip = min(2.4, topH * 0.28);

    float dy = surfaceY - p.y;
    float topMask = 1.0 - smoothstep(topH - 1.4, topH + 1.1, dy);
    float botMask = smoothstep(-lip - 1.3, -lip + 0.9, dy);
    float capAlpha = topMask * botMask * smoothstep(0.15, 0.85, topH);
    float capShade = clamp((dy + lip) / max(topH + lip, 1.0), 0.0, 1.0);

    float capShadow = exp(-max(0.0, -(dy + lip * 0.5)) * 0.55)
                    * step(dy, 0.5) * smoothstep(0.5, 3.0, topH) * endTaper * base.a * 0.16;

    if (capShadow > 0.001) {
        vec3 shCol = vec3(0.10, 0.16, 0.26);
        base.rgb = shCol * capShadow + base.rgb * (1.0 - capShadow);
    }

    if (capAlpha > 0.001) {
        vec3 snowBase = vec3(0.89, 0.935, 0.99);
        vec3 snowTop  = vec3(0.995, 0.998, 1.0);
        vec3 cCol = mix(snowBase, snowTop, smoothstep(0.15, 0.92, capShade));
        float ca = capAlpha * 0.94;
        base.rgb = cCol * ca + base.rgb * (1.0 - ca);
        base.a = ca + base.a * (1.0 - ca);
    }

    return base;
}
