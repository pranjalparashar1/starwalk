// The moment a walk ends: a ribbon across the sky, in silk. One number for each pixel, its place in the list of
// colors; the folds shift it; it becomes a color last. Colors: Wada #208 (Antwarp Blue, Green Blue, Sulphur
// Yellow), from dark to dark, blended in OKLab.
#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

static float hash(float2 p) {
    p = fract(p * float2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}
static float noise(float2 p) {
    float2 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6 - 15) + 10);
    return mix(mix(hash(i), hash(i + float2(1, 0)), f.x), mix(hash(i + float2(0, 1)), hash(i + float2(1, 1)), f.x), f.y);
}
static float3 lab(float3 c) {
    c = pow(c, 2.2);
    float3 lms = float3(dot(c, float3(0.4122, 0.5363, 0.0514)), dot(c, float3(0.2119, 0.6807, 0.1074)), dot(c, float3(0.0883, 0.2817, 0.6300)));
    lms = pow(max(lms, 0.0), 1.0 / 3.0);
    return float3(dot(lms, float3(0.2105, 0.7936, -0.0041)), dot(lms, float3(1.9780, -2.4286, 0.4506)), dot(lms, float3(0.0259, 0.7828, -0.8087)));
}
static float3 rgb(float3 c) {
    float3 lms = float3(c.x + 0.3963 * c.y + 0.2158 * c.z, c.x - 0.1056 * c.y - 0.0639 * c.z, c.x - 0.0895 * c.y - 1.2915 * c.z);
    lms = lms * lms * lms;
    float3 o = float3(dot(lms, float3(4.0767, -3.3077, 0.2310)), dot(lms, float3(-1.2684, 2.6098, -0.3413)), dot(lms, float3(-0.0042, -0.7034, 1.7076)));
    return pow(clamp(o, 0.0, 1.0), 1.0 / 2.2);
}

static float folds(float2 p, float t) {
    float2 bend = float2(noise(p * 1.7 + float2(0, t * 0.12)), noise(p * 1.7 + float2(5.2, 1.3 - t * 0.1)));
    return noise(float2(p.x * 1.5 + bend.x * 1.5 + t * 0.05, p.y * 3.4 + bend.y * 1.6 + p.x * 0.9));
}

[[ stitchable ]] half4 aurora(float2 position, half4 color, float2 size, float time, float light) {
    float2 p = position / size.y;
    float across = position.x / size.x;
    float middle = 0.45 + 0.085 * sin(across * 3.6 + time * 0.62) + 0.03 * sin(across * 8.5 - time * 0.95);
    float fold = folds(p, time);
    float above = folds(p - float2(0, 0.012), time);
    float place = (p.y - middle) / 0.46 + 0.5 + (fold - 0.5) * 0.34;

    const float3 list[6] = {
        float3(0.0), float3(0.0, 0.443, 0.565), float3(0.035, 0.569, 0.592),
        float3(0.961, 0.925, 0.761), float3(0.0, 0.443, 0.565), float3(0.0)
    };
    const float at[6] = { 0.0, 0.26, 0.47, 0.585, 0.72, 1.0 };
    float3 c = float3(0.0);
    for (int i = 0; i < 5; i++) {
        if (place >= at[i] && place < at[i + 1]) {
            float k = smoothstep(0.0, 1.0, (place - at[i]) / (at[i + 1] - at[i]));
            c = mix(lab(list[i]), lab(list[i + 1]), k);
        }
    }
    // Lit from above, so a fold is bright on top and dark on the side that faces away
    float slope = (fold - above) / 0.012;
    c.x *= clamp(0.62 + slope * 0.05, 0.25, 1.05);
    float3 o = rgb(c) * light;
    o += (hash(position) - 0.5) / 255.0; // too faint to see; without it the dark parts show stripes
    return half4(half3(max(o, 0.0)), 1.0);
}
