#version 450

/*
EDGE DETECTION: DEBUG VIEW
A fullscreen pass that shows one buffer of the edge detection material on screen, picked with DEBUG_MODE:
  0 - edges (edgedetector.frag): silhouette, contour, ridge, valley
  1 - position buffer (gposition.frag)
  2 - face normals (gnormal.frag)
  3 - face normal sign check (gnormal.frag)
  4 - smooth n.v (gnormal.frag)
*/

layout(set = 1, binding = 0) uniform sampler2D gPosition;
layout(set = 1, binding = 1) uniform sampler2D gNormal;
layout(set = 1, binding = 2) uniform sampler2D gEdges;

layout(location = 0) in vec2 uv;

layout(location = 0) out vec4 outColor;

const int DEBUG_MODE = 0;

//MODE 0
const vec3 PAPER_COLOR = vec3(1.0);
const vec3 SILHOUETTE_COLOR = vec3(0.0);
const vec3 CONTOUR_COLOR = vec3(1.0, 0.0, 0.0);
const vec3 RIDGE_COLOR = vec3(0.0, 0.3, 1.0);
const vec3 VALLEY_COLOR = vec3(0.0, 0.7, 0.0);
const bool DEBUG_MIX = false;

//MODE 1
const float DEPTH_NEAR_SHOWN = 14.0;
const float DEPTH_FAR_SHOWN = 21.0;
const bool SHOW_BANDS = true;
const float BAND_SPACING = 0.25;
const float BAND_WIDTH = 0.02;

const vec3 MISSING_COLOR = vec3(1.0, 0.0, 1.0);

//MODE 0
vec4 showEdges(ivec2 pixel) {

    float coverage = texelFetch(gPosition, pixel, 0).a;
    vec4 edges = texelFetch(gEdges, pixel, 0);

    vec3 color = PAPER_COLOR;

    if (DEBUG_MIX) {
        float count = edges.r + edges.g + edges.b + edges.a;
        if (count > 0.0) {
            color = (edges.r * SILHOUETTE_COLOR + edges.g * CONTOUR_COLOR
                   + edges.b * RIDGE_COLOR + edges.a * VALLEY_COLOR) / count;
        }
    } else {
        color = mix(color, SILHOUETTE_COLOR, edges.r);
        color = mix(color, CONTOUR_COLOR, edges.g);
        color = mix(color, RIDGE_COLOR, edges.b);
        color = mix(color, VALLEY_COLOR, edges.a);
    }

    return vec4(color, coverage);
}

//MODE 1
vec4 showPosition(ivec2 pixel) {

    vec4 position = texelFetch(gPosition, pixel, 0);
    vec3 P = position.xyz;
    float coverage = position.a;

    float depth = -P.z;
    float shade = 1.0 - clamp((depth - DEPTH_NEAR_SHOWN) / (DEPTH_FAR_SHOWN - DEPTH_NEAR_SHOWN), 0.0, 1.0);
    vec3 color = vec3(shade);

    if (SHOW_BANDS) {
        vec3 band = fract(P / BAND_SPACING);
        vec3 onBand = step(band, vec3(BAND_WIDTH / BAND_SPACING));
        color = mix(color, vec3(1.0, 0.0, 0.0), onBand.x);
        color = mix(color, vec3(0.0, 1.0, 0.0), onBand.y);
        color = mix(color, vec3(0.0, 0.0, 1.0), onBand.z);
    }

    return vec4(color, coverage);
}

//MODE 2
vec4 showFaceNormal(ivec2 pixel) {

    float coverage = texelFetch(gPosition, pixel, 0).a;
    vec3 N = texelFetch(gNormal, pixel, 0).xyz;

    return vec4(N * 0.5 + 0.5, coverage);
}

//MODE 3
vec4 showFacingCheck(ivec2 pixel) {

    vec4 position = texelFetch(gPosition, pixel, 0);
    vec3 N = texelFetch(gNormal, pixel, 0).xyz;

    float facing = dot(N, normalize(-position.xyz));
    vec3 color = facing < 0.0 ? vec3(1.0, 0.0, 0.0) : vec3(facing);

    return vec4(color, position.a);
}

//MODE 4
vec4 showSmoothNV(ivec2 pixel) {

    float coverage = texelFetch(gPosition, pixel, 0).a;
    float nv = texelFetch(gNormal, pixel, 0).a;

    vec3 color = nv >= 0.0 ? vec3(0.0, 0.0, nv) : vec3(-nv, 0.0, 0.0);

    return vec4(color, coverage);
}

void main() {

    ivec2 pixel = ivec2(gl_FragCoord.xy);

    if (DEBUG_MODE == 0) {
        outColor = showEdges(pixel);
    } else if (DEBUG_MODE == 1) {
        outColor = showPosition(pixel);
    } else if (DEBUG_MODE == 2) {
        outColor = showFaceNormal(pixel);
    } else if (DEBUG_MODE == 3) {
        outColor = showFacingCheck(pixel);
    } else if (DEBUG_MODE == 4) {
        outColor = showSmoothNV(pixel);
    } else {
        outColor = vec4(MISSING_COLOR, 1.0);
    }
}