#version 450

//EDGE DETECTION: DEBUG VIEW
//A fullscreen pass that shows one buffer of the edge detection material on screen, picked with DEBUG_MODE.
//It's scaffolding: it lets every pass be checked on its own as it's written, and is replaced by the
//stylization passes later. Modes are added as the passes they show are written:
//  0 - edges (segments 5-7, edges.frag)                     not written yet
//  1 - position buffer (segment 2, gposition.frag)
//  2 - face normals (segment 3, gnormal.frag)
//  3 - face normal sign check (segment 3)
//  4 - smooth n.v (segment 3)
//  5 - TEMPORARY: check of the classifier's fetching (segment 4), removed once edges.frag writes real edges
//A mode whose buffer doesn't exist yet shows magenta.
//
//The buffers are read with texelFetch at this pixel's own texel: they're the size of the screen, and their
//values (positions, normals) must never be filtered.

layout(set = 1, binding = 0) uniform sampler2D gPosition;
layout(set = 1, binding = 1) uniform sampler2D gNormal;
layout(set = 1, binding = 2) uniform sampler2D gEdges;

layout(location = 0) in vec2 uv;

layout(location = 0) out vec4 outColor;

const int DEBUG_MODE = 5;

//MODE 1: linear depth as grayscale (near is bright), over the range the test props occupy
const float DEPTH_NEAR_SHOWN = 14.0;
const float DEPTH_FAR_SHOWN = 21.0;
//MODE 1: thin colored bands where a view-space coordinate crosses a multiple of BAND_SPACING
//(red: x, green: y, blue: z). They should run straight across flat faces and bend only with the surface.
const bool SHOW_BANDS = true;
const float BAND_SPACING = 0.25;
const float BAND_WIDTH = 0.02;

const vec3 MISSING_COLOR = vec3(1.0, 0.0, 1.0);

//MODE 1
vec4 showPosition(ivec2 pixel) {

    vec4 position = texelFetch(gPosition, pixel, 0);
    vec3 P = position.xyz;
    float coverage = position.a;

    //Linear depth is the distance in front of the camera, along its view direction
    float depth = -P.z;
    float shade = 1.0 - clamp((depth - DEPTH_NEAR_SHOWN) / (DEPTH_FAR_SHOWN - DEPTH_NEAR_SHOWN), 0.0, 1.0);
    vec3 color = vec3(shade);

    if (SHOW_BANDS) {
        //Distance past the last band, per axis, as a fraction of the spacing
        vec3 band = fract(P / BAND_SPACING);
        vec3 onBand = step(band, vec3(BAND_WIDTH / BAND_SPACING));
        color = mix(color, vec3(1.0, 0.0, 0.0), onBand.x);
        color = mix(color, vec3(0.0, 1.0, 0.0), onBand.y);
        color = mix(color, vec3(0.0, 0.0, 1.0), onBand.z);
    }

    //Pixels the props don't cover stay see-through
    return vec4(color, coverage);
}

//MODE 2
//The view-space face normal mapped from [-1, 1] to [0, 1] for display only (the buffer holds raw floats).
//Every face should be one flat color, with a sharp change at every edge between faces at an angle,
//whatever normal mode the mesh was loaded with. Facing the camera is mostly blue (+z), right is red, up is green.
vec4 showFaceNormal(ivec2 pixel) {

    float coverage = texelFetch(gPosition, pixel, 0).a;
    vec3 N = texelFetch(gNormal, pixel, 0).xyz;

    return vec4(N * 0.5 + 0.5, coverage);
}

//MODE 3
//How much each face is turned towards the camera, dot(N, -P/|P|): white straight at it, black edge-on.
//The same quantity decides crease ownership in segment 7. Every pixel that reaches the normal pass faces the
//camera (back faces are culled), so this must be positive everywhere: red marks pixels where it isn't.
//Whole red faces mean the cross product in gnormal.frag is in the wrong order. A few red specks at extreme
//grazing angles are only noise.
vec4 showFacingCheck(ivec2 pixel) {

    vec4 position = texelFetch(gPosition, pixel, 0);
    vec3 N = texelFetch(gNormal, pixel, 0).xyz;

    float facing = dot(N, normalize(-position.xyz));
    vec3 color = facing < 0.0 ? vec3(1.0, 0.0, 0.0) : vec3(facing);

    return vec4(color, position.a);
}

//MODE 4
//The smooth n.v: blue where the shading normal faces the camera, red where it faces away, black at 0.
//On smooth meshes it fades to black towards the outline, and can turn red just inside it, on faces that are
//geometrically front-facing: that's where the smooth contour runs. On flat meshes it's constant per face.
vec4 showSmoothNV(ivec2 pixel) {

    float coverage = texelFetch(gPosition, pixel, 0).a;
    float nv = texelFetch(gNormal, pixel, 0).a;

    vec3 color = nv >= 0.0 ? vec3(0.0, 0.0, nv) : vec3(-nv, 0.0, 0.0);

    return vec4(color, coverage);
}

//MODE 5 (TEMPORARY)
//Red: how many of a pixel's neighbours are NOT covered, so the outline lights up and the inside stays dark.
//With USE_DIAGONALS the outline gets a little heavier on diagonal stretches; with a larger STEP, wider.
//Green: the plain depth difference to the neighbours (the naive edge test). It lights up at real occlusion
//jumps, but also in broad bands where a surface is seen at a grazing angle (the sphere and torus near their
//outlines, the cube's faces turned away), which aren't edges at all. Segment 6 is built to avoid that.
vec4 showFetchCheck(ivec2 pixel) {

    float coverage = texelFetch(gPosition, pixel, 0).a;
    vec4 check = texelFetch(gEdges, pixel, 0);

    return vec4(1.0 - check.r, check.g, 0.0, coverage);
}

void main() {

    ivec2 pixel = ivec2(gl_FragCoord.xy);

    if (DEBUG_MODE == 1) {
        outColor = showPosition(pixel);
    } else if (DEBUG_MODE == 2) {
        outColor = showFaceNormal(pixel);
    } else if (DEBUG_MODE == 3) {
        outColor = showFacingCheck(pixel);
    } else if (DEBUG_MODE == 4) {
        outColor = showSmoothNV(pixel);
    } else if (DEBUG_MODE == 5) {
        outColor = showFetchCheck(pixel);
    } else {
        outColor = vec4(MISSING_COLOR, 1.0);
    }
}
